import { describe, expect, it } from "vitest";
import { householdDecisionSchema } from "@/lib/household/validation";

const input = {
  token: "x".repeat(43),
  ipHash: null,
  userAgentHash: null,
};

describe("household consent confirmations", () => {
  it.each([
    [false, true, ["adultConfirmed"]],
    [true, false, ["residencyConfirmed"]],
    [false, false, ["adultConfirmed", "residencyConfirmed"]],
  ] as const)(
    "identifies each missing confirmation for adult=%s and residence=%s",
    (adultConfirmed, residencyConfirmed, fields) => {
      const result = householdDecisionSchema.safeParse({
        ...input,
        decision: "agree",
        adultConfirmed,
        residencyConfirmed,
      });
      expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(fields);
    }
  );

  it.each(["decline", "revoke"])(
    "allows a person to %s without either confirmation",
    (decision) => {
      expect(householdDecisionSchema.safeParse({ ...input, decision }).success).toBe(
        true
      );
    }
  );
});
