import { describe, expect, it } from "vitest";
import {
  buildCoverageReport,
  PRIORITY_JURISDICTION_CODES,
  renderCoverageMarkdown,
} from "@/lib/catalogue/coverageReport";
import { COUNTRY_NAMES } from "@/lib/jurisdiction/types";
import { CA_PROVINCES, US_STATES } from "@/lib/jurisdiction/locations";
import { pickJurisdiction } from "@/lib/jurisdiction/resolve";
import { JURISDICTIONS } from "@/prisma/seeds/data/jurisdictions";
import { LEGAL_RULES } from "@/prisma/seeds/data/legal-rules";
import { REAL_BROKER_DRAFTS } from "@/prisma/seeds/data/real-brokers";
import { REQUEST_TEMPLATES } from "@/prisma/seeds/data/templates";
import {
  defaultTemplateLocaleForCountry,
  normalizeTemplateLocale,
  SUPPORTED_TEMPLATE_LOCALES,
} from "@/lib/templates/locales";
import { reviewedConfiguration } from "@/prisma/catalogue/liveramp";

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

    for (const region of ["QC", "Québec", "Que\u0301bec", "CAN.QC"]) {
      expect(
        pickJurisdiction({ countryCode: "CA", region, residencyConfirmed: true }, active)
          ?.record.code
      ).toBe("CA-QC");
    }
    expect(
      pickJurisdiction(
        { countryCode: "US", region: "USA.CA", residencyConfirmed: true },
        active
      )?.record.code
    ).toBe("US-CA");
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

  it("counts only confirmed coverage for each jurisdiction, including overrides", () => {
    const broker = REAL_BROKER_DRAFTS.find(
      (b) => b.slug === "lexisnexis-risk-solutions"
    )!;
    const isolated = buildCoverageReport({
      realBrokers: [broker],
      now: new Date("2026-12-25"),
    });
    const california = isolated.jurisdictions.find((row) => row.code === "US-CA")!;
    const colorado = isolated.jurisdictions.find((row) => row.code === "US-CO")!;
    expect(california.actionableInitialTypes).toContain("ACCESS");
    expect(colorado.cells.find((cell) => cell.requestType === "ACCESS")).toMatchObject({
      activeRealBrokerCount: 0,
      unverifiedBrokerCount: 1,
      manualBrokerCount: 0,
      actionableWithoutSmtp: false,
    });
    expect(isolated.summary.jurisdictionsWithActiveRealBrokers).toBe(1);
    expect(isolated.summary.activeReviewedRealBrokers).toBe(1);
    const beforeReview = buildCoverageReport({
      realBrokers: [broker],
      now: new Date(Date.parse(broker.verifiedManualRoute!.reviewedAt) - 1),
    });
    expect(beforeReview.summary).toMatchObject({
      activeReviewedRealBrokers: 0,
      jurisdictionsWithActiveRealBrokers: 0,
    });
  });

  it("only counts the effective publication of each active rule", () => {
    const rule = LEGAL_RULES.find((row) => row.key === "ct-consumer-privacy-rights")!;
    const now = new Date("2026-12-25");
    const jurisdictions = JURISDICTIONS.filter((row) => row.code === "US-CT");
    const rowFor = (entry: typeof rule) =>
      buildCoverageReport({
        now,
        jurisdictions,
        legalRules: [entry],
      }).jurisdictions[0]!;
    expect(rowFor(rule).publishedRuleCount).toBe(1);
    expect(rowFor({ ...rule, isActive: false }).supportedInitialTypes).toEqual([]);
    const expired = { ...rule.versions[1]!, effectiveUntil: "2026-12-01T00:00:00Z" };
    expect(
      rowFor({ ...rule, versions: [rule.versions[0]!, expired] }).publishedRuleCount
    ).toBe(0);
  });

  it("does not count inactive templates or a translation alone as a usable base letter", () => {
    const templates = REQUEST_TEMPLATES.filter((row) => row.requestType === "ACCESS").map(
      (row) => ({ ...row, isActive: row.key === "generic.access.fr" })
    );
    const { jurisdictions } = buildCoverageReport({
      jurisdictions: JURISDICTIONS.filter((row) => row.code === "FR"),
      templates,
      now: new Date("2026-12-25"),
    });
    expect(
      jurisdictions[0]!.cells.find((cell) => cell.requestType === "ACCESS")
    ).toMatchObject({
      templateAvailable: false,
      actionableWithoutSmtp: false,
      manualBrokerCount: 0,
    });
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
    expect(report.summary.unsupportedInitialPairs).toBeGreaterThanOrEqual(0);
    expect(report.summary.scheduledInitialPairs).toBeGreaterThanOrEqual(0);
  });

  it("preserves the frozen LiveRamp catalogue upgrade transition baseline", () => {
    const reviewed = reviewedConfiguration();
    expect(reviewed.broker.legalName).toBe("LiveRamp");
  });
});
