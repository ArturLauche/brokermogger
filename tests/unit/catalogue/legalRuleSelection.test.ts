import { describe, expect, it } from "vitest";
import { selectEffectiveLegalRuleVersions } from "@/lib/db/repositories/catalog";

describe("selectEffectiveLegalRuleVersions", () => {
  it("does not let an older archived future version shadow a newer published version", () => {
    const versions = [
      // Ordered by legalRuleId ASC, effectiveFrom DESC, version DESC (matching Prisma query)
      {
        id: "v2",
        legalRuleId: "rule-1",
        status: "ARCHIVED",
        version: 2,
        effectiveFrom: new Date("2027-01-01T00:00:00Z"),
        effectiveUntil: null,
      },
      {
        id: "v3",
        legalRuleId: "rule-1",
        status: "PUBLISHED",
        version: 3,
        effectiveFrom: new Date("2026-12-05T00:00:00Z"),
        effectiveUntil: null,
      },
      {
        id: "v1",
        legalRuleId: "rule-1",
        status: "ARCHIVED",
        version: 1,
        effectiveFrom: new Date("2025-01-01T00:00:00Z"),
        effectiveUntil: null,
      },
    ];

    const selected = selectEffectiveLegalRuleVersions(
      versions,
      new Date("2027-02-01T00:00:00Z")
    );
    expect(selected.map((row) => row.id)).toEqual(["v3"]);
  });

  it("still prevents an expired or archived newer replacement from reviving its predecessor", () => {
    const expiredReplacement = [
      {
        id: "v2",
        legalRuleId: "rule-expired",
        status: "PUBLISHED",
        version: 2,
        effectiveFrom: new Date("2026-01-01T00:00:00Z"),
        effectiveUntil: new Date("2026-06-01T00:00:00Z"),
      },
      {
        id: "v1",
        legalRuleId: "rule-expired",
        status: "SUPERSEDED",
        version: 1,
        effectiveFrom: new Date("2025-01-01T00:00:00Z"),
        effectiveUntil: null,
      },
    ];
    expect(
      selectEffectiveLegalRuleVersions(
        expiredReplacement,
        new Date("2026-07-01T00:00:00Z")
      )
    ).toEqual([]);

    const archivedReplacement = [
      {
        id: "v2",
        legalRuleId: "rule-archived",
        status: "ARCHIVED",
        version: 2,
        effectiveFrom: new Date("2026-01-01T00:00:00Z"),
        effectiveUntil: null,
      },
      {
        id: "v1",
        legalRuleId: "rule-archived",
        status: "PUBLISHED",
        version: 1,
        effectiveFrom: new Date("2025-01-01T00:00:00Z"),
        effectiveUntil: null,
      },
    ];
    expect(
      selectEffectiveLegalRuleVersions(
        archivedReplacement,
        new Date("2026-07-01T00:00:00Z")
      )
    ).toEqual([]);
  });
});
