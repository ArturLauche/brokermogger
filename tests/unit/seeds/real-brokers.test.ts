/**
 * Containment guard for the sourced (non-demo) broker seed data.
 *
 * A STATUTORY coverage row asserts that a jurisdiction's law gives the
 * requester a right against the broker. Shipped seed data may only carry that
 * claim where a per-jurisdiction legal review backs it; every other route must
 * be VOLUNTARY_OPT_OUT (a route the broker offers voluntarily) or UNKNOWN
 * (excluded from actionable recommendations). The allowlist below is the only
 * escape hatch and each entry must name the reviewed rule behind the claim.
 *
 * The reviewed Germany pack (germany-brokers.ts, germany-postal-rights.ts)
 * keeps its own reviewed-rule references and is tracked separately.
 */
import { describe, expect, it } from "vitest";

import { REAL_BROKER_DRAFTS } from "@/prisma/seeds/data/real-brokers";
import { sourcedBrokerSeedData } from "@/prisma/seeds/realBrokers";

/**
 * slug -> reviewed-rule reference (legal-rule key or article citation plus
 * review date) that backs a STATUTORY claim. Empty for this file: no entry in
 * real-brokers.ts currently has per-jurisdiction reviewed legal backing.
 */
const STATUTORY_ALLOWLIST: Readonly<Record<string, string>> = {};

/** Entries downgraded in the F-02a containment fix; each must keep its note. */
const DOWNGRADED_SLUGS = ["kaspr", "lexisnexis-risk-solutions"] as const;

describe("sourced broker seed coverage claims", () => {
  it("claims STATUTORY coverage only with an allowlisted reviewed-rule reference", () => {
    const unallowlisted = REAL_BROKER_DRAFTS.filter(
      (entry) =>
        entry.verifiedManualRoute?.coverageType === "STATUTORY" &&
        !STATUTORY_ALLOWLIST[entry.slug]
    );
    expect(
      unallowlisted.map((entry) => entry.slug),
      "STATUTORY coverage without a reviewed-rule reference"
    ).toEqual([]);
  });

  it("materializes no STATUTORY jurisdiction coverage row without an allowlisted reference", () => {
    const rows = REAL_BROKER_DRAFTS.flatMap((entry) =>
      sourcedBrokerSeedData(entry).jurisdictionCoverage.create.map((coverage) => ({
        slug: entry.slug,
        code: coverage.code,
        coverageType: coverage.coverageType,
      }))
    );
    const unallowlisted = rows.filter(
      (row) => row.coverageType === "STATUTORY" && !STATUTORY_ALLOWLIST[row.slug]
    );
    expect(
      unallowlisted.map((row) => `${row.slug}:${row.code}`),
      "materialized STATUTORY coverage row without a reviewed-rule reference"
    ).toEqual([]);
  });

  it("keeps every allowlist entry honest and backed by a reviewed rule", () => {
    for (const [slug, reference] of Object.entries(STATUTORY_ALLOWLIST)) {
      const entry = REAL_BROKER_DRAFTS.find((draft) => draft.slug === slug);
      expect(entry, `allowlist names unknown slug ${slug}`).toBeDefined();
      expect(
        entry?.verifiedManualRoute?.coverageType,
        `${slug} is allowlisted but does not claim STATUTORY`
      ).toBe("STATUTORY");
      expect(
        reference.length,
        `${slug} allowlist reference does not identify a reviewed rule`
      ).toBeGreaterThan(10);
    }
  });

  it("documents the per-jurisdiction legal-review limitation on downgraded entries", () => {
    for (const slug of DOWNGRADED_SLUGS) {
      const entry = REAL_BROKER_DRAFTS.find((draft) => draft.slug === slug);
      expect(entry, `missing downgraded entry ${slug}`).toBeDefined();
      expect(
        entry?.verifiedManualRoute?.coverageType,
        `${slug} still claims STATUTORY`
      ).not.toBe("STATUTORY");
      expect(
        entry?.verifiedManualRoute?.coverageNotes,
        `${slug} lost its legal-review limitation note`
      ).toMatch(/per-jurisdiction legal review/i);
    }
  });

  it("keeps the recorded evidence on every reviewed route", () => {
    for (const entry of REAL_BROKER_DRAFTS) {
      const route = entry.verifiedManualRoute;
      if (!route) continue;
      expect(entry.sourceUrl, `${entry.slug} lost sourceUrl`).toMatch(/^https:\/\//);
      expect(route.reviewedAt, `${entry.slug} lost reviewedAt`).toBeTruthy();
      expect(route.reviewedBy, `${entry.slug} lost reviewedBy`).toBeTruthy();
      expect(
        route.verificationNote.length,
        `${entry.slug} lost verificationNote`
      ).toBeGreaterThan(20);
      expect(
        route.coverageNotes.length,
        `${entry.slug} lost coverageNotes`
      ).toBeGreaterThan(20);
      expect(
        route.coverageConfidence,
        `${entry.slug} lost coverageConfidence`
      ).toBeTruthy();
      expect(
        route.responseBehaviorNotes.length,
        `${entry.slug} lost responseBehaviorNotes`
      ).toBeGreaterThan(20);
    }
  });
});
