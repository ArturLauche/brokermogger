import { describe, expect, it } from "vitest";
import {
  ADVISORY_BLOCKER_CODES,
  BLOCKER_CODES,
  BLOCKER_SEVERITIES,
  blockerSeverity,
  type BlockerCode,
  type BlockerIssue,
  type BlockerSeverity,
} from "@/lib/brokers/blockers";

const EXPECTED_BLOCKER_CODES = [
  "LOCATION_UNRESOLVED",
  "LOCATION_UNCONFIRMED",
  "NO_EFFECTIVE_LEGAL_BASIS",
  "NO_APPLICABLE_STATUTORY_RIGHT",
  "VOLUNTARY_ONLY",
  "RULE_NOT_YET_EFFECTIVE",
  "RULE_EXPIRED",
  "RULE_WITHDRAWN",
  "NO_REVIEWED_CONTROLLER_ROUTE",
  "COVERAGE_UNCONFIRMED",
  "CONTACT_MISSING",
  "CONTACT_INACTIVE",
  "CONTACT_UNVERIFIED",
  "CONTACT_INVALID_VALUE",
  "METHOD_INCOMPATIBLE",
  "DESTINATION_WITHDRAWN",
  "BROKER_INACTIVE",
  "BROKER_UNSAFE",
  "BROKER_ARCHIVED",
  "BROKER_DEMO_DATA",
  "MISSING_MATCHING_IDENTIFIER",
  "TEMPLATE_MISSING",
  "TEMPLATE_NOT_PUBLISHED",
  "LOCALE_UNSUPPORTED",
  "LOCALE_FALLBACK_USED",
  "SOURCE_REVIEW_DUE",
  "EXTERNAL_EMAIL_DISABLED",
  "OPERATOR_REVIEW_REQUIRED",
  "BACKEND_UNAVAILABLE",
] as const;

const EXPECTED_ADVISORY_CODES = [
  "SOURCE_REVIEW_DUE",
  "LOCALE_FALLBACK_USED",
  "COVERAGE_UNCONFIRMED",
] as const;

describe("D6 phase-0 blocker taxonomy", () => {
  it("pins the exact 29-code set", () => {
    expect(BLOCKER_CODES).toHaveLength(29);
    expect([...BLOCKER_CODES].sort()).toEqual([...EXPECTED_BLOCKER_CODES].sort());
  });

  it("contains no duplicate codes", () => {
    expect(new Set<string>(BLOCKER_CODES).size).toBe(BLOCKER_CODES.length);
  });

  it("pins the exact three-code advisory set", () => {
    expect(ADVISORY_BLOCKER_CODES).toHaveLength(3);
    expect([...ADVISORY_BLOCKER_CODES].sort()).toEqual(
      [...EXPECTED_ADVISORY_CODES].sort()
    );
    for (const code of ADVISORY_BLOCKER_CODES) {
      expect(BLOCKER_CODES).toContain(code);
    }
  });

  it("marks exactly the advisory codes advisory and every other code blocking", () => {
    const advisory = new Set<string>(ADVISORY_BLOCKER_CODES);
    for (const code of BLOCKER_CODES) {
      const expected: BlockerSeverity = advisory.has(code) ? "advisory" : "blocking";
      expect(blockerSeverity(code), code).toBe(expected);
      expect(BLOCKER_SEVERITIES[code], code).toBe(expected);
    }
  });

  it("maps every code in BLOCKER_SEVERITIES and no others", () => {
    expect(Object.keys(BLOCKER_SEVERITIES).sort()).toEqual([...BLOCKER_CODES].sort());
  });

  it("supports representative BlockerIssue shapes", () => {
    const blocking: BlockerIssue = {
      code: "CONTACT_MISSING",
      severity: blockerSeverity("CONTACT_MISSING"),
      channel: "EMAIL",
      contactMethodId: "method-1",
      message: "No contact method is on file for this broker.",
      details: { brokerSlug: "example-broker" },
    };
    expect(blocking.severity).toBe("blocking");

    const advisory: BlockerIssue = {
      code: "SOURCE_REVIEW_DUE",
      severity: blockerSeverity("SOURCE_REVIEW_DUE"),
      message: "The source review for this broker is due.",
    };
    expect(advisory.severity).toBe("advisory");

    const minimal: BlockerIssue = {
      code: "BACKEND_UNAVAILABLE",
      severity: "blocking",
      message: "The routing backend is unavailable.",
    };
    expect(minimal.channel).toBeUndefined();
    expect(minimal.contactMethodId).toBeUndefined();
    expect(minimal.details).toBeUndefined();
  });

  it("rejects codes, severities and channels outside the taxonomy", () => {
    // @ts-expect-error - LOCATION_PROVINCE_NO_PACK is not an approved code
    const unknownCode: BlockerCode = "LOCATION_PROVINCE_NO_PACK";
    // @ts-expect-error - "warning" is not a BlockerSeverity
    const unknownSeverity: BlockerSeverity = "warning";
    const invalidChannel: BlockerIssue = {
      code: "CONTACT_MISSING",
      severity: "blocking",
      message: "No contact method is on file for this broker.",
      // @ts-expect-error - "PIGEON" is not a RequestChannel
      channel: "PIGEON",
    };
    // @ts-expect-error - message is required on a BlockerIssue
    const noMessage: BlockerIssue = { code: "CONTACT_MISSING", severity: "blocking" };
    expect(unknownCode).toBeDefined();
    expect(unknownSeverity).toBeDefined();
    expect(invalidChannel.channel).toBe("PIGEON");
    expect(noMessage.code).toBe("CONTACT_MISSING");
  });
});
