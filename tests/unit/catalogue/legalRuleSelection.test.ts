import { describe, expect, it } from "vitest";
import { selectEffectiveLegalRuleVersions } from "@/lib/catalogue/legalRuleSchedule";

function publication(
  version: number,
  status: string,
  effectiveFrom: string,
  updatedAt: string,
  effectiveUntil?: string
) {
  return {
    legalRuleId: "rule-1",
    version,
    status,
    effectiveFrom: new Date(effectiveFrom),
    updatedAt: new Date(updatedAt),
    effectiveUntil: effectiveUntil ? new Date(effectiveUntil) : null,
  };
}

// Rows are ordered by descending effective time, then descending version, as in Prisma.
describe("selectEffectiveLegalRuleVersions", () => {
  it.each(["ARCHIVED", "SUPERSEDED"])(
    "skips a schedule marked %s before it was due, even after its start time",
    (status) => {
      const canceled = publication(3, status, "2027-07-01", "2027-01-02");
      const current = publication(2, "PUBLISHED", "2027-04-01", "2027-01-03");

      expect(
        selectEffectiveLegalRuleVersions([canceled, current], new Date("2027-08-01"))
      ).toEqual([current]);
    }
  );

  it.each([
    ["expired", publication(2, "PUBLISHED", "2027-07-01", "2027-01-02", "2027-08-01")],
    ["withdrawn", publication(2, "ARCHIVED", "2027-07-01", "2027-07-02")],
  ] as const)(
    "does not fall back after a replacement has %s",
    (_description, replacement) => {
      const predecessor = publication(3, "PUBLISHED", "2027-04-01", "2027-01-03");

      expect(
        selectEffectiveLegalRuleVersions(
          [replacement, predecessor],
          new Date("2027-08-01")
        )
      ).toEqual([]);
    }
  );
});
