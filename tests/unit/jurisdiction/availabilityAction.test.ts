import { describe, expect, it, vi } from "vitest";

/**
 * Tests for the D1 availability action contract: the result carries the
 * resolution `state` plus `scheduledStatutory` derived from basis metadata on
 * scheduled rules, the input is an explicit hypothetical preview, and domain
 * states are returned rather than thrown.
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
import type {
  JurisdictionRecord,
  LegalRuleSnapshot,
  ResolvedJurisdiction,
} from "@/lib/jurisdiction/types";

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
    basis: "STATUTORY",
    frameworkKey: "test-framework",
    status: "PUBLISHED",
    effectiveFrom: new Date("2026-01-01"),
    effectiveUntil: null,
    ...partial,
  };
}

const voluntaryOptOut = snapshot({
  legalRuleKey: "us-broker-voluntary-opt-out",
  lawName: "Voluntary broker opt out and suppression policy",
  basis: "VOLUNTARY",
  frameworkKey: "voluntary-broker-policy",
  legalBasisText:
    "your published voluntary opt-out and suppression policy, without asserting a statutory right or the commencement of an unpublished future-law pack",
});

const statutoryStatePack = snapshot({
  legalRuleId: "r2",
  legalRuleKey: "ca-consumer-privacy-rights",
  lawName: "California Consumer Privacy Act",
  basis: "STATUTORY",
  frameworkKey: "ccpa",
  legalBasisText:
    "California Consumer Privacy Act (Civil Code section 1798.100 and following), for a qualifying California consumer and covered business",
});

const voluntarySuppression = snapshot({
  legalRuleId: "r3",
  legalRuleKey: "us-voluntary-broker-suppression",
  lawName: "Voluntary broker suppression policy",
  basis: "VOLUNTARY",
  frameworkKey: "voluntary-broker-policy",
  legalBasisText:
    "your published voluntary suppression policy, without asserting a statutory suppression right",
  supportedRequestTypes: ["SUPPRESSION"],
});

const scheduledStatutoryDraft = snapshot({
  legalRuleId: "r4",
  legalRuleVersionId: "v4",
  legalRuleKey: "al-consumer-privacy-rights",
  lawName: "Alabama Personal Data Protection Act",
  basis: "STATUTORY",
  frameworkKey: "us-al-alpdpa",
  status: "DRAFT",
  effectiveFrom: new Date("2027-05-01T05:00:00.000Z"),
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

function mockCatalogue(
  record: JurisdictionRecord | null,
  rules: LegalRuleSnapshot[],
  options: {
    state?: ResolvedJurisdiction["state"];
    scheduledRules?: LegalRuleSnapshot[];
  } = {}
) {
  const state =
    options.state ??
    (record === null
      ? "valid-unsupported"
      : rules.length === 0
        ? "no-active-rules"
        : rules.every((rule) => rule.basis === "VOLUNTARY")
          ? "voluntary-only"
          : "eligible");
  getInitialBrokerContext.mockResolvedValue({
    resolved: {
      state,
      jurisdiction: record,
      rules,
      scheduledRules: options.scheduledRules ?? [],
      availableRequestTypes: ["OPT_OUT"],
      requiresLegalReview: true,
      confidence: "LOW",
      notes: [],
      hypothetical: true,
    } satisfies ResolvedJurisdiction,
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
  return checkAvailability(null, data);
}

describe("checkAvailability resolution states", () => {
  it("passes an explicit hypothetical preview input, never asserting residency", async () => {
    mockCatalogue(jurisdiction("DE", "Germany", null), [
      snapshot({ legalRuleKey: "gdpr-access-rectification-erasure" }),
    ]);
    await check("DE");
    expect(getInitialBrokerContext).toHaveBeenCalledWith(
      {
        countryCode: "DE",
        region: null,
        residencyConfirmed: false,
        purpose: "availability-preview",
      },
      "current"
    );
  });

  it("labels a future-US state voluntary-only with a scheduled statutory notice (US-AL shape)", async () => {
    mockCatalogue(jurisdiction("US-AL", "Alabama", "AL"), [voluntaryOptOut], {
      scheduledRules: [scheduledStatutoryDraft],
    });
    const result = await check("US-AL");
    expect(result?.kind).toBe("ready");
    if (result?.kind !== "ready") throw new Error("expected a ready result");
    expect(result.jurisdiction).toBe("Alabama");
    expect(result.state).toBe("voluntary-only");
    expect(result.scheduledStatutory).toBe(true);
  });

  it("keeps the US-OTHER fallback voluntary-only with no scheduled statutory rule", async () => {
    mockCatalogue(jurisdiction("US-OTHER", "United States — voluntary requests", null), [
      voluntaryOptOut,
    ]);
    const result = await check("US-TX");
    expect(result?.kind).toBe("ready");
    if (result?.kind !== "ready") throw new Error("expected a ready result");
    expect(result.state).toBe("voluntary-only");
    expect(result.scheduledStatutory).toBe(false);
  });

  it("reports a mixed statutory+voluntary jurisdiction as eligible without the voluntary disclaimer (US-CA shape)", async () => {
    mockCatalogue(jurisdiction("US-CA", "California", "CA"), [
      statutoryStatePack,
      voluntarySuppression,
    ]);
    const result = await check("US-CA");
    expect(result?.kind).toBe("ready");
    if (result?.kind !== "ready") throw new Error("expected a ready result");
    expect(result.state).toBe("eligible");
    expect(result.scheduledStatutory).toBe(false);
  });

  it("reports a statutory jurisdiction as eligible", async () => {
    mockCatalogue(jurisdiction("DE", "Germany", null), [
      snapshot({
        legalRuleKey: "gdpr-access-rectification-erasure",
        lawName: "Regulation (EU) 2016/679 (General Data Protection Regulation)",
        legalBasisText: "Articles 15 to 17 of Regulation (EU) 2016/679",
      }),
    ]);
    const result = await check("DE");
    expect(result?.kind).toBe("ready");
    if (result?.kind !== "ready") throw new Error("expected a ready result");
    expect(result.state).toBe("eligible");
  });

  it("returns the unsupported UI for a valid-unsupported resolution instead of throwing", async () => {
    mockCatalogue(null, [], { state: "valid-unsupported" });
    const result = await check("DE");
    expect(result).toMatchObject({ kind: "unsupported", state: "valid-unsupported" });
  });

  it("maps an unexpected catalogue failure to infrastructure-unavailable", async () => {
    getInitialBrokerContext.mockRejectedValue(new Error("database gone"));
    const result = await check("DE");
    expect(result).toMatchObject({
      kind: "unavailable",
      state: "infrastructure-unavailable",
    });
  });
});
