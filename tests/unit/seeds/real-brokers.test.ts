/**
 * Containment guard for the sourced (non-demo) broker seed data.
 *
 * A new STATUTORY coverage row asserts that a jurisdiction's law gives the
 * requester a right against the broker. New claims require a per-jurisdiction
 * legal review; every other route must be VOLUNTARY_OPT_OUT (a route the
 * broker offers voluntarily) or UNKNOWN (excluded from actionable
 * recommendations). The allowlist below is the only escape hatch for new
 * claims and each entry must name the reviewed rule behind the claim.
 *
 * The explicitly pinned origin/main US-CA/LiveRamp rows are preservation
 * fixtures, not new legal claims or verified CA support. They must remain
 * field-identical to the contributor's baseline; any deviation fails both
 * the baseline pin and the new-claim guard. Manual review and disabled
 * sending remain mandatory for those rows.
 *
 * The reviewed Germany pack (germany-brokers.ts, germany-postal-rights.ts)
 * keeps its own reviewed-rule references and is tracked separately.
 */
import { describe, expect, it } from "vitest";

import { REAL_BROKER_DRAFTS } from "@/prisma/seeds/data/real-brokers";
import { sourcedBrokerSeedData } from "@/prisma/seeds/realBrokers";

/**
 * slug -> reviewed-rule reference (legal-rule key or article citation plus
 * review date) that backs a new STATUTORY claim. Empty for this file: no entry
 * in real-brokers.ts currently has per-jurisdiction reviewed legal backing.
 */
const STATUTORY_ALLOWLIST: Readonly<Record<string, string>> = {};

/** Entries downgraded in the F-02a containment fix; each must keep its note. */
const DOWNGRADED_SLUGS = ["kaspr", "lexisnexis-risk-solutions"] as const;

interface MaterializedCoverageRow {
  slug: string;
  code: string;
  coverageType: string;
  confidence: string;
  isActive: boolean;
  supportedRequestTypes: readonly string[];
  notes: string;
}

/** Exact origin/main values preserved by the reservation repair. */
const RESERVED_BASELINE_ROWS: Readonly<Record<string, MaterializedCoverageRow>> = {
  "kaspr:US-CA": {
    slug: "kaspr",
    code: "US-CA",
    coverageType: "STATUTORY",
    confidence: "LOW",
    isActive: true,
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OBJECTION",
      "OPT_OUT",
      "SUPPRESSION",
      "CONSENT_WITHDRAWAL",
    ],
    notes:
      "KASPR SAS is a French B2B contact data broker focused on European and North American professional profiles, providing self-service access, deletion, correction, objection and opt-out requests.",
  },
  "lexisnexis-risk-solutions:US-CA": {
    slug: "lexisnexis-risk-solutions",
    code: "US-CA",
    coverageType: "STATUTORY",
    confidence: "LOW",
    isActive: true,
    supportedRequestTypes: ["ACCESS", "OPT_OUT", "SUPPRESSION"],
    notes:
      "LexisNexis Risk Solutions provides US consumer disclosure reports and state privacy / suppression opt-out forms. Some regulated data (e.g. FCRA/GLBA) is exempt from state privacy opt-outs.",
  },
  "liveramp:US-CA": {
    slug: "liveramp",
    code: "US-CA",
    coverageType: "VOLUNTARY_OPT_OUT",
    confidence: "LOW",
    isActive: true,
    supportedRequestTypes: ["OPT_OUT"],
    notes:
      "Official LiveRamp page reviewed on 2026-12-04. The Opt Out Request is available to everyone in the US and is separate from access, correction and deletion. Only the California opt-out route is enabled here; statutory applicability and other jurisdictions remain unconfirmed.",
  },
};

function materializedCoverageRows(): MaterializedCoverageRow[] {
  return REAL_BROKER_DRAFTS.flatMap((entry) =>
    sourcedBrokerSeedData(entry).jurisdictionCoverage.create.map((coverage) => ({
      slug: entry.slug,
      code: coverage.code,
      coverageType: coverage.coverageType,
      confidence: coverage.confidence,
      isActive: coverage.isActive,
      supportedRequestTypes: coverage.supportedRequestTypes,
      notes: coverage.notes,
    }))
  );
}

function rowKey(row: Pick<MaterializedCoverageRow, "slug" | "code">): string {
  return `${row.slug}:${row.code}`;
}

/** True only when every materialized field matches the pinned baseline. */
function matchesReservedBaseline(row: MaterializedCoverageRow): boolean {
  const expected = RESERVED_BASELINE_ROWS[rowKey(row)];
  return (
    expected !== undefined &&
    row.coverageType === expected.coverageType &&
    row.confidence === expected.confidence &&
    row.isActive === expected.isActive &&
    row.notes === expected.notes &&
    JSON.stringify(row.supportedRequestTypes) ===
      JSON.stringify(expected.supportedRequestTypes)
  );
}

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

  it("materializes no new STATUTORY jurisdiction coverage row without an allowlisted reference", () => {
    const unallowlisted = materializedCoverageRows().filter(
      (row) =>
        row.coverageType === "STATUTORY" &&
        !STATUTORY_ALLOWLIST[row.slug] &&
        !matchesReservedBaseline(row)
    );
    expect(
      unallowlisted.map(rowKey),
      "new materialized STATUTORY coverage row without a reviewed-rule reference"
    ).toEqual([]);
  });

  it("preserves the exact reserved baseline rows without marking CA support reviewed", () => {
    const rows = materializedCoverageRows();
    for (const [key, expected] of Object.entries(RESERVED_BASELINE_ROWS)) {
      const matching = rows.filter((row) => rowKey(row) === key);
      expect(matching, key).toHaveLength(1);
      expect(matching[0], key).toEqual(expected);
      const entry = REAL_BROKER_DRAFTS.find((draft) => draft.slug === expected.slug);
      expect(entry, key).toBeDefined();
      const payload = sourcedBrokerSeedData(entry!);
      expect(payload.manualReviewRequired, key).toBe(true);
      expect(payload.productionSendingEnabled, key).toBe(false);
      expect(STATUTORY_ALLOWLIST[expected.slug], key).toBeUndefined();
    }
  });

  it("keeps every non-baseline row on the reviewed downgrade", () => {
    const rows = materializedCoverageRows();
    for (const slug of DOWNGRADED_SLUGS) {
      const entry = REAL_BROKER_DRAFTS.find((draft) => draft.slug === slug);
      const route = entry?.verifiedManualRoute;
      expect(entry, `missing downgraded entry ${slug}`).toBeDefined();
      expect(route, `missing reviewed route ${slug}`).toBeDefined();
      const brokerRows = rows.filter(
        (row) => row.slug === slug && !matchesReservedBaseline(row)
      );
      expect(brokerRows.length, slug).toBeGreaterThan(0);
      for (const row of brokerRows) {
        expect(row.coverageType, rowKey(row)).toBe(route!.coverageType);
        expect(row.confidence, rowKey(row)).toBe(route!.coverageConfidence);
        expect(row.notes, rowKey(row)).toBe(route!.coverageNotes);
      }
    }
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
