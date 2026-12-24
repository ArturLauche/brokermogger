import { describe, expect, it } from "vitest";

import {
  classifyRuleBasis,
  deriveCellRuleMode,
  hasScheduledStatutoryVersions,
  isScheduledRuleVersion,
  isVoluntaryOnly,
  legalRuleSnapshotBasis,
  type ScheduledRuleVersionFields,
} from "@/lib/jurisdiction/basis";
import type { LegalRuleSnapshot } from "@/lib/jurisdiction/types";

/**
 * Metadata-only derivation tests (D1 contract). The basis comes from the
 * reviewed `basis` field on the parent rule, never from key/lawName/basis-text
 * substrings or jurisdiction codes.
 */

const NOW = new Date("2026-12-24T00:00:00.000Z");

function snapshot(partial: Partial<LegalRuleSnapshot>): LegalRuleSnapshot {
  return {
    legalRuleId: "r1",
    legalRuleVersionId: "v1",
    legalRuleKey: "test",
    jurisdictionId: "j1",
    lawName: "Test law",
    version: 1,
    supportedRequestTypes: ["DELETION"],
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

describe("classifyRuleBasis (metadata wrapper)", () => {
  it("classifies a voluntary-only set from basis metadata", () => {
    expect(classifyRuleBasis([{ basis: "VOLUNTARY" }])).toBe("voluntary-only");
  });

  it("classifies a statutory set", () => {
    expect(classifyRuleBasis([{ basis: "STATUTORY" }])).toBe("statutory");
  });

  it("classifies a mixed set", () => {
    expect(classifyRuleBasis([{ basis: "STATUTORY" }, { basis: "VOLUNTARY" }])).toBe(
      "mixed"
    );
    expect(classifyRuleBasis([{ basis: "VOLUNTARY" }, { basis: "STATUTORY" }])).toBe(
      "mixed"
    );
  });

  it("classifies an empty set as none", () => {
    expect(classifyRuleBasis([])).toBe("none");
  });

  it("ignores name substrings: a key and law name containing 'voluntary' with basis STATUTORY stays statutory", () => {
    const misleadingName = snapshot({
      legalRuleKey: "us-voluntary-broker-suppression",
      lawName: "Voluntary broker suppression policy",
      legalBasisText: "your published voluntary suppression policy",
      basis: "STATUTORY",
    });
    expect(classifyRuleBasis([legalRuleSnapshotBasis(misleadingName)])).toBe("statutory");
    expect(isVoluntaryOnly([legalRuleSnapshotBasis(misleadingName)])).toBe(false);
  });

  it("flags a voluntary rule outside US-OTHER from metadata alone (India pre-commencement shape)", () => {
    const indiaVoluntary = snapshot({
      jurisdictionId: "j-in",
      legalRuleKey: "india-voluntary-privacy-request",
      basis: "VOLUNTARY",
      frameworkKey: "voluntary-pre-commencement",
    });
    expect(isVoluntaryOnly([legalRuleSnapshotBasis(indiaVoluntary)])).toBe(true);
    expect(classifyRuleBasis([legalRuleSnapshotBasis(indiaVoluntary)])).toBe(
      "voluntary-only"
    );
  });
});

describe("isVoluntaryOnly", () => {
  it("is false for an empty set (vacuous truth must not label nothing as voluntary-only)", () => {
    expect(isVoluntaryOnly([])).toBe(false);
  });

  it("is true only when every rule is VOLUNTARY", () => {
    expect(isVoluntaryOnly([{ basis: "VOLUNTARY" }, { basis: "VOLUNTARY" }])).toBe(true);
    expect(isVoluntaryOnly([{ basis: "VOLUNTARY" }, { basis: "STATUTORY" }])).toBe(false);
  });
});

describe("deriveCellRuleMode", () => {
  it("derives statutory with the review flag from supporting rules (GDPR objection shape)", () => {
    const result = deriveCellRuleMode({
      supporting: [{ basis: "STATUTORY", requiresLegalReview: true }],
      scheduled: [],
    });
    expect(result.ruleMode).toBe("statutory");
    expect(result.requiresLegalReview).toBe(true);
  });

  it("derives statutory without the review flag when no supporting rule requires review", () => {
    const result = deriveCellRuleMode({
      supporting: [{ basis: "STATUTORY", requiresLegalReview: false }],
      scheduled: [],
    });
    expect(result.ruleMode).toBe("statutory");
    expect(result.requiresLegalReview).toBe(false);
  });

  it("derives voluntary only when every supporting rule is VOLUNTARY", () => {
    expect(
      deriveCellRuleMode({
        supporting: [
          { basis: "VOLUNTARY", requiresLegalReview: true },
          { basis: "VOLUNTARY", requiresLegalReview: false },
        ],
        scheduled: [],
      })
    ).toEqual({ ruleMode: "voluntary", requiresLegalReview: true });
    expect(
      deriveCellRuleMode({
        supporting: [
          { basis: "VOLUNTARY", requiresLegalReview: false },
          { basis: "STATUTORY", requiresLegalReview: false },
        ],
        scheduled: [],
      }).ruleMode
    ).toBe("statutory");
  });

  it("derives scheduled when only scheduled rules exist, and flags review", () => {
    expect(
      deriveCellRuleMode({ supporting: [], scheduled: [{ basis: "STATUTORY" }] })
    ).toEqual({ ruleMode: "scheduled", requiresLegalReview: true });
  });

  it("derives unsupported when nothing supports the type", () => {
    expect(deriveCellRuleMode({ supporting: [], scheduled: [] })).toEqual({
      ruleMode: "unsupported",
      requiresLegalReview: false,
    });
  });
});

describe("schedule helpers (metadata)", () => {
  const draft: ScheduledRuleVersionFields = {
    basis: "STATUTORY",
    status: "DRAFT",
    effectiveFrom: "2027-05-01T05:00:00.000Z",
  };
  const futurePublished: ScheduledRuleVersionFields = {
    basis: "STATUTORY",
    status: "PUBLISHED",
    effectiveFrom: "2027-05-12T18:30:00.000Z",
  };
  const effective: ScheduledRuleVersionFields = {
    basis: "STATUTORY",
    status: "PUBLISHED",
    effectiveFrom: "2018-05-25T00:00:00.000Z",
  };
  const scheduledVoluntary: ScheduledRuleVersionFields = {
    basis: "VOLUNTARY",
    status: "DRAFT",
    effectiveFrom: "2027-01-01T00:00:00.000Z",
  };

  it("detects DRAFT and future-PUBLISHED versions as scheduled", () => {
    expect(isScheduledRuleVersion(draft, NOW)).toBe(true);
    expect(isScheduledRuleVersion(futurePublished, NOW)).toBe(true);
    expect(isScheduledRuleVersion(effective, NOW)).toBe(false);
    expect(
      isScheduledRuleVersion(futurePublished, new Date("2027-06-01T00:00:00.000Z"))
    ).toBe(false);
  });

  it("detects a scheduled statutory basis from metadata, not names", () => {
    expect(hasScheduledStatutoryVersions([draft], NOW)).toBe(true);
    expect(hasScheduledStatutoryVersions([futurePublished], NOW)).toBe(true);
    expect(hasScheduledStatutoryVersions([effective], NOW)).toBe(false);
    expect(hasScheduledStatutoryVersions([scheduledVoluntary], NOW)).toBe(false);
  });

  it("does not treat a statutory-basis version with a voluntary-sounding key as voluntary", () => {
    // The old heuristic read key/lawName substrings; metadata ignores them.
    const misleading: ScheduledRuleVersionFields = {
      basis: "STATUTORY",
      status: "DRAFT",
      effectiveFrom: "2027-01-01T00:00:00.000Z",
    };
    expect(hasScheduledStatutoryVersions([misleading], NOW)).toBe(true);
  });
});

describe("legalRuleSnapshotBasis", () => {
  it("adapts a loaded snapshot to the metadata shape", () => {
    const adapted = legalRuleSnapshotBasis(snapshot({ basis: "VOLUNTARY" }));
    expect(adapted).toEqual({ basis: "VOLUNTARY" });
    expect(classifyRuleBasis([adapted])).toBe("voluntary-only");
  });
});
