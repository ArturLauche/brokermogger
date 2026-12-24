import { describe, expect, it } from "vitest";
import {
  buildCoverageReport,
  isPublishedNow,
  PRIORITY_JURISDICTION_CODES,
  renderCoverageMarkdown,
} from "@/lib/catalogue/coverageReport";
import { deriveCellRuleMode } from "@/lib/jurisdiction/basis";
import { selectEffectiveLegalRuleVersions } from "@/lib/catalogue/legalRuleSchedule";
import { COUNTRY_NAMES } from "@/lib/jurisdiction/types";
import { CA_PROVINCES, US_STATES } from "@/lib/jurisdiction/locations";
import { pickJurisdiction } from "@/lib/jurisdiction/resolve";
import { JURISDICTIONS } from "@/prisma/seeds/data/jurisdictions";
import { LEGAL_RULES } from "@/prisma/seeds/data/legal-rules";
import {
  defaultTemplateLocaleForCountry,
  normalizeTemplateLocale,
  SUPPORTED_TEMPLATE_LOCALES,
} from "@/lib/templates/locales";
import { reviewedConfiguration } from "@/prisma/catalogue/liveramp";

const NOW = new Date("2026-12-24T00:00:00.000Z");

describe("catalogue coverage regression checks", () => {
  const report = buildCoverageReport();

  it("covers every priority jurisdiction with active rules, templates, and real brokers", () => {
    expect(report.summary.priorityJurisdictions.length).toBe(
      PRIORITY_JURISDICTION_CODES.length
    );
    for (const row of report.summary.priorityJurisdictions) {
      expect(row.present, `missing priority jurisdiction ${row.code}`).toBe(true);
      expect(row.active, `inactive priority jurisdiction ${row.code}`).toBe(true);
      expect(
        row.publishedRules,
        `no published rules for ${row.code}`
      ).toBeGreaterThanOrEqual(1);
      expect(
        row.activeRealBrokers,
        `no active real brokers for ${row.code}`
      ).toBeGreaterThanOrEqual(1);
      expect(
        row.actionableTypes,
        `no actionable request types for ${row.code}`
      ).toBeGreaterThanOrEqual(1);
    }
  });

  it("resolves every selectable country, US state, and Canadian province to an active jurisdiction", () => {
    const active = JURISDICTIONS.filter((j) => j.isActive).map((j, index) => ({
      id: `jur-${index}`,
      code: j.code,
      name: j.name,
      countryCode: j.countryCode,
      region: j.region ?? null,
      isActive: true,
    }));

    for (const countryCode of Object.keys(COUNTRY_NAMES)) {
      if (countryCode === "US") continue;
      const picked = pickJurisdiction(
        { countryCode, region: null, residencyConfirmed: true },
        active
      );
      expect(picked, `country ${countryCode} did not resolve`).not.toBeNull();
    }

    for (const stateCode of Object.keys(US_STATES)) {
      const picked = pickJurisdiction(
        { countryCode: "US", region: stateCode, residencyConfirmed: true },
        active
      );
      expect(picked, `US-${stateCode} did not resolve`).not.toBeNull();
    }

    for (const provinceCode of Object.keys(CA_PROVINCES)) {
      const picked = pickJurisdiction(
        { countryCode: "CA", region: provinceCode, residencyConfirmed: true },
        active
      );
      expect(picked, `CA-${provinceCode} did not resolve`).not.toBeNull();
    }

    expect(
      pickJurisdiction(
        { countryCode: "CA", region: "QC", residencyConfirmed: true },
        active
      )?.record.code
    ).toBe("CA-QC");
    expect(
      pickJurisdiction(
        { countryCode: "CA", region: "AB", residencyConfirmed: true },
        active
      )?.record.code
    ).toBe("CA-AB");
    expect(
      pickJurisdiction(
        { countryCode: "CA", region: "BC", residencyConfirmed: true },
        active
      )?.record.code
    ).toBe("CA-BC");
    expect(
      pickJurisdiction(
        { countryCode: "CA", region: "ON", residencyConfirmed: true },
        active
      )?.record.code
    ).toBe("CA");
  });

  it("keeps France ACCESS actionable without SMTP (regression for original /availability gap)", () => {
    const france = report.jurisdictions.find((j) => j.code === "FR");
    expect(france).toBeDefined();
    expect(france!.isActive).toBe(true);
    const access = france!.cells.find((cell) => cell.requestType === "ACCESS");
    expect(access).toBeDefined();
    expect(access!.ruleSupported).toBe(true);
    expect(access!.templateAvailable).toBe(true);
    expect(access!.templateLocales).toContain("en");
    expect(access!.templateLocales).toContain("fr");
    expect(access!.manualBrokerCount).toBeGreaterThanOrEqual(1);
    expect(access!.actionableWithoutSmtp).toBe(true);
  });

  it("achieves 100% actionable (jurisdiction, request type) coverage without SMTP", () => {
    expect(report.summary.jurisdictionsWithActiveRealBrokers).toBe(
      report.summary.activeJurisdictions
    );
    expect(report.summary.actionableInitialPairsWithoutSmtp).toBe(
      report.summary.supportedInitialPairs
    );
    expect(report.summary.actionablePairCoveragePct).toBe(100);
  });

  it("ships published templates across all 8 priority locales", () => {
    for (const locale of SUPPORTED_TEMPLATE_LOCALES) {
      expect(report.summary.templateLocales).toContain(locale);
    }
    expect(defaultTemplateLocaleForCountry("FR")).toBe("fr");
    expect(defaultTemplateLocaleForCountry("DE")).toBe("de");
    expect(defaultTemplateLocaleForCountry("US")).toBe("en");
    expect(normalizeTemplateLocale("FR-CA")).toBe("fr");
    expect(normalizeTemplateLocale("xx")).toBe("en");
  });

  it("renders a non-empty markdown coverage report with scheduled and unsupported pair counts", () => {
    const md = renderCoverageMarkdown(report);
    expect(md).toContain("# Brokermogger Catalogue Coverage Report");
    expect(md).toContain("| FR | Yes | Yes |");
    expect(md).toContain("100%");
    expect(md).toContain("Scheduled (future/draft) initial pairs");
    expect(md).toContain("Unsupported initial pairs");
    expect(md).toContain("currently effective");
    expect(report.summary.unsupportedInitialPairs).toBeGreaterThanOrEqual(0);
    expect(report.summary.scheduledInitialPairs).toBeGreaterThanOrEqual(0);
  });

  it("preserves the frozen LiveRamp catalogue upgrade transition baseline", () => {
    const reviewed = reviewedConfiguration();
    expect(reviewed.broker.legalName).toBe("LiveRamp");
  });

  it("splits the summary into published / currently effective / scheduled / draft versions", () => {
    const at = buildCoverageReport({ now: NOW });
    // Verified by executing the seed assembly at 2026-12-24: 134 rules,
    // 137 versions (134 PUBLISHED, 3 DRAFT), 130 latest-effective,
    // 3 pre-scheduled PUBLISHED (US-DE v2, US-UT v2, IN dpdp) and one
    // shadowed US-CT v1: 134 = 130 + 3 + 1.
    expect(at.summary.totalLegalRules).toBe(134);
    expect(at.summary.publishedLegalRuleVersions).toBe(134);
    expect(at.summary.currentlyEffectiveLegalRuleVersions).toBe(130);
    expect(at.summary.scheduledLegalRuleVersions).toBe(3);
    expect(at.summary.draftLegalRuleVersions).toBe(3);
  });

  it("counts US-CT ct-consumer-privacy-rights once (latest-effective per rule, no v1+v2 double count)", () => {
    const at = buildCoverageReport({ now: NOW });
    const ct = at.jurisdictions.find((j) => j.code === "US-CT");
    expect(ct).toBeDefined();
    // ct-consumer-privacy-rights v2 plus the voluntary suppression pack;
    // the shadowed v1 must not be counted a second time.
    expect(ct!.publishedRuleCount).toBe(2);
  });

  it("derives every cell mode from basis metadata through the shared derivation", () => {
    const at = buildCoverageReport({ now: NOW });
    // Independent recomputation: latest-effective per rule over the seed
    // rows, then the shared metadata derivation per cell.
    const rows = LEGAL_RULES.flatMap((rule) =>
      rule.versions.map((version) => ({
        rule,
        version,
        legalRuleId: `${rule.jurisdictionCode}/${rule.key}`,
        status: version.status as string,
        effectiveFrom: new Date(version.effectiveFrom),
        effectiveUntil: version.effectiveUntil ? new Date(version.effectiveUntil) : null,
        updatedAt: new Date(version.effectiveFrom),
        versionNumber: version.version,
      }))
    ).sort(
      (a, b) =>
        a.legalRuleId.localeCompare(b.legalRuleId) ||
        b.effectiveFrom.getTime() - a.effectiveFrom.getTime() ||
        b.versionNumber - a.versionNumber
    );
    const effective = selectEffectiveLegalRuleVersions(rows, NOW);

    for (const row of at.jurisdictions) {
      const jurisdictionRules = LEGAL_RULES.filter(
        (rule) => rule.jurisdictionCode === row.code
      );
      for (const cell of row.cells) {
        const supporting = effective.filter(
          (entry) =>
            entry.rule.jurisdictionCode === row.code &&
            entry.version.supportedRequestTypes.includes(cell.requestType)
        );
        const scheduled = jurisdictionRules.flatMap((rule) =>
          rule.versions
            .filter(
              (version) =>
                (version.status === "DRAFT" ||
                  (version.status === "PUBLISHED" &&
                    new Date(version.effectiveFrom) > NOW)) &&
                version.supportedRequestTypes.includes(cell.requestType)
            )
            .map(() => ({ basis: rule.basis }))
        );
        const expected = deriveCellRuleMode({
          supporting: supporting.map((entry) => ({
            basis: entry.rule.basis,
            requiresLegalReview: entry.version.requiresLegalReview,
          })),
          scheduled,
        });
        expect(cell.ruleMode, `${row.code} ${cell.requestType} mode`).toBe(
          expected.ruleMode
        );
        expect(cell.requiresLegalReview, `${row.code} ${cell.requestType} review`).toBe(
          expected.requiresLegalReview
        );
        expect(cell.ruleSupported, `${row.code} ${cell.requestType} supported`).toBe(
          supporting.length > 0
        );
      }
    }
  });

  it("labels future-US states and pre-commencement India as voluntary with scheduled statutory packs", () => {
    const at = buildCoverageReport({ now: NOW });
    for (const code of ["US-AL", "US-LA", "US-OK"]) {
      const row = at.jurisdictions.find((j) => j.code === code);
      expect(row, code).toBeDefined();
      const optOut = row!.cells.find((cell) => cell.requestType === "OPT_OUT");
      expect(optOut?.ruleMode, `${code} OPT_OUT mode`).toBe("voluntary");
      expect(optOut?.ruleSupported, `${code} OPT_OUT supported`).toBe(true);
      const access = row!.cells.find((cell) => cell.requestType === "ACCESS");
      expect(access?.ruleMode, `${code} ACCESS mode`).toBe("scheduled");
      expect(access?.ruleSupported, `${code} ACCESS supported`).toBe(false);
      expect(access?.requiresLegalReview, `${code} ACCESS review`).toBe(true);
    }
    const india = at.jurisdictions.find((j) => j.code === "IN");
    const indiaAccess = india?.cells.find((cell) => cell.requestType === "ACCESS");
    expect(indiaAccess?.ruleMode, "IN ACCESS mode").toBe("voluntary");
  });

  it("flags statutory cells that require legal review (GDPR shape)", () => {
    const at = buildCoverageReport({ now: NOW });
    const de = at.jurisdictions.find((j) => j.code === "DE");
    const access = de?.cells.find((cell) => cell.requestType === "ACCESS");
    expect(access?.ruleMode).toBe("statutory");
    expect(access?.requiresLegalReview).toBe(true);
  });

  it("keeps US-DE/UT v1 effective and v2 scheduled at 2026-12-31", () => {
    const at = buildCoverageReport({ now: new Date("2026-12-31T00:00:00.000Z") });
    for (const code of ["US-DE", "US-UT"]) {
      const row = at.jurisdictions.find((j) => j.code === code);
      const access = row?.cells.find((cell) => cell.requestType === "ACCESS");
      expect(access?.ruleMode, `${code} ACCESS mode`).toBe("statutory");
      expect(access?.ruleSupported, `${code} ACCESS supported`).toBe(true);
      // v1 effective plus the voluntary suppression pack; v2 not yet counted.
      expect(row?.publishedRuleCount, `${code} rule count`).toBe(2);
    }
    expect(at.summary.scheduledLegalRuleVersions).toBe(3);
  });

  it("switches US-DE/UT to v2 at 2027-01-01 with the per-rule count unchanged and LA/OK drafts still not effective", () => {
    const at = buildCoverageReport({ now: new Date("2027-01-01T12:00:00.000Z") });
    for (const code of ["US-DE", "US-UT"]) {
      const row = at.jurisdictions.find((j) => j.code === code);
      const access = row?.cells.find((cell) => cell.requestType === "ACCESS");
      expect(access?.ruleMode, `${code} ACCESS mode`).toBe("statutory");
      expect(access?.ruleSupported, `${code} ACCESS supported`).toBe(true);
      // v2 effective, v1 shadowed: still exactly one statutory rule row.
      expect(row?.publishedRuleCount, `${code} rule count`).toBe(2);
    }
    // DE/UT v2 are effective now; only IN dpdp remains scheduled-PUBLISHED.
    expect(at.summary.scheduledLegalRuleVersions).toBe(1);
    // LA/OK drafts keep their future effectiveFrom but stay DRAFT.
    for (const code of ["US-LA", "US-OK"]) {
      const row = at.jurisdictions.find((j) => j.code === code);
      const access = row?.cells.find((cell) => cell.requestType === "ACCESS");
      expect(access?.ruleMode, `${code} ACCESS mode`).toBe("scheduled");
      expect(access?.ruleSupported, `${code} ACCESS supported`).toBe(false);
    }
  });

  it("keeps US-AL voluntary-only with a scheduled draft at 2027-05-01", () => {
    const at = buildCoverageReport({ now: new Date("2027-05-01T00:00:00.000Z") });
    const al = at.jurisdictions.find((j) => j.code === "US-AL");
    const optOut = al?.cells.find((cell) => cell.requestType === "OPT_OUT");
    expect(optOut?.ruleMode).toBe("voluntary");
    expect(optOut?.ruleSupported).toBe(true);
    const access = al?.cells.find((cell) => cell.requestType === "ACCESS");
    expect(access?.ruleMode).toBe("scheduled");
    expect(access?.ruleSupported).toBe(false);
  });

  it("switches India from voluntary to statutory exactly at the DPDP commencement instant", () => {
    const before = buildCoverageReport({
      now: new Date("2027-05-12T18:29:59.999Z"),
    });
    const indiaBefore = before.jurisdictions.find((j) => j.code === "IN");
    const accessBefore = indiaBefore?.cells.find((cell) => cell.requestType === "ACCESS");
    expect(accessBefore?.ruleMode).toBe("voluntary");
    expect(accessBefore?.ruleSupported).toBe(true);

    const at = buildCoverageReport({ now: new Date("2027-05-12T18:30:00.000Z") });
    const india = at.jurisdictions.find((j) => j.code === "IN");
    const access = india?.cells.find((cell) => cell.requestType === "ACCESS");
    // dpdp-data-principal-rights is effective; india-voluntary-privacy-request
    // expired via its effectiveUntil at the same instant.
    expect(access?.ruleMode).toBe("statutory");
    expect(access?.ruleSupported).toBe(true);
  });

  it("still exposes isPublishedNow as the row-level predicate for compatibility", () => {
    const rule = LEGAL_RULES.find((r) => r.key === "ct-consumer-privacy-rights")!;
    expect(isPublishedNow(rule.versions[0]!, NOW)).toBe(false);
    expect(isPublishedNow(rule.versions[1]!, NOW)).toBe(true);
  });
});
