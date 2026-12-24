import { describe, expect, it, vi } from "vitest";

/**
 * Regression test for the P0 availability mislabel: the public availability
 * action must derive the voluntary/statutory label from the shared basis
 * classification (lib/jurisdiction/basis.ts), not from the jurisdiction code.
 * Placed under tests/unit/jurisdiction because this worker's ownership
 * contract limits new unit test files to that directory.
 *
 * On the original code (voluntary: jurisdiction.code === "US-OTHER") the
 * US-AL case below fails: the result carries no basis and the voluntary label
 * is false even though the only effective published rules are voluntary.
 */

const {
  availableBrokerChoices,
  getInitialBrokerContext,
  listBrokersForChoice,
  selectBrokerChoiceContext,
} = vi.hoisted(() => ({
  availableBrokerChoices: vi.fn(),
  getInitialBrokerContext: vi.fn(),
  listBrokersForChoice: vi.fn(),
  selectBrokerChoiceContext: vi.fn(),
}));

vi.mock("@/lib/db/repositories/catalog", () => ({
  availableBrokerChoices,
  getInitialBrokerContext,
  listBrokersForChoice,
  selectBrokerChoiceContext,
}));

import { checkAvailability } from "@/app/availability/actions";
import type { JurisdictionRecord, LegalRuleSnapshot } from "@/lib/jurisdiction/types";

function snapshot(partial: Partial<LegalRuleSnapshot>): LegalRuleSnapshot {
  return {
    legalRuleId: "r1",
    legalRuleVersionId: "v1",
    legalRuleKey: "test",
    jurisdictionId: "j1",
    lawName: "Test law",
    version: 1,
    supportedRequestTypes: ["OPT_OUT"],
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
    ...partial,
  };
}

const voluntaryOptOut = snapshot({
  legalRuleKey: "us-broker-voluntary-opt-out",
  lawName: "Voluntary broker opt out and suppression policy",
  legalBasisText:
    "your published voluntary opt-out and suppression policy, without asserting a statutory right or the commencement of an unpublished future-law pack",
});

const statutoryStatePack = snapshot({
  legalRuleId: "r2",
  legalRuleKey: "ca-consumer-privacy-rights",
  lawName: "California Consumer Privacy Act",
  legalBasisText:
    "California Consumer Privacy Act (Civil Code section 1798.100 and following), for a qualifying California consumer and covered business",
});

const voluntarySuppression = snapshot({
  legalRuleId: "r3",
  legalRuleKey: "us-voluntary-broker-suppression",
  lawName: "Voluntary broker suppression policy",
  legalBasisText:
    "your published voluntary suppression policy, without asserting a statutory suppression right",
  supportedRequestTypes: ["SUPPRESSION"],
});

function jurisdiction(
  code: string,
  name: string,
  region: string | null
): JurisdictionRecord {
  return {
    id: `j-${code}`,
    code,
    name,
    countryCode: code.startsWith("US-") ? "US" : code,
    region,
    isActive: true,
  };
}

function mockCatalogue(record: JurisdictionRecord, rules: LegalRuleSnapshot[]) {
  getInitialBrokerContext.mockResolvedValue({
    resolved: {
      jurisdiction: record,
      rules,
      availableRequestTypes: ["OPT_OUT"],
      requiresLegalReview: true,
      confidence: "LOW",
      notes: [],
    },
    types: ["OPT_OUT"],
    templates: [],
    pilotPostalTemplateAvailable: false,
    postalRightsAvailable: [],
  });
  selectBrokerChoiceContext.mockResolvedValue(null);
  availableBrokerChoices.mockResolvedValue({ choices: [], truncated: false });
  listBrokersForChoice.mockResolvedValue({ items: [], selected: [], nextCursor: null });
}

async function check(area: string) {
  const data = new FormData();
  data.set("area", area);
  data.set("type", "OPT_OUT");
  const result = await checkAvailability(null, data);
  expect(result?.kind).toBe("ready");
  if (result?.kind !== "ready") throw new Error("expected a ready result");
  return result;
}

describe("checkAvailability basis label", () => {
  it("labels a future-US state voluntary-only when its only effective rules are the voluntary pack (US-AL shape)", async () => {
    mockCatalogue(jurisdiction("US-AL", "Alabama", "AL"), [voluntaryOptOut]);
    const result = await check("US-AL");
    expect(result.jurisdiction).toBe("Alabama");
    expect(result.basis).toBe("voluntary-only");
  });

  it("keeps the US-OTHER fallback voluntary-only", async () => {
    mockCatalogue(jurisdiction("US-OTHER", "United States — voluntary requests", null), [
      voluntaryOptOut,
    ]);
    const result = await check("US-TX");
    expect(result.basis).toBe("voluntary-only");
  });

  it("labels a jurisdiction with statutory and voluntary rules as mixed (US-CA shape)", async () => {
    mockCatalogue(jurisdiction("US-CA", "California", "CA"), [
      statutoryStatePack,
      voluntarySuppression,
    ]);
    const result = await check("US-CA");
    expect(result.basis).toBe("mixed");
  });

  it("labels a statutory jurisdiction as statutory", async () => {
    mockCatalogue(jurisdiction("DE", "Germany", null), [
      snapshot({
        legalRuleKey: "gdpr-access-rectification-erasure",
        lawName: "Regulation (EU) 2016/679 (General Data Protection Regulation)",
        legalBasisText: "Articles 15 to 17 of Regulation (EU) 2016/679",
      }),
    ]);
    const result = await check("DE");
    expect(result.basis).toBe("statutory");
  });
});
