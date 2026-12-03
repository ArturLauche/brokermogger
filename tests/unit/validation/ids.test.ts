import { describe, expect, it } from "vitest";

import {
  entityIdSchema,
  isoDateSchema,
  optionalEntityIdSchema,
} from "@/lib/validation/ids";

describe("boundary identifier and date schemas", () => {
  it("accepts cuid/uuid identifiers and rejects path or whitespace characters", () => {
    expect(entityIdSchema.safeParse("clx123abc_def-456").success).toBe(true);
    expect(entityIdSchema.safeParse("550e8400-e29b-41d4-a716-446655440000").success).toBe(
      true
    );

    for (const invalid of ["", "../etc", "abc/def", "abc def", "id?x=1", "id#frag"]) {
      expect(entityIdSchema.safeParse(invalid).success).toBe(false);
    }

    expect(optionalEntityIdSchema.parse("  ")).toBeNull();
    expect(optionalEntityIdSchema.safeParse("../bad").success).toBe(false);
  });

  it("rejects impossible calendar dates instead of rolling them forward", () => {
    expect(isoDateSchema.parse("2026-02-28").toISOString()).toBe(
      "2026-02-28T00:00:00.000Z"
    );
    expect(isoDateSchema.parse("2024-02-29").toISOString()).toBe(
      "2024-02-29T00:00:00.000Z"
    );

    for (const badDate of ["2026-02-31", "2026-02-29", "2026-04-31", "not-a-date"]) {
      expect(isoDateSchema.safeParse(badDate).success).toBe(false);
    }
  });
});
