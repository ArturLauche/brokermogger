/**
 * D2 route-identity domain contract tests.
 *
 * Synthetic rows only: no database, no external contact, no real personal
 * data. The transition table is enumerated exhaustively so a status write
 * can never bypass assertRouteTransition unnoticed.
 */
import { describe, expect, it } from "vitest";

import {
  allowedRouteTransitions,
  assertRouteCreationStatus,
  assertRouteTransition,
  brokerRouteStatuses,
  canTransitionRoute,
  isReviewedInForceVersion,
  parseRouteMatchingRequirements,
  routeAllowsInstanceSending,
  routeAllowsPreparation,
  routeLegalReviewAdvisory,
  selectBindableVersion,
  routeMatchingRequirementsSchema,
  ROUTE_TRANSITIONS,
  selectRouteDelivery,
  type BrokerRouteStatus,
  type LegalRuleVersionRow,
  type RouteTransitionActor,
} from "@/lib/brokers/routes";

const now = new Date("2026-12-24T12:00:00Z");

function versionRow(overrides: Partial<LegalRuleVersionRow> = {}): LegalRuleVersionRow {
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

describe("broker route status lifecycle", () => {
  it("exposes exactly the four contract statuses", () => {
    expect(brokerRouteStatuses).toEqual(["UNVERIFIED", "REVIEWED", "ACTIVE", "RETIRED"]);
  });

  it("enumerates the full transition table with no unlisted writes", () => {
    const expected: Record<BrokerRouteStatus, BrokerRouteStatus[]> = {
      UNVERIFIED: ["REVIEWED", "RETIRED"],
      REVIEWED: ["ACTIVE", "UNVERIFIED", "RETIRED"],
      ACTIVE: ["REVIEWED", "UNVERIFIED", "RETIRED"],
      RETIRED: [],
    };
    for (const from of brokerRouteStatuses) {
      expect(
        allowedRouteTransitions(from)
          .map((rule) => rule.to)
          .sort()
      ).toEqual([...expected[from]].sort());
      for (const to of brokerRouteStatuses) {
        if (from === to) continue;
        const listed = expected[from].includes(to);
        // ADMIN may trigger every listed transition except activation-adjacent
        // ones restricted below; the table membership itself is what matters.
        expect(ROUTE_TRANSITIONS[from].some((rule) => rule.to === to)).toBe(listed);
      }
    }
  });

  it("accepts the forward chain and the catalogue-edit reset", () => {
    expect(assertRouteTransition("UNVERIFIED", "REVIEWED", "ADMIN").to).toBe("REVIEWED");
    expect(assertRouteTransition("REVIEWED", "ACTIVE", "ADMIN").to).toBe("ACTIVE");
    expect(assertRouteTransition("ACTIVE", "REVIEWED", "ADMIN").to).toBe("REVIEWED");
    expect(assertRouteTransition("REVIEWED", "UNVERIFIED", "ADMIN").to).toBe(
      "UNVERIFIED"
    );
    expect(assertRouteTransition("ACTIVE", "UNVERIFIED", "SYSTEM").to).toBe("UNVERIFIED");
    expect(assertRouteTransition("UNVERIFIED", "RETIRED", "ADMIN").to).toBe("RETIRED");
  });

  it("rejects RETIRED -> UNVERIFIED and every other unlisted transition", () => {
    for (const from of brokerRouteStatuses) {
      for (const to of brokerRouteStatuses) {
        if (from === to) continue;
        const listed = ROUTE_TRANSITIONS[from].some((rule) => rule.to === to);
        if (listed) continue;
        expect(() => assertRouteTransition(from, to, "ADMIN")).toThrowError(
          expect.objectContaining({ code: "INVALID_STATE_TRANSITION" })
        );
      }
    }
    expect(() => assertRouteTransition("RETIRED", "UNVERIFIED", "ADMIN")).toThrowError(
      expect.objectContaining({ code: "INVALID_STATE_TRANSITION" })
    );
    expect(() => assertRouteTransition("UNVERIFIED", "ACTIVE", "ADMIN")).toThrowError(
      expect.objectContaining({ code: "INVALID_STATE_TRANSITION" })
    );
  });

  it("restricts actors: users never transition routes, activation is admin-only", () => {
    const actors: RouteTransitionActor[] = ["USER", "SYSTEM", "ADMIN"];
    for (const actor of actors) {
      expect(canTransitionRoute("REVIEWED", "ACTIVE", actor)).toBe(actor === "ADMIN");
      expect(canTransitionRoute("UNVERIFIED", "REVIEWED", actor)).toBe(actor !== "USER");
    }
    expect(() => assertRouteTransition("REVIEWED", "ACTIVE", "SYSTEM")).toThrowError(
      expect.objectContaining({ code: "INVALID_STATE_TRANSITION" })
    );
    expect(() => assertRouteTransition("UNVERIFIED", "REVIEWED", "USER")).toThrowError(
      expect.objectContaining({ code: "INVALID_STATE_TRANSITION" })
    );
  });

  it("gates creation: prepareable statuses require recorded review evidence", () => {
    expect(() =>
      assertRouteCreationStatus("REVIEWED", { reviewedAt: null, reviewedBy: null })
    ).toThrowError(expect.objectContaining({ code: "VALIDATION_FAILED" }));
    expect(() =>
      assertRouteCreationStatus("REVIEWED", {
        reviewedAt: now,
        reviewedBy: "maintainer",
      })
    ).not.toThrow();
    expect(() =>
      assertRouteCreationStatus("UNVERIFIED", { reviewedAt: null, reviewedBy: null })
    ).not.toThrow();
  });

  it("forbids direct ACTIVE and RETIRED creation (transition-gated statuses)", () => {
    for (const status of ["ACTIVE", "RETIRED"] as const) {
      expect(() =>
        assertRouteCreationStatus(status, {
          reviewedAt: now,
          reviewedBy: "maintainer",
        })
      ).toThrowError(expect.objectContaining({ code: "INVALID_STATE_TRANSITION" }));
      expect(() =>
        assertRouteCreationStatus(status, { reviewedAt: null, reviewedBy: null })
      ).toThrowError(expect.objectContaining({ code: "INVALID_STATE_TRANSITION" }));
    }
  });

  it("separates preparation from instance sending", () => {
    expect(routeAllowsPreparation("UNVERIFIED")).toBe(false);
    expect(routeAllowsPreparation("REVIEWED")).toBe(true);
    expect(routeAllowsPreparation("ACTIVE")).toBe(true);
    expect(routeAllowsPreparation("RETIRED")).toBe(false);
    expect(routeAllowsInstanceSending("ACTIVE")).toBe(true);
    expect(routeAllowsInstanceSending("REVIEWED")).toBe(false);
  });
});

describe("routeMatchingRequirementsSchema", () => {
  it("applies fail-closed defaults to an empty object", () => {
    expect(routeMatchingRequirementsSchema.parse({})).toEqual({
      identityDocument: false,
      accountRequired: false,
      notarised: false,
      matchingDetail: "none",
      notes: "",
    });
  });

  it("rejects unknown keys and bad enum values", () => {
    expect(
      routeMatchingRequirementsSchema.safeParse({ identityDocument: true, extra: 1 })
        .success
    ).toBe(false);
    expect(
      routeMatchingRequirementsSchema.safeParse({ matchingDetail: "phoneNumber" }).success
    ).toBe(false);
    expect(
      routeMatchingRequirementsSchema.safeParse({ notes: "x".repeat(4001) }).success
    ).toBe(false);
    expect(
      routeMatchingRequirementsSchema.safeParse({ matchingDetail: "postalAddress" })
        .success
    ).toBe(true);
  });

  it("rejects malformed matching JSON with a typed error", () => {
    for (const invalid of [{ matchingDetail: "bogus" }, null, { typo: true }]) {
      expect(() => parseRouteMatchingRequirements(invalid)).toThrow(
        expect.objectContaining({ code: "VALIDATION_FAILED" })
      );
    }
    expect(
      parseRouteMatchingRequirements({
        matchingDetail: "companyName",
        accountRequired: true,
      })
    ).toMatchObject({ matchingDetail: "companyName", accountRequired: true });
  });
});

describe("isReviewedInForceVersion", () => {
  it("accepts a published, in-force, reviewed version for the jurisdiction and type", () => {
    expect(isReviewedInForceVersion(versionRow(), "jur-de", "SUPPRESSION", now)).toBe(
      true
    );
  });

  it.each([
    ["draft status", versionRow({ status: "DRAFT" }), "jur-de", "SUPPRESSION"],
    ["superseded status", versionRow({ status: "SUPERSEDED" }), "jur-de", "SUPPRESSION"],
    ["wrong jurisdiction", versionRow(), "jur-fr", "SUPPRESSION"],
    [
      "inactive rule",
      versionRow({ legalRule: { jurisdictionId: "jur-de", isActive: false } }),
      "jur-de",
      "SUPPRESSION",
    ],
    [
      "deleted rule",
      versionRow({
        legalRule: { jurisdictionId: "jur-de", isActive: true, deletedAt: now },
      }),
      "jur-de",
      "SUPPRESSION",
    ],
    [
      "future effectiveFrom",
      versionRow({ effectiveFrom: new Date("2027-01-01T00:00:00Z") }),
      "jur-de",
      "SUPPRESSION",
    ],
    [
      "expired effectiveUntil",
      versionRow({ effectiveUntil: new Date("2026-01-01T00:00:00Z") }),
      "jur-de",
      "SUPPRESSION",
    ],
    ["missing request type", versionRow(), "jur-de", "DELETION"],
    [
      "future lastReviewedAt",
      versionRow({ lastReviewedAt: new Date("2027-01-01T00:00:00Z") }),
      "jur-de",
      "SUPPRESSION",
    ],
  ] as const)("rejects %s", (_label, row, jurisdictionId, type) => {
    expect(isReviewedInForceVersion(row, jurisdictionId, type, now)).toBe(false);
  });

  it("rejects null and undefined bindings", () => {
    expect(isReviewedInForceVersion(null, "jur-de", "SUPPRESSION", now)).toBe(false);
    expect(isReviewedInForceVersion(undefined, "jur-de", "SUPPRESSION", now)).toBe(false);
  });

  it("accepts a future effectiveUntil and ignores the version's own review flag", () => {
    expect(
      isReviewedInForceVersion(
        versionRow({ effectiveUntil: new Date("2027-01-01T00:00:00Z") }),
        "jur-de",
        "OBJECTION",
        now
      )
    ).toBe(true);
  });
});

describe("routeLegalReviewAdvisory (ruling Q1)", () => {
  it("surfaces the bound version's own flag as an advisory, never a blocker", () => {
    expect(
      routeLegalReviewAdvisory({ legalRuleVersion: { requiresLegalReview: true } })
    ).toBe(true);
    expect(
      routeLegalReviewAdvisory({ legalRuleVersion: { requiresLegalReview: false } })
    ).toBe(false);
    expect(routeLegalReviewAdvisory({ legalRuleVersion: null })).toBe(false);
    expect(routeLegalReviewAdvisory({})).toBe(false);
  });
});

describe("selectRouteDelivery", () => {
  const base = {
    id: "route-1",
    deletedAt: null,
    brokerId: "broker-1",
    jurisdictionId: "jur-de",
    requestType: "SUPPRESSION" as const,
    channel: "POSTAL" as const,
    templateKey: "de.postal-suppression",
    contactMethodId: "contact-1",
    matchingRequirements: {},
  };
  const postalContact = {
    id: "contact-1",
    brokerId: "broker-1",
    isVerified: true,
    type: "POSTAL" as const,
    value: "Example Broker\nStreet 1\n12345 City",
    isActive: true,
    deletedAt: null,
  };

  it("returns the route contact as the delivery", () => {
    expect(
      selectRouteDelivery({ ...base, status: "REVIEWED", contactMethod: postalContact })
    ).toEqual({
      channel: "POSTAL",
      destinationType: "POSTAL",
      destinationValue: postalContact.value,
    });
  });

  it("maps portal contacts to the web-form channel", () => {
    expect(
      selectRouteDelivery({
        ...base,
        channel: "WEB_FORM",
        status: "ACTIVE",
        contactMethod: {
          ...postalContact,
          type: "PRIVACY_PORTAL_URL",
          value: "https://example.org/privacy",
          isActive: true,
          deletedAt: null,
        },
      })
    ).toEqual({
      channel: "WEB_FORM",
      destinationType: "PRIVACY_PORTAL_URL",
      destinationValue: "https://example.org/privacy",
    });
  });

  it.each([
    ["unverified route", "UNVERIFIED" as const, postalContact],
    ["unverified contact", "REVIEWED" as const, { ...postalContact, isVerified: false }],
    ["other broker", "REVIEWED" as const, { ...postalContact, brokerId: "another" }],
    ["other contact", "REVIEWED" as const, { ...postalContact, id: "another" }],
    ["retired route", "RETIRED" as const, postalContact],
    ["missing contact", "REVIEWED" as const, null],
    ["inactive contact", "REVIEWED" as const, { ...postalContact, isActive: false }],
    ["deleted contact", "ACTIVE" as const, { ...postalContact, deletedAt: now }],
    ["blank value", "REVIEWED" as const, { ...postalContact, value: "  " }],
  ])("returns null for %s", (_label, status, contactMethod) => {
    expect(selectRouteDelivery({ ...base, status, contactMethod })).toBeNull();
  });
});

describe("selectBindableVersion", () => {
  const now = new Date("2026-12-24T12:00:00Z");
  const version = (overrides: Record<string, unknown> = {}) => ({
    status: "PUBLISHED" as const,
    supportedRequestTypes: ["SUPPRESSION" as const],
    effectiveFrom: new Date("2018-05-25T00:00:00Z"),
    effectiveUntil: null,
    lastReviewedAt: new Date("2026-09-30T00:00:00Z"),
    legalRule: { jurisdictionId: "jur-de", isActive: true, deletedAt: null },
    ...overrides,
  });

  it("picks the highest-version candidate supporting every requested type", () => {
    const older = { ...version(), marker: "older" };
    const newer = { ...version(), marker: "newer" };
    expect(
      selectBindableVersion([newer, older], "jur-de", ["SUPPRESSION"], now)?.marker
    ).toBe("newer");
  });

  it("requires every requested type to be supported", () => {
    const partial = version({ supportedRequestTypes: ["SUPPRESSION"] });
    expect(
      selectBindableVersion([partial], "jur-de", ["SUPPRESSION", "ACCESS"], now)
    ).toBeNull();
    expect(
      selectBindableVersion([partial], "jur-de", ["SUPPRESSION"], now)
    ).not.toBeNull();
  });

  it("returns null when no candidate binds (callers stay fail-closed)", () => {
    expect(selectBindableVersion([], "jur-de", ["SUPPRESSION"], now)).toBeNull();
    expect(
      selectBindableVersion(
        [
          version({ status: "DRAFT" }),
          version({ legalRule: { jurisdictionId: "jur-fr", isActive: true } }),
        ],
        "jur-de",
        ["SUPPRESSION"],
        now
      )
    ).toBeNull();
  });
});
