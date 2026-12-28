import { describe, expect, it } from "vitest";
import {
  CATALOGUE_PACK_IDS,
  type CataloguePackDataSources,
  type CataloguePackId,
  type CataloguePackInstallKind,
  type CataloguePackReview,
  type CataloguePackScope,
  type CataloguePackState,
  type CataloguePackStatus,
} from "@/lib/catalogue/packs/types";

/**
 * D4 phase-0 contract tests for the catalogue pack foundation types.
 *
 * The fixtures below are neutral shape checks only: they assert no
 * pack-specific legal claims and instantiate no reserved-lane content.
 */

// Compile-time: every approved id is assignable to CataloguePackId.
const packIds: readonly CataloguePackId[] = CATALOGUE_PACK_IDS;

// Compile-time: every documented literal is a member of its union.
const packStates: readonly CataloguePackState[] = [
  "not-installed",
  "partial",
  "installed",
  "outdated",
  "conflict",
  "legacy-unverified",
];
const installKinds: readonly CataloguePackInstallKind[] = [
  "convergent-seed",
  "transition-upgrade",
];
const packStatuses: readonly CataloguePackStatus[] = ["stable", "pilot"];

// Compile-time shape fixtures (satisfies) with placeholder values that
// describe no real pack.
const scopeFixture = {
  jurisdictionCodes: ["XX"],
  countryCodes: ["XX"],
  legalScopeSummary: "Shape fixture only; not a real pack scope.",
} satisfies CataloguePackScope;

const dataSourcesFixture = {
  jurisdictionCodes: ["XX"],
  legalRuleKeys: ["XX/example-rule"],
  templateKeys: ["example-template"],
  settingKeys: ["example.setting"],
  brokerSlugs: ["example-broker"],
} satisfies CataloguePackDataSources;

const reviewFixture = {
  reviewedAt: "2026-01-01",
  reviewedBy: "pack-types-shape-fixture",
  sourceUrls: ["https://example.invalid/source"],
  requiresLegalReview: true,
  limitations: ["Shape fixture only; no real-world behavior observed."],
} satisfies CataloguePackReview;

describe("CATALOGUE_PACK_IDS", () => {
  it("equals exactly the four approved ids in order", () => {
    expect(CATALOGUE_PACK_IDS).toEqual([
      "core",
      "liveramp",
      "germany",
      "germany-postal-rights",
    ]);
  });

  it("contains four unique non-empty ids", () => {
    expect(packIds).toHaveLength(4);
    expect(new Set(packIds).size).toBe(4);
    for (const id of packIds) {
      expect(id.length).toBeGreaterThan(0);
    }
  });
});

describe("catalogue pack union types", () => {
  it("admits every documented state, install kind and status literal", () => {
    expect(packStates).toHaveLength(6);
    expect(installKinds).toHaveLength(2);
    expect(packStatuses).toHaveLength(2);
  });
});

describe("catalogue pack metadata interfaces", () => {
  it("accepts neutral scope, dataSources and review shape fixtures", () => {
    expect(scopeFixture.jurisdictionCodes).toEqual(["XX"]);
    expect(scopeFixture.legalScopeSummary.length).toBeGreaterThan(0);
    expect(dataSourcesFixture.legalRuleKeys).toEqual(["XX/example-rule"]);
    expect(dataSourcesFixture.brokerSlugs).toEqual(["example-broker"]);
    expect(reviewFixture.requiresLegalReview).toBe(true);
    expect(reviewFixture.limitations).toHaveLength(1);
  });
});
