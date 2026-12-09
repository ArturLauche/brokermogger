import { describe, expect, it } from "vitest";

import { parseCreatedCount } from "@/lib/requests/createdCount";

describe("strict created-count parsing", () => {
  it.each([
    ["1", 1],
    ["12", 12],
  ])("accepts a plain decimal count (%s)", (raw, expected) => {
    expect(parseCreatedCount(raw)).toBe(expected);
  });

  it.each([undefined, "", "0", "1e1", "0x10", "-1", "+1", " 1", "1 ", "1.0", "abc"])(
    "rejects non-decimal or non-positive input (%j)",
    (raw) => {
      expect(parseCreatedCount(raw)).toBeNull();
    }
  );

  it("rejects counts beyond the safe integer range instead of rounding them", () => {
    expect(parseCreatedCount("9007199254740993")).toBeNull();
  });
});
