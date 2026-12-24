import { describe, expect, it } from "vitest";

import { primaryRuleForType, resolveJurisdiction } from "@/lib/jurisdiction/resolve";
import type {
  JurisdictionRecord,
  LegalRuleSnapshot,
  ResolvedJurisdiction,
} from "@/lib/jurisdiction/types";
import { GDPR_COUNTRIES } from "@/lib/jurisdiction/eea";

const jurisdictions: JurisdictionRecord[] = [
  {
    id: "j-ca",
    code: "US-CA",
    name: "California",
    countryCode: "US",
    region: "CA",
    isActive: true,
  },
  {
    id: "j-us",
    code: "US-OTHER",
    name: "Other United States",
    countryCode: "US",
    region: null,
    isActive: true,
  },
  {
    id: "j-de",
    code: "DE",
    name: "Germany",
    countryCode: "DE",
    region: null,
    isActive: true,
  },
];

function rule(
  partial: Partial<LegalRuleSnapshot> & Pick<LegalRuleSnapshot, "jurisdictionId">
): LegalRuleSnapshot {
  return {
    legalRuleId: "r1",
    legalRuleVersionId: "v1",
    legalRuleKey: "test",
    lawName: "Test law",
    version: 1,
    supportedRequestTypes: ["DELETION", "ACCESS"],
    legalBasisText: "the test law",
    deadlineDays: 30,
    deadlineRule: {},
    verificationRequirements: {},
    escalationPath: "Ask the authority.",
    escalationAuthority: null,
    escalationUrl: null,
    templateClauses: [],
    riskNotes: "Unreviewed.",
    requiresLegalReview: true,
    confidence: "LOW",
    sourceUrl: "https://example.invalid",
    sourceTitle: "Example",
    lastReviewedAt: new Date("2026-01-01"),
    reviewedBy: "tests",
    basis: "STATUTORY",
    frameworkKey: "test-framework",
    status: "PUBLISHED",
    effectiveFrom: new Date("2026-01-01"),
    effectiveUntil: null,
    ...partial,
  };
}

describe("resolveJurisdiction", () => {
  it("maps California residents to US-CA", () => {
    const resolved = resolveJurisdiction(
      { countryCode: "US", region: "CA", residencyConfirmed: true },
      jurisdictions,
      [
        rule({ jurisdictionId: "j-ca" }),
        rule({ jurisdictionId: "j-us", legalRuleKey: "other" }),
      ]
    );
    expect(resolved.state).toBe("eligible");
    expect(resolved.jurisdiction?.code).toBe("US-CA");
    expect(resolved.rules).toHaveLength(1);
    expect(resolved.hypothetical).toBe(false);
  });

  it("resolves the US-OTHER fallback as voluntary-only from basis metadata", () => {
    const resolved = resolveJurisdiction(
      { countryCode: "US", region: "TX", residencyConfirmed: true },
      jurisdictions,
      [rule({ jurisdictionId: "j-us", basis: "VOLUNTARY" })]
    );
    expect(resolved.state).toBe("voluntary-only");
    expect(resolved.jurisdiction?.code).toBe("US-OTHER");
    expect(resolved.notes.join(" ")).toMatch(/no uniform federal deletion right/i);
  });

  it("returns valid-unsupported instead of throwing when the country pack is missing", () => {
    const resolved = resolveJurisdiction(
      { countryCode: "FR", region: null, residencyConfirmed: true },
      jurisdictions,
      [rule({ jurisdictionId: "j-de" })]
    );
    expect(resolved.state).toBe("valid-unsupported");
    expect(resolved.jurisdiction).toBeNull();
    expect(resolved.rules).toEqual([]);
    expect(resolved.notes.join(" ")).toMatch(/will not invent a legal right/i);
  });

  it("prefers a supported US state over voluntary fallback regardless of row order", () => {
    const texas: JurisdictionRecord = {
      id: "j-tx",
      code: "US-TX",
      name: "Texas",
      countryCode: "US",
      region: "TX",
      isActive: true,
    };
    const resolved = resolveJurisdiction(
      { countryCode: "US", region: "tx", residencyConfirmed: true },
      [...jurisdictions, texas],
      [rule({ jurisdictionId: texas.id })]
    );
    expect(resolved.state).toBe("eligible");
    expect(resolved.jurisdiction?.code).toBe("US-TX");
    expect(resolved.availableRequestTypes).toContain("DELETION");
    expect(resolved.notes).toEqual([]);
  });

  it("returns unconfirmed-residency instead of throwing when residency is not confirmed", () => {
    const resolved = resolveJurisdiction(
      { countryCode: "DE", region: null, residencyConfirmed: false },
      jurisdictions,
      [rule({ jurisdictionId: "j-de" })]
    );
    expect(resolved.state).toBe("unconfirmed-residency");
    expect(resolved.jurisdiction).toBeNull();
    expect(resolved.rules).toEqual([]);
  });

  it("derives no-active-rules when the picked jurisdiction has no effective or scheduled rules", () => {
    const resolved = resolveJurisdiction(
      { countryCode: "DE", region: null, residencyConfirmed: true },
      jurisdictions,
      []
    );
    expect(resolved.state).toBe("no-active-rules");
    expect(resolved.jurisdiction?.code).toBe("DE");
    expect(resolved.rules).toEqual([]);
    expect(resolved.scheduledRules).toEqual([]);
    expect(resolved.requiresLegalReview).toBe(true);
  });

  it("derives future-rules when only scheduled rules exist for the jurisdiction", () => {
    const scheduled = rule({
      jurisdictionId: "j-de",
      legalRuleId: "r-draft",
      status: "DRAFT",
      effectiveFrom: new Date("2027-01-01"),
    });
    const resolved = resolveJurisdiction(
      { countryCode: "DE", region: null, residencyConfirmed: true },
      jurisdictions,
      [],
      [scheduled]
    );
    expect(resolved.state).toBe("future-rules");
    expect(resolved.jurisdiction?.code).toBe("DE");
    expect(resolved.rules).toEqual([]);
    expect(resolved.scheduledRules).toHaveLength(1);
    expect(resolved.scheduledRules[0]?.status).toBe("DRAFT");
    expect(resolved.requiresLegalReview).toBe(true);
  });

  it("derives voluntary-only from basis metadata on a non-US-OTHER jurisdiction code (no code dependence)", () => {
    const somewhere: JurisdictionRecord = {
      id: "j-xx",
      code: "XX-TEST",
      name: "Testland",
      countryCode: "XX",
      region: null,
      isActive: true,
    };
    const resolved = resolveJurisdiction(
      { countryCode: "XX", region: null, residencyConfirmed: true },
      [...jurisdictions, somewhere],
      [rule({ jurisdictionId: "j-xx", basis: "VOLUNTARY" })]
    );
    expect(resolved.state).toBe("voluntary-only");
    expect(resolved.jurisdiction?.code).toBe("XX-TEST");
  });

  it.each(["AL", "LA", "OK"])(
    "US-%s regression: stays on its own jurisdiction as voluntary-only with the scheduled statutory draft",
    (region) => {
      const state: JurisdictionRecord = {
        id: `j-us-${region}`,
        code: `US-${region}`,
        name: region,
        countryCode: "US",
        region,
        isActive: true,
      };
      const voluntary = rule({
        jurisdictionId: state.id,
        legalRuleId: `r-vol-${region}`,
        basis: "VOLUNTARY",
        frameworkKey: "voluntary-broker-policy",
        supportedRequestTypes: ["OPT_OUT"],
      });
      const draft = rule({
        jurisdictionId: state.id,
        legalRuleId: `r-draft-${region}`,
        legalRuleKey: `${region.toLowerCase()}-consumer-privacy-rights`,
        basis: "STATUTORY",
        status: "DRAFT",
        effectiveFrom: new Date("2027-05-01"),
      });
      const resolved = resolveJurisdiction(
        { countryCode: "US", region, residencyConfirmed: true },
        [...jurisdictions, state],
        [voluntary],
        [draft]
      );
      expect(resolved.state).toBe("voluntary-only");
      expect(resolved.jurisdiction?.code).toBe(`US-${region}`);
      expect(resolved.rules).toHaveLength(1);
      expect(resolved.scheduledRules).toHaveLength(1);
      expect(resolved.scheduledRules[0]?.basis).toBe("STATUTORY");
      expect(resolved.scheduledRules[0]?.status).toBe("DRAFT");
    }
  );

  it("treats an availability preview as hypothetical and skips unconfirmed-residency", () => {
    const resolved = resolveJurisdiction(
      {
        countryCode: "DE",
        region: null,
        residencyConfirmed: false,
        purpose: "availability-preview",
      },
      jurisdictions,
      [rule({ jurisdictionId: "j-de" })]
    );
    expect(resolved.state).toBe("eligible");
    expect(resolved.hypothetical).toBe(true);
    expect(resolved.jurisdiction?.code).toBe("DE");
  });

  it.each(GDPR_COUNTRIES)("resolves $name to its own pack and rules", (country) => {
    const record: JurisdictionRecord = {
      id: `j-${country.code}`,
      code: country.code,
      name: country.name,
      countryCode: country.code,
      region: null,
      isActive: true,
    };
    const available = [
      ...jurisdictions.filter((entry) => entry.code !== country.code),
      record,
    ];
    const resolved = resolveJurisdiction(
      { countryCode: country.code.toLowerCase(), region: null, residencyConfirmed: true },
      available,
      [rule({ jurisdictionId: record.id })]
    );
    expect(resolved.state).toBe("eligible");
    expect(resolved.jurisdiction?.code).toBe(country.code);
    expect(resolved.rules).toHaveLength(1);
    expect(resolved.rules[0]?.jurisdictionId).toBe(record.id);
    expect(resolved.notes).toEqual([]);
  });
});

describe("primaryRuleForType", () => {
  const resolvedWith = (
    rules: LegalRuleSnapshot[]
  ): Pick<ResolvedJurisdiction, "rules"> => ({
    rules,
  });

  it("prefers STATUTORY over VOLUNTARY for the same type and channel", () => {
    const voluntary = rule({
      jurisdictionId: "j-ca",
      legalRuleId: "r-vol",
      basis: "VOLUNTARY",
      frameworkKey: "voluntary-broker-policy",
    });
    const statutory = rule({
      jurisdictionId: "j-ca",
      legalRuleId: "r-stat",
      basis: "STATUTORY",
      frameworkKey: "ccpa",
    });
    expect(
      primaryRuleForType(resolvedWith([voluntary, statutory]), "DELETION")?.legalRuleId
    ).toBe("r-stat");
    expect(
      primaryRuleForType(resolvedWith([statutory, voluntary]), "DELETION")?.legalRuleId
    ).toBe("r-stat");
  });

  it("breaks same-basis ties by version descending, then legalRuleId ascending, independent of input order", () => {
    const older = rule({
      jurisdictionId: "j-ca",
      legalRuleId: "r-b",
      version: 1,
      frameworkKey: "ccpa",
    });
    const newer = rule({
      jurisdictionId: "j-ca",
      legalRuleId: "r-a",
      version: 2,
      frameworkKey: "ccpa",
    });
    // Version descending wins regardless of legalRuleId or input order.
    expect(
      primaryRuleForType(resolvedWith([older, newer]), "DELETION")?.legalRuleId
    ).toBe("r-a");
    expect(
      primaryRuleForType(resolvedWith([newer, older]), "DELETION")?.legalRuleId
    ).toBe("r-a");
    // Same version: legalRuleId ascending decides, independent of input order.
    const first = rule({
      jurisdictionId: "j-ca",
      legalRuleId: "r-a",
      frameworkKey: "ccpa",
    });
    const second = rule({
      jurisdictionId: "j-ca",
      legalRuleId: "r-b",
      frameworkKey: "ccpa",
    });
    expect(
      primaryRuleForType(resolvedWith([second, first]), "DELETION")?.legalRuleId
    ).toBe("r-a");
    expect(
      primaryRuleForType(resolvedWith([first, second]), "DELETION")?.legalRuleId
    ).toBe("r-a");
  });

  it("returns null when no rule supports the type through the channel", () => {
    expect(
      primaryRuleForType(resolvedWith([rule({ jurisdictionId: "j-ca" })]), "SUPPRESSION")
    ).toBeNull();
  });
});
