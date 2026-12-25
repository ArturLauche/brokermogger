/**
 * D2 coverage confirmation contract tests (satellite semantics).
 *
 * The strict legal-review contract is opt-in (enforceLegalReview): existing
 * callers keep the legacy semantics until their rollout wave selects the
 * coverage-review satellite relation and opts in. Strict reads fail closed on
 * an absent satellite row, an unselected relation, an uncleared flag, or a
 * null/invalid binding. Synthetic rows only.
 */
import { describe, expect, it } from "vitest";

import {
  confirmedRequestCoverage,
  requestCoverage,
  type CoverageReviewRow,
  type RequestCoverage,
} from "@/lib/brokers/coverage";
import type { LegalRuleVersionRow } from "@/lib/brokers/routes";

const now = new Date("2026-12-24T12:00:00Z");

function coverageRow(overrides: Partial<RequestCoverage> = {}): RequestCoverage {
  return {
    jurisdictionId: "jur-de",
    isActive: true,
    coverageType: "STATUTORY",
    supportedRequestTypes: ["SUPPRESSION"],
    ...overrides,
  };
}

function reviewRow(overrides: Partial<CoverageReviewRow> = {}): CoverageReviewRow {
  return {
    requiresLegalReview: false,
    legalRuleVersion: boundVersion(),
    reviewedAt: new Date("2026-12-09T00:00:00Z"),
    reviewedBy: "Synthetic review",
    sourceUrl: "https://example.org/privacy",
    ...overrides,
  };
}

function boundVersion(overrides: Partial<LegalRuleVersionRow> = {}): LegalRuleVersionRow {
  return {
    status: "PUBLISHED",
    supportedRequestTypes: ["SUPPRESSION", "OBJECTION"],
    effectiveFrom: new Date("2018-05-25T00:00:00Z"),
    effectiveUntil: null,
    lastReviewedAt: new Date("2026-09-30T00:00:00Z"),
    legalRule: { jurisdictionId: "jur-de", isActive: true, deletedAt: null },
    ...overrides,
  };
}

describe("confirmedRequestCoverage legacy semantics (default)", () => {
  it("keeps today's behavior for callers that do not opt in", () => {
    expect(confirmedRequestCoverage(coverageRow(), "SUPPRESSION")).toBe(true);
    expect(confirmedRequestCoverage(coverageRow(), "DELETION")).toBe(false);
    expect(
      confirmedRequestCoverage(coverageRow({ isActive: false }), "SUPPRESSION")
    ).toBe(false);
    expect(
      confirmedRequestCoverage(coverageRow({ coverageType: "UNKNOWN" }), "SUPPRESSION")
    ).toBe(false);
    expect(confirmedRequestCoverage(undefined, "SUPPRESSION")).toBe(false);
  });

  it("ignores the review satellite unless the caller opts in", () => {
    expect(
      confirmedRequestCoverage(
        coverageRow({ review: reviewRow({ requiresLegalReview: true }) }),
        "SUPPRESSION"
      )
    ).toBe(true);
    expect(confirmedRequestCoverage(coverageRow({ review: null }), "SUPPRESSION")).toBe(
      true
    );
  });
});

describe("confirmedRequestCoverage strict contract (enforceLegalReview)", () => {
  const strict = { enforceLegalReview: true, now } as const;

  it("denies when the opted-in payload did not select the review relation", () => {
    // Fail-closed: an opted-in payload without the relation cannot prove review.
    expect(confirmedRequestCoverage(coverageRow(), "SUPPRESSION", strict)).toBe(false);
  });

  it("denies when the coverage row has no satellite row (absent = fail-closed default)", () => {
    expect(
      confirmedRequestCoverage(coverageRow({ review: null }), "SUPPRESSION", strict)
    ).toBe(false);
  });

  it("denies when the satellite flag is not explicitly cleared", () => {
    expect(
      confirmedRequestCoverage(
        coverageRow({ review: reviewRow({ requiresLegalReview: true }) }),
        "SUPPRESSION",
        strict
      )
    ).toBe(false);
  });

  it("excludes UNKNOWN rows under both semantics", () => {
    expect(
      confirmedRequestCoverage(
        coverageRow({ coverageType: "UNKNOWN", review: reviewRow() }),
        "SUPPRESSION",
        strict
      )
    ).toBe(false);
  });

  it("denies STATUTORY claims with a null binding or an unselected version relation", () => {
    expect(
      confirmedRequestCoverage(
        coverageRow({ review: reviewRow({ legalRuleVersion: null }) }),
        "SUPPRESSION",
        strict
      )
    ).toBe(false);
    // Opted in, satellite selected, but the nested version relation was not:
    // the binding cannot be proven.
    expect(
      confirmedRequestCoverage(
        coverageRow({
          review: { requiresLegalReview: false } satisfies CoverageReviewRow,
        }),
        "SUPPRESSION",
        strict
      )
    ).toBe(false);
  });

  it("denies STATUTORY claims whose binding fails the reviewed in-force predicate", () => {
    const invalidVersions = [
      boundVersion({ status: "DRAFT" }),
      boundVersion({ legalRule: { jurisdictionId: "jur-fr", isActive: true } }),
      boundVersion({ legalRule: { jurisdictionId: "jur-de", isActive: false } }),
      boundVersion({ supportedRequestTypes: ["ACCESS"] }),
      boundVersion({ effectiveFrom: new Date("2027-01-01T00:00:00Z") }),
      boundVersion({ effectiveUntil: new Date("2020-01-01T00:00:00Z") }),
      boundVersion({ lastReviewedAt: new Date("2027-01-01T00:00:00Z") }),
    ];
    for (const version of invalidVersions) {
      expect(
        confirmedRequestCoverage(
          coverageRow({ review: reviewRow({ legalRuleVersion: version }) }),
          "SUPPRESSION",
          strict
        )
      ).toBe(false);
    }
  });

  it("evaluates the binding per requested type across every supported type", () => {
    const multiType = boundVersion({ supportedRequestTypes: ["SUPPRESSION", "ACCESS"] });
    const row = coverageRow({
      supportedRequestTypes: ["SUPPRESSION", "ACCESS"],
      review: reviewRow({ legalRuleVersion: multiType }),
    });
    expect(confirmedRequestCoverage(row, "SUPPRESSION", strict)).toBe(true);
    expect(confirmedRequestCoverage(row, "ACCESS", strict)).toBe(true);
    // A type the version does not cover denies even when the row lists it.
    expect(confirmedRequestCoverage(row, "DELETION", strict)).toBe(false);
    // A version covering only one of the row's types denies the other type.
    const partialRow = coverageRow({
      supportedRequestTypes: ["SUPPRESSION", "ACCESS"],
      review: reviewRow({
        legalRuleVersion: boundVersion({ supportedRequestTypes: ["SUPPRESSION"] }),
      }),
    });
    expect(confirmedRequestCoverage(partialRow, "SUPPRESSION", strict)).toBe(true);
    expect(confirmedRequestCoverage(partialRow, "ACCESS", strict)).toBe(false);
  });

  it("confirms STATUTORY claims with a reviewed in-force binding (Germany pilot shape)", () => {
    expect(
      confirmedRequestCoverage(
        coverageRow({ review: reviewRow() }),
        "SUPPRESSION",
        strict
      )
    ).toBe(true);
  });

  it("confirms reviewed voluntary claims without a binding (voluntary regression)", () => {
    expect(
      confirmedRequestCoverage(
        coverageRow({
          coverageType: "VOLUNTARY_OPT_OUT",
          supportedRequestTypes: ["OPT_OUT"],
          review: reviewRow({ legalRuleVersion: null }),
        }),
        "OPT_OUT",
        strict
      )
    ).toBe(true);
    expect(
      confirmedRequestCoverage(
        coverageRow({
          coverageType: "VOLUNTARY_OPT_OUT",
          supportedRequestTypes: ["OPT_OUT"],
          review: reviewRow({ requiresLegalReview: true, legalRuleVersion: null }),
        }),
        "OPT_OUT",
        strict
      )
    ).toBe(false);
  });

  it("still requires the request type to be supported by the row", () => {
    expect(
      confirmedRequestCoverage(coverageRow({ review: reviewRow() }), "DELETION", strict)
    ).toBe(false);
  });
});

describe("requestCoverage", () => {
  it("finds the active row for a jurisdiction", () => {
    const rows = [
      coverageRow({ jurisdictionId: "jur-de", isActive: false }),
      coverageRow({ jurisdictionId: "jur-de" }),
      coverageRow({ jurisdictionId: "jur-fr" }),
    ];
    expect(requestCoverage(rows, "jur-de")?.isActive).toBe(true);
    expect(requestCoverage(rows, "jur-fr")?.jurisdictionId).toBe("jur-fr");
    expect(requestCoverage(rows, "jur-xx")).toBeUndefined();
  });
});
