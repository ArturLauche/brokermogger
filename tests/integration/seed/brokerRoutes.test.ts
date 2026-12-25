/**
 * D2 foundation integration test: declared route creation and coverage-review
 * satellite packages via the post-migrate backfill
 * (scripts/backfill-broker-routes.ts) against a real database.
 *
 * Covers: the five Germany pilot routes created from their seed declarations
 * with the Q1 review references and GDPR version bindings (amended R4), the
 * satellite review packages created for their coverage rows, the P0
 * preserve-list, blanket demotion of a synthetic legacy broker (R1, legacy
 * coverageType only — satellite absence stays fail-closed), and re-run
 * idempotency. Synthetic data only; no external contact.
 */
import { randomUUID } from "node:crypto";
import type { RequestType } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { confirmedRequestCoverage } from "@/lib/brokers/coverage";
import { assertRouteTransition } from "@/lib/brokers/routes";
import { backfillBrokerRoutes } from "@/scripts/backfill-broker-routes";
import { GERMANY_BROKER_PILOT } from "@/prisma/seeds/data/germany-brokers";
import { GERMANY_POSTAL_RIGHTS_BROKERS } from "@/prisma/seeds/data/germany-postal-rights";
import type { ReviewedPostalBrokerSeed } from "@/prisma/seeds/data/real-brokers";
import { seedJurisdictions } from "@/prisma/seeds/jurisdictions";
import { seedLegalRules } from "@/prisma/seeds/legalRules";
import {
  resolveSourcedBrokerCoverage,
  seedRealBrokerDrafts,
  sourcedBrokerSeedData,
} from "@/prisma/seeds/realBrokers";
import { testPrisma } from "../../helpers/db";
import { workflowProfileFixture } from "../../helpers/workflow";

const GERMANY_ENTRIES = [...GERMANY_BROKER_PILOT, ...GERMANY_POSTAL_RIGHTS_BROKERS];

/** Full-row snapshot (incl. updatedAt) — byte-identical comparison proves zero writes. */
async function snapshotWritableState() {
  const coverage = await testPrisma.brokerJurisdictionCoverage.findMany({
    orderBy: { id: "asc" },
  });
  const satellites = await testPrisma.brokerJurisdictionCoverageReview.findMany({
    orderBy: { id: "asc" },
  });
  const routes = await testPrisma.brokerRequestRoute.findMany({ orderBy: { id: "asc" } });
  return JSON.stringify({ coverage, satellites, routes });
}

async function installGermanyBrokers() {
  const germany = await testPrisma.jurisdiction.findUniqueOrThrow({
    where: { code: "DE" },
  });
  for (const entry of GERMANY_ENTRIES) {
    const data = resolveSourcedBrokerCoverage(
      sourcedBrokerSeedData(entry),
      new Map([["DE", germany.id]])
    );
    await testPrisma.broker.create({ data });
  }
}

/** Install exactly one declared Germany entry (legacy rows only). */
async function installGermanyEntry(slug: string) {
  const entry = GERMANY_ENTRIES.find((candidate) => candidate.slug === slug);
  if (!entry) throw new Error(`Unknown Germany entry ${slug}`);
  const germany = await testPrisma.jurisdiction.findUniqueOrThrow({
    where: { code: "DE" },
  });
  await testPrisma.broker.create({
    data: resolveSourcedBrokerCoverage(
      sourcedBrokerSeedData(entry),
      new Map([["DE", germany.id]])
    ),
  });
  return entry;
}

/** Opt-in strict coverage read (D2): fail-closed on absent/uncleared/invalid. */
async function strictCoverageConfirmed(slug: string, type: RequestType) {
  const row = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
    where: { broker: { slug } },
    include: {
      review: { include: { legalRuleVersion: { include: { legalRule: true } } } },
    },
  });
  return confirmedRequestCoverage(row, type, { enforceLegalReview: true });
}

describe("D2 foundation broker request routes", () => {
  it("creates the declared Germany routes with bindings and applies the backfill idempotently", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    await seedRealBrokerDrafts(testPrisma);
    await installGermanyBrokers();

    // Dry run first: plans the five declared routes, changes nothing.
    const dryRun = await backfillBrokerRoutes(testPrisma, { apply: false });
    expect(dryRun.mode).toBe("dry-run");
    expect(dryRun.warnings).toEqual([]);
    const plannedGermany = dryRun.declaredRoutes.filter(
      (route) => route.jurisdictionCode === "DE"
    );
    expect(plannedGermany).toHaveLength(5);
    expect(plannedGermany.every((route) => route.result === "created")).toBe(true);
    expect(plannedGermany.every((route) => route.boundVersion)).toBe(true);
    // The declared coverage packages plan satellite creation (none exist yet).
    const plannedPackages = dryRun.declaredCoveragePackages.filter(
      (entry) => entry.jurisdictionCode === "DE"
    );
    expect(plannedPackages).toHaveLength(5);
    expect(plannedPackages.every((entry) => entry.result === "created")).toBe(true);
    expect(plannedPackages.every((entry) => entry.bound)).toBe(true);
    expect(
      await testPrisma.brokerRequestRoute.count({
        where: { broker: { slug: { in: GERMANY_ENTRIES.map((entry) => entry.slug) } } },
      })
    ).toBe(0);
    expect(await testPrisma.brokerJurisdictionCoverageReview.count()).toBe(0);

    // Apply: the five declared routes appear with Q1 references and bindings.
    const applied = await backfillBrokerRoutes(testPrisma, { apply: true });
    expect(applied.mode).toBe("applied");
    expect(applied.warnings).toEqual([]);

    const objectionVersion = await testPrisma.legalRuleVersion.findFirstOrThrow({
      where: {
        status: "PUBLISHED",
        legalRule: {
          jurisdiction: { code: "DE" },
          key: "gdpr-objection-and-consent-withdrawal",
        },
      },
    });
    const accessVersion = await testPrisma.legalRuleVersion.findFirstOrThrow({
      where: {
        status: "PUBLISHED",
        legalRule: {
          jurisdiction: { code: "DE" },
          key: "gdpr-access-rectification-erasure",
        },
      },
    });

    for (const entry of GERMANY_ENTRIES) {
      const broker = await testPrisma.broker.findUniqueOrThrow({
        where: { slug: entry.slug },
        include: {
          requestRoutes: { include: { contactMethod: true, jurisdiction: true } },
          jurisdictionCoverage: { include: { review: true } },
        },
      });
      expect(broker.requestRoutes, entry.slug).toHaveLength(1);
      const route = broker.requestRoutes[0]!;
      const declaration = entry.routeSeed!;
      expect(route.status, entry.slug).toBe("REVIEWED");
      expect(route.requestType, entry.slug).toBe(declaration.requestType);
      expect(route.channel, entry.slug).toBe("POSTAL");
      expect(route.templateKey, entry.slug).toBe(declaration.templateKey);
      expect(route.jurisdiction.code, entry.slug).toBe("DE");
      expect(route.contactMethod?.type, entry.slug).toBe("POSTAL");
      expect(route.contactMethod?.value, entry.slug).toBe(entry.postalAddress);
      expect(route.reviewedBy, entry.slug).toBe("Brokermogger source review");
      expect(route.reviewedAt, entry.slug).toEqual(
        new Date(entry.verifiedManualRoute.reviewedAt)
      );
      expect(route.evidenceNote, entry.slug).toBe(
        entry.verifiedManualRoute.verificationNote
      );
      expect(route.matchingRequirements, entry.slug).toMatchObject({
        matchingDetail: declaration.matchingDetail,
        accountRequired: false,
      });
      // Q1: bound to the in-force DE GDPR version for the route's right.
      const expectedVersion =
        declaration.legalRuleKey === "gdpr-objection-and-consent-withdrawal"
          ? objectionVersion
          : accessVersion;
      expect(route.legalRuleVersionId, entry.slug).toBe(expectedVersion.id);

      // Q1: the legacy coverage row keeps its base scalar key set and
      // STATUTORY claim; the one-to-one satellite carries the review package
      // and binding.
      expect(broker.jurisdictionCoverage).toHaveLength(1);
      const { review, ...legacyScalars } = broker.jurisdictionCoverage[0]!;
      expect(legacyScalars.coverageType, entry.slug).toBe("STATUTORY");
      expect(Object.keys(legacyScalars).sort(), entry.slug).toEqual(
        [
          "id",
          "brokerId",
          "jurisdictionId",
          "coverageType",
          "supportedRequestTypes",
          "notes",
          "confidence",
          "isActive",
          "createdAt",
          "updatedAt",
        ].sort()
      );
      expect(review, entry.slug).not.toBeNull();
      expect(review, entry.slug).toMatchObject({
        requiresLegalReview: false,
        reviewedBy: "Brokermogger source review",
        legalRuleVersionId: expectedVersion.id,
        sourceUrl: entry.sourceUrl,
      });
      expect(review?.reviewedAt, entry.slug).toEqual(
        new Date(entry.verifiedManualRoute.reviewedAt)
      );
    }

    // P0 containment: the preserve-list keeps the reviewed voluntary claim.
    expect(applied.r1Preserved.map((entry) => entry.broker)).toContain("kaspr");
    const kasprGermanyRow = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
      where: {
        broker: { slug: "kaspr" },
        jurisdiction: { code: "DE" },
      },
    });
    expect(kasprGermanyRow.coverageType).toBe("VOLUNTARY_OPT_OUT");

    // R1: a synthetic legacy blanket broker demotes its legacy coverageType to
    // UNKNOWN; satellite absence keeps the fail-closed default.
    const jurisdictions = await testPrisma.jurisdiction.findMany({
      where: { code: { in: ["DE", "FR", "GB"] } },
    });
    expect(jurisdictions).toHaveLength(3);
    const legacy = await testPrisma.broker.create({
      data: {
        slug: "synthetic-legacy-blanket",
        legalName: "Synthetic Legacy Blanket",
        category: "DATA_ENRICHMENT",
        isDemoData: false,
        isActive: false,
        verificationStatus: "SOURCE_FOUND",
        jurisdictionCoverage: {
          create: jurisdictions.map((jurisdiction) => ({
            jurisdictionId: jurisdiction.id,
            coverageType: "VOLUNTARY_OPT_OUT",
            supportedRequestTypes: ["OPT_OUT"],
            notes: "Synthetic blanket claim without per-jurisdiction evidence.",
            confidence: "LOW",
          })),
        },
      },
    });
    const demotionRun = await backfillBrokerRoutes(testPrisma, { apply: true });
    expect(demotionRun.r1BlanketDemotions).toContainEqual({
      broker: "synthetic-legacy-blanket",
      rows: 3,
    });
    const demoted = await testPrisma.brokerJurisdictionCoverage.findMany({
      where: { brokerId: legacy.id },
      include: { review: true },
    });
    expect(
      demoted.every((row) => row.coverageType === "UNKNOWN" && row.review === null)
    ).toBe(true);

    // Idempotency: a re-run plans no further writes.
    const rerun = await backfillBrokerRoutes(testPrisma, { apply: true });
    expect(rerun.r1BlanketDemotions).toEqual([]);
    expect(rerun.r2SingletonMetadata).toEqual([]);
    expect(rerun.r3StatutoryDemotions).toEqual([]);
    expect(rerun.declaredRoutes.every((route) => route.result === "existing")).toBe(true);
    expect(
      rerun.declaredCoveragePackages.every((entry) => entry.result === "existing")
    ).toBe(true);
    expect(rerun.warnings).toEqual([]);
    expect(await testPrisma.brokerRequestRoute.count()).toBe(5);
    expect(await testPrisma.brokerJurisdictionCoverageReview.count()).toBe(5);
  });
});

describe("D2 backfill fail-closed binding (B1: missing reviewed in-force version)", () => {
  it("creates UNVERIFIED routes with null bindings, skips satellite packages, and reports actual persisted state", async () => {
    await seedJurisdictions(testPrisma);
    // No legal rules seeded: every declared legalRuleKey fails to bind.
    await seedRealBrokerDrafts(testPrisma);
    await installGermanyBrokers();

    const dryRun = await backfillBrokerRoutes(testPrisma, { apply: false });
    const planned = dryRun.declaredRoutes.filter((r) => r.jurisdictionCode === "DE");
    expect(planned).toHaveLength(5);
    // Fail-closed: never REVIEWED on an unbound STATUTORY claim.
    expect(planned.every((r) => r.status === "UNVERIFIED")).toBe(true);
    expect(planned.every((r) => r.boundVersion === false)).toBe(true);
    expect(planned.every((r) => r.result === "created")).toBe(true);
    // B5b/B6b: each entry reports its ROUTE outcome and its PACKAGE outcome
    // independently — 5 route warnings + 5 coverage-package warnings.
    expect(dryRun.warnings).toHaveLength(10);
    expect(dryRun.warnings.filter((w) => w.includes("route key"))).toHaveLength(5);
    expect(dryRun.warnings.filter((w) => w.includes("coverage key"))).toHaveLength(5);
    const plannedPackages = dryRun.declaredCoveragePackages.filter(
      (p) => p.jurisdictionCode === "DE"
    );
    expect(plannedPackages).toHaveLength(5);
    expect(plannedPackages.every((p) => p.result === "skipped")).toBe(true);

    const applied = await backfillBrokerRoutes(testPrisma, { apply: true });
    const routes = await testPrisma.brokerRequestRoute.findMany({
      include: { broker: { select: { slug: true } } },
      orderBy: { id: "asc" },
    });
    expect(routes).toHaveLength(5);
    for (const route of routes) {
      expect(route.status, route.broker.slug).toBe("UNVERIFIED");
      expect(route.legalRuleVersionId, route.broker.slug).toBeNull();
      expect(route.reviewedAt, route.broker.slug).toBeNull();
      expect(route.reviewedBy, route.broker.slug).toBeNull();
    }
    // Satellite packages skipped: absence stays the fail-closed default.
    expect(await testPrisma.brokerJurisdictionCoverageReview.count()).toBe(0);
    expect(
      applied.declaredCoveragePackages
        .filter((p) => p.jurisdictionCode === "DE")
        .every((p) => p.result === "skipped")
    ).toBe(true);

    // Re-run: zero writes; reports state the ACTUAL persisted status/binding.
    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, { apply: true });
    const rerunGermany = rerun.declaredRoutes.filter((r) => r.jurisdictionCode === "DE");
    expect(rerunGermany.every((r) => r.result === "existing")).toBe(true);
    expect(
      rerunGermany.every((r) => r.status === "UNVERIFIED" && r.boundVersion === false)
    ).toBe(true);
    expect(
      rerun.declaredCoveragePackages
        .filter((p) => p.jurisdictionCode === "DE")
        .every((p) => p.result === "skipped")
    ).toBe(true);
    expect(await snapshotWritableState()).toEqual(before);

    // Report accuracy: an operator transition + manual binding must be reported
    // as the actual persisted state, not the declaration's aspiration.
    const germany = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    const rule = await testPrisma.legalRule.create({
      data: {
        jurisdictionId: germany.id,
        key: `synthetic-accuracy-${randomUUID()}`,
        lawName: "Synthetic accuracy probe law",
        shortName: "Synthetic probe",
      },
    });
    const version = await testPrisma.legalRuleVersion.create({
      data: {
        legalRuleId: rule.id,
        version: 1,
        status: "PUBLISHED",
        supportedRequestTypes: ["SUPPRESSION"],
        legalBasisText: "Synthetic legal basis text.",
        changeNotes: "Synthetic initial version.",
        escalationPath: "Synthetic escalation path.",
        riskNotes: "Synthetic risk notes.",
        sourceUrl: "https://example.org/law",
        sourceTitle: "Synthetic law page",
        lastReviewedAt: new Date("2026-09-30T00:00:00Z"),
        reviewedBy: "Synthetic review",
        effectiveFrom: new Date("2018-05-25T00:00:00Z"),
      },
    });
    const target = routes[0]!;
    assertRouteTransition(target.status as "UNVERIFIED", "REVIEWED", "ADMIN");
    await testPrisma.brokerRequestRoute.update({
      where: { id: target.id },
      data: {
        status: "REVIEWED",
        legalRuleVersionId: version.id,
        reviewedAt: new Date("2026-12-24T00:00:00Z"),
        reviewedBy: "operator@example.org",
      },
    });
    const accuracy = await backfillBrokerRoutes(testPrisma, { apply: false });
    const reported = accuracy.declaredRoutes.find((r) => r.slug === target.broker.slug)!;
    expect(reported.status).toBe("REVIEWED"); // actual persisted, not declaration
    expect(reported.boundVersion).toBe(true); // actual persisted binding
    expect(reported.result).toBe("existing");
    const others = accuracy.declaredRoutes.filter((r) => r.slug !== target.broker.slug);
    expect(
      others.every((r) => r.status === "UNVERIFIED" && r.boundVersion === false)
    ).toBe(true);
    // The manually bound route is never overwritten; its package stays skipped
    // because the DECLARED key still cannot bind (operator state preserved).
    const targetPackage = accuracy.declaredCoveragePackages.find(
      (p) => p.slug === target.broker.slug
    )!;
    expect(targetPackage.result).toBe("skipped");
    expect(await testPrisma.brokerJurisdictionCoverageReview.count()).toBe(0);
  });
});

describe("D2 seed emitters fail-closed binding (B1)", () => {
  const syntheticEntry = (
    slug: string,
    legalRuleKey: string
  ): ReviewedPostalBrokerSeed => ({
    slug,
    legalName: "Synthetic Seed Emitter Broker",
    tradingNames: [],
    websiteUrl: "https://example.org/",
    category: "MARKETING_LIST_PROVIDER",
    countriesServed: ["DE"],
    sourceUrl: "https://example.org/privacy",
    sourceTitle: "Synthetic privacy page",
    postalAddress: "Synthetic Street 1\n12345 Berlin\nGermany",
    supportedRequestTypes: ["SUPPRESSION"],
    coverageCodes: ["DE"],
    accountRequired: false,
    instructions: "Synthetic instructions for the seed emitter test.",
    verifiedManualRoute: {
      reviewedAt: "2026-12-09T00:00:00.000Z",
      reviewedBy: "Synthetic review",
      verificationNote: "Synthetic verification note for the seed emitter test.",
      coverageType: "STATUTORY",
      coverageConfidence: "MEDIUM",
      coverageNotes: "Synthetic coverage notes for the seed emitter test.",
      responseBehaviorNotes: "Synthetic response notes.",
      coverageRequiresLegalReview: false,
      legalRuleKey,
    },
    routeSeed: {
      jurisdictionCode: "DE",
      requestType: "SUPPRESSION",
      channel: "POSTAL",
      status: "REVIEWED",
      templateKey: "de.postal-suppression",
      legalRuleKey,
      matchingDetail: "postalAddress",
    },
  });

  it("creates UNVERIFIED routes with null bindings and no satellites when the declared rule cannot bind", async () => {
    await seedJurisdictions(testPrisma);
    // No legal rules seeded: the declared key cannot bind.
    const result = await seedRealBrokerDrafts(testPrisma, [
      syntheticEntry("synthetic-seed-nobind", "nonexistent-rule"),
    ]);
    expect(result.created).toBe(1);
    const broker = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: "synthetic-seed-nobind" },
      include: {
        requestRoutes: true,
        jurisdictionCoverage: { include: { review: true } },
      },
    });
    expect(broker.requestRoutes).toHaveLength(1);
    expect(broker.requestRoutes[0]).toMatchObject({
      status: "UNVERIFIED",
      legalRuleVersionId: null,
      reviewedAt: null,
      reviewedBy: null,
    });
    // Satellite absent — a STATUTORY flag is never cleared on a null binding.
    expect(broker.jurisdictionCoverage[0]!.review).toBeNull();
  });

  it("creates REVIEWED routes with resolved in-transaction bindings and cleared satellites when the declared rule binds", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    await seedRealBrokerDrafts(testPrisma, [
      syntheticEntry("synthetic-seed-bind", "gdpr-objection-and-consent-withdrawal"),
    ]);
    const version = await testPrisma.legalRuleVersion.findFirstOrThrow({
      where: {
        status: "PUBLISHED",
        legalRule: {
          jurisdiction: { code: "DE" },
          key: "gdpr-objection-and-consent-withdrawal",
        },
      },
    });
    const broker = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: "synthetic-seed-bind" },
      include: {
        requestRoutes: true,
        jurisdictionCoverage: { include: { review: true } },
      },
    });
    expect(broker.requestRoutes).toHaveLength(1);
    expect(broker.requestRoutes[0]).toMatchObject({
      status: "REVIEWED",
      legalRuleVersionId: version.id,
      reviewedBy: "Synthetic review",
    });
    expect(broker.jurisdictionCoverage[0]!.review).toMatchObject({
      requiresLegalReview: false,
      legalRuleVersionId: version.id,
      reviewedBy: "Synthetic review",
    });
  });
});

describe("D2 backfill R3+R2 composability and idempotency (B2)", () => {
  async function singletonBroker(
    slug: string,
    coverageType: "STATUTORY" | "VOLUNTARY_OPT_OUT",
    options: { verifiedContact?: boolean; officialSource?: boolean }
  ) {
    const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    return testPrisma.broker.create({
      data: {
        slug,
        legalName: "Synthetic Singleton Broker",
        category: "DATA_ENRICHMENT",
        isDemoData: false,
        isActive: false,
        verificationStatus: "SOURCE_FOUND",
        jurisdictionCoverage: {
          create: [
            {
              jurisdictionId: jurisdiction.id,
              coverageType,
              supportedRequestTypes: ["OPT_OUT"],
              notes: "Synthetic singleton claim.",
              confidence: "LOW",
            },
          ],
        },
        ...(options.verifiedContact
          ? {
              contactMethods: {
                create: [
                  {
                    type: "EMAIL",
                    value: "privacy@example.org",
                    label: "Synthetic verified contact",
                    isActive: true,
                    isVerified: true,
                    verifiedAt: new Date("2026-12-01T00:00:00Z"),
                    verifiedBy: "Synthetic contact review",
                    sourceUrl: "https://example.org/privacy",
                    priority: 10,
                  },
                ],
              },
            }
          : {}),
        ...(options.officialSource
          ? {
              seedSources: {
                create: [
                  {
                    sourceUrl: "https://example.org/privacy",
                    sourceTitle: "Synthetic official page",
                    sourceType: "OFFICIAL_PRIVACY_PAGE",
                    isDemo: false,
                    retrievedAt: new Date("2026-11-01T00:00:00Z"),
                    notes: "Synthetic source note.",
                  },
                ],
              },
            }
          : {}),
      },
    });
  }

  it("R3 demotion with exactly one verified contact: dry-run, apply, re-run writes nothing", async () => {
    await seedJurisdictions(testPrisma);
    await singletonBroker("synthetic-r3-contact", "STATUTORY", { verifiedContact: true });
    const dryRun = await backfillBrokerRoutes(testPrisma, { apply: false });
    expect(dryRun.r3StatutoryDemotions).toContainEqual({
      broker: "synthetic-r3-contact",
      jurisdictionCode: "DE",
    });
    expect(dryRun.r2SingletonMetadata).toEqual([]);
    const applied = await backfillBrokerRoutes(testPrisma, { apply: true });
    expect(applied.r3StatutoryDemotions).toContainEqual({
      broker: "synthetic-r3-contact",
      jurisdictionCode: "DE",
    });
    const row = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
      where: { broker: { slug: "synthetic-r3-contact" } },
      include: { review: true },
    });
    expect(row.coverageType).toBe("UNKNOWN");
    expect(row.review).toBeNull();
    // Re-run: the demoted UNKNOWN row is excluded from R2 on every run.
    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, { apply: true });
    expect(rerun.r3StatutoryDemotions).toEqual([]);
    expect(rerun.r2SingletonMetadata).toEqual([]);
    expect(await snapshotWritableState()).toEqual(before);
  });

  it("R3 demotion with exactly one official source: dry-run, apply, re-run writes nothing", async () => {
    await seedJurisdictions(testPrisma);
    await singletonBroker("synthetic-r3-source", "STATUTORY", { officialSource: true });
    const dryRun = await backfillBrokerRoutes(testPrisma, { apply: false });
    expect(dryRun.r3StatutoryDemotions).toContainEqual({
      broker: "synthetic-r3-source",
      jurisdictionCode: "DE",
    });
    const applied = await backfillBrokerRoutes(testPrisma, { apply: true });
    expect(applied.r2SingletonMetadata).toEqual([]);
    const row = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
      where: { broker: { slug: "synthetic-r3-source" } },
      include: { review: true },
    });
    expect(row.coverageType).toBe("UNKNOWN");
    expect(row.review).toBeNull();
    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, { apply: true });
    expect(rerun.r2SingletonMetadata).toEqual([]);
    expect(rerun.r3StatutoryDemotions).toEqual([]);
    expect(await snapshotWritableState()).toEqual(before);
  });

  it("R2 still applies to eligible non-blanket rows and stays idempotent", async () => {
    await seedJurisdictions(testPrisma);
    await singletonBroker("synthetic-r2-eligible", "VOLUNTARY_OPT_OUT", {
      verifiedContact: true,
    });
    const applied = await backfillBrokerRoutes(testPrisma, { apply: true });
    expect(applied.r2SingletonMetadata).toContainEqual({
      broker: "synthetic-r2-eligible",
      jurisdictionCode: "DE",
      result: "created",
    });
    const review = await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
      where: { coverage: { broker: { slug: "synthetic-r2-eligible" } } },
    });
    expect(review).toMatchObject({
      requiresLegalReview: true,
      reviewedBy: null,
      sourceUrl: "https://example.org/privacy",
    });
    expect(review.reviewedAt).toBeNull();
    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, { apply: true });
    expect(rerun.r2SingletonMetadata).toEqual([]);
    expect(await snapshotWritableState()).toEqual(before);
    await testPrisma.brokerJurisdictionCoverage.update({
      where: { id: review.coverageId },
      data: { coverageType: "STATUTORY" },
    });
    const demoted = await backfillBrokerRoutes(testPrisma, { apply: true, entries: [] });
    expect(demoted.r3StatutoryDemotions).toContainEqual({
      broker: "synthetic-r2-eligible",
      jurisdictionCode: "DE",
    });
  });
});

describe("D2 backfill partial-metadata completion preserves existing evidence (B3)", () => {
  it("completes declared packages without overwriting retrieval timestamps or operator reviewers", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    await installGermanyBrokers();
    const coverageOf = async (slug: string) =>
      testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
        where: { broker: { slug } },
      });
    // acxiom: retrieval timestamp + null reviewer (source retrieval, not human review).
    await testPrisma.brokerJurisdictionCoverageReview.create({
      data: {
        coverageId: (await coverageOf("acxiom-deutschland")).id,
        requiresLegalReview: true,
        reviewedAt: new Date("2026-11-01T00:00:00Z"),
        reviewedBy: null,
      },
    });
    // az-direct: operator reviewer present, reviewedAt null.
    await testPrisma.brokerJurisdictionCoverageReview.create({
      data: {
        coverageId: (await coverageOf("az-direct")).id,
        requiresLegalReview: true,
        reviewedAt: null,
        reviewedBy: "Operator Review",
      },
    });

    const applied = await backfillBrokerRoutes(testPrisma, { apply: true });
    const reviewOf = async (slug: string) =>
      testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
        where: { coverage: { broker: { slug } } },
      });
    // Retrieval timestamp preserved; reviewer completed; flag cleared; binding set.
    const acxiom = await reviewOf("acxiom-deutschland");
    expect(acxiom.reviewedAt).toEqual(new Date("2026-11-01T00:00:00Z"));
    expect(acxiom.reviewedBy).toBe("Brokermogger source review");
    expect(acxiom.requiresLegalReview).toBe(false);
    expect(acxiom.legalRuleVersionId).not.toBeNull();
    // Operator reviewer preserved; reviewedAt completed from the declaration.
    const azDirect = await reviewOf("az-direct");
    expect(azDirect.reviewedBy).toBe("Operator Review");
    expect(azDirect.reviewedAt).toEqual(new Date("2026-12-09T00:00:00Z"));
    expect(azDirect.requiresLegalReview).toBe(false);
    expect(
      applied.declaredCoveragePackages.filter((p) => p.result === "updated")
    ).toHaveLength(2);

    // Re-run: complete evidence is now recorded → zero writes, byte-identical.
    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, { apply: true });
    expect(rerun.declaredCoveragePackages.every((p) => p.result === "existing")).toBe(
      true
    );
    expect(await snapshotWritableState()).toEqual(before);
  });

  it("R2 missing-values-only patch preserves an existing reviewedBy", async () => {
    await seedJurisdictions(testPrisma);
    const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    const broker = await testPrisma.broker.create({
      data: {
        slug: "synthetic-r2-partial",
        legalName: "Synthetic Partial Metadata Broker",
        category: "DATA_ENRICHMENT",
        isDemoData: false,
        isActive: false,
        verificationStatus: "SOURCE_FOUND",
        jurisdictionCoverage: {
          create: [
            {
              jurisdictionId: jurisdiction.id,
              coverageType: "VOLUNTARY_OPT_OUT",
              supportedRequestTypes: ["OPT_OUT"],
              notes: "Synthetic singleton claim.",
              confidence: "LOW",
            },
          ],
        },
        contactMethods: {
          create: [
            {
              type: "EMAIL",
              value: "privacy@example.org",
              label: "Synthetic verified contact",
              isActive: true,
              isVerified: true,
              verifiedAt: new Date("2026-12-01T00:00:00Z"),
              verifiedBy: "Synthetic contact review",
              sourceUrl: "https://example.org/privacy",
              priority: 10,
            },
          ],
        },
      },
    });
    const coverage = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
      where: { brokerId: broker.id },
    });
    await testPrisma.brokerJurisdictionCoverageReview.create({
      data: {
        coverageId: coverage.id,
        requiresLegalReview: true,
        reviewedAt: null,
        reviewedBy: "Operator Review", // pre-existing operator evidence
      },
    });
    const applied = await backfillBrokerRoutes(testPrisma, { apply: true });
    expect(applied.r2SingletonMetadata).toContainEqual({
      broker: "synthetic-r2-partial",
      jurisdictionCode: "DE",
      result: "updated",
    });
    const review = await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
      where: { coverageId: coverage.id },
    });
    expect(review.reviewedBy).toBe("Operator Review"); // preserved, not overwritten
    expect(review.reviewedAt).toBeNull(); // Never complete a human review using contact verification.
    const before = await snapshotWritableState();
    await backfillBrokerRoutes(testPrisma, { apply: true });
    expect(await snapshotWritableState()).toEqual(before);
  });
});

describe("D2 backfill resulting-binding validation (B5)", () => {
  async function accessVersion() {
    return testPrisma.legalRuleVersion.findFirstOrThrow({
      where: {
        status: "PUBLISHED",
        legalRule: {
          jurisdiction: { code: "DE" },
          key: "gdpr-access-rectification-erasure",
        },
      },
    });
  }

  it("preserves an invalid existing binding, keeps the flag true, and fails closed", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const entry = await installGermanyEntry("deutsche-post-direkt");
    const version = await accessVersion();
    // deutsche-post-direkt is SUPPRESSION-only; the access/rectification/
    // erasure version does not support SUPPRESSION — an invalid binding.
    const coverage = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
      where: { broker: { slug: entry.slug } },
    });
    await testPrisma.brokerJurisdictionCoverageReview.create({
      data: {
        coverageId: coverage.id,
        requiresLegalReview: true,
        legalRuleVersionId: version.id,
      },
    });

    const dryRun = await backfillBrokerRoutes(testPrisma, {
      apply: false,
      entries: [entry],
    });
    expect(
      dryRun.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("skipped");
    expect(dryRun.warnings.some((w) => w.includes(entry.slug))).toBe(true);

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(
      applied.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("skipped");
    const review = await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
      where: { coverageId: coverage.id },
    });
    // B5: binding preserved, flag NOT cleared, no evidence fabricated.
    expect(review.legalRuleVersionId).toBe(version.id);
    expect(review.requiresLegalReview).toBe(true);
    expect(review.reviewedBy).toBeNull();
    expect(review.reviewedAt).toBeNull();
    // Strict reads fail closed on the invalid binding.
    expect(await strictCoverageConfirmed(entry.slug, "SUPPRESSION")).toBe(false);

    // Re-run: zero writes, byte-identical state, accurate reporting.
    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(
      rerun.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("skipped");
    expect(await snapshotWritableState()).toEqual(before);
  });

  it("completes a valid existing binding without overwriting operator evidence", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const entry = await installGermanyEntry("jannausch-dialogmarketing");
    const version = await accessVersion();
    // jannausch is ACCESS-only; the access version supports ACCESS — valid.
    const coverage = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
      where: { broker: { slug: entry.slug } },
    });
    await testPrisma.brokerJurisdictionCoverageReview.create({
      data: {
        coverageId: coverage.id,
        requiresLegalReview: true,
        legalRuleVersionId: version.id,
        reviewedBy: "Operator Review",
        reviewedAt: null,
      },
    });

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(
      applied.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("updated");
    const review = await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
      where: { coverageId: coverage.id },
    });
    // Eligible completion on a valid binding; operator evidence preserved.
    expect(review.requiresLegalReview).toBe(false);
    expect(review.legalRuleVersionId).toBe(version.id);
    expect(review.reviewedBy).toBe("Operator Review");
    expect(review.reviewedAt).toEqual(new Date(entry.verifiedManualRoute.reviewedAt));
    // Strict reads now confirm the coverage.
    expect(await strictCoverageConfirmed(entry.slug, "ACCESS")).toBe(true);

    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(
      rerun.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("existing");
    expect(await snapshotWritableState()).toEqual(before);
  });

  it("denies clearance when the declared version supports the route type but not every coverage type", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const entry: ReviewedPostalBrokerSeed = {
      slug: "synthetic-b5-multitype",
      legalName: "Synthetic Multi-Type Broker",
      tradingNames: [],
      websiteUrl: "https://example.org/",
      category: "MARKETING_LIST_PROVIDER",
      countriesServed: ["DE"],
      sourceUrl: "https://example.org/privacy",
      sourceTitle: "Synthetic privacy page",
      postalAddress: "Synthetic Street 1\n12345 Berlin\nGermany",
      // The coverage row claims SUPPRESSION *and* ACCESS.
      supportedRequestTypes: ["SUPPRESSION", "ACCESS"],
      coverageCodes: ["DE"],
      accountRequired: false,
      instructions: "Synthetic instructions for the multi-type test.",
      verifiedManualRoute: {
        reviewedAt: "2026-12-09T00:00:00.000Z",
        reviewedBy: "Synthetic review",
        verificationNote: "Synthetic verification note.",
        coverageType: "STATUTORY",
        coverageConfidence: "MEDIUM",
        coverageNotes: "Synthetic coverage notes.",
        responseBehaviorNotes: "Synthetic response notes.",
        coverageRequiresLegalReview: false,
        legalRuleKey: "gdpr-objection-and-consent-withdrawal",
      },
      routeSeed: {
        jurisdictionCode: "DE",
        // The route type alone is supported by the declared version...
        requestType: "SUPPRESSION",
        channel: "POSTAL",
        status: "REVIEWED",
        templateKey: "de.postal-suppression",
        legalRuleKey: "gdpr-objection-and-consent-withdrawal",
        matchingDetail: "postalAddress",
      },
    };
    const germany = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    await testPrisma.broker.create({
      data: resolveSourcedBrokerCoverage(
        sourcedBrokerSeedData(entry),
        new Map([["DE", germany.id]])
      ),
    });

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    // Route-only binding may use the route request type: REVIEWED + bound.
    const route = await testPrisma.brokerRequestRoute.findFirstOrThrow({
      where: { broker: { slug: entry.slug } },
    });
    expect(route.status).toBe("REVIEWED");
    expect(route.legalRuleVersionId).not.toBeNull();
    // ...but coverage clearance requires EVERY coverage type: the declared
    // version does not support ACCESS, so no clearance happens.
    expect(
      applied.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("skipped");
    expect(applied.warnings.some((w) => w.includes(entry.slug))).toBe(true);
    expect(await testPrisma.brokerJurisdictionCoverageReview.count()).toBe(0);
    expect(await strictCoverageConfirmed(entry.slug, "SUPPRESSION")).toBe(false);
    expect(await strictCoverageConfirmed(entry.slug, "ACCESS")).toBe(false);

    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(
      rerun.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("skipped");
    expect(await snapshotWritableState()).toEqual(before);
  });

  it("reports a pre-existing invalid cleared row as existing without rewriting it", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const entry = await installGermanyEntry("deutsche-post-direkt");
    const version = await accessVersion();
    const coverage = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
      where: { broker: { slug: entry.slug } },
    });
    // Operator-cleared flag on an invalid binding (does not support SUPPRESSION).
    await testPrisma.brokerJurisdictionCoverageReview.create({
      data: {
        coverageId: coverage.id,
        requiresLegalReview: false,
        legalRuleVersionId: version.id,
        reviewedAt: new Date("2026-12-01T00:00:00Z"),
        reviewedBy: "Operator Review",
      },
    });

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    // Accurate reporting: already cleared -> existing, never silently rewritten.
    expect(
      applied.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("existing");
    expect(applied.warnings.some((w) => w.includes(entry.slug))).toBe(true);
    const review = await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
      where: { coverageId: coverage.id },
    });
    expect(review).toMatchObject({
      requiresLegalReview: false,
      legalRuleVersionId: version.id,
      reviewedBy: "Operator Review",
    });
    expect(review.reviewedAt).toEqual(new Date("2026-12-01T00:00:00Z"));
    // Strict reads stay fail-closed on the invalid binding despite the flag.
    expect(await strictCoverageConfirmed(entry.slug, "SUPPRESSION")).toBe(false);

    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(
      rerun.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("existing");
    expect(await snapshotWritableState()).toEqual(before);
  });
});

describe("D2 absent legalRuleKey fails closed (B6)", () => {
  function noKeyEntry(
    slug: string,
    coverageType: "STATUTORY" | "VOLUNTARY_OPT_OUT"
  ): ReviewedPostalBrokerSeed {
    return {
      slug,
      legalName: "Synthetic No-Key Broker",
      tradingNames: [],
      websiteUrl: "https://example.org/",
      category: "MARKETING_LIST_PROVIDER",
      countriesServed: ["DE"],
      sourceUrl: "https://example.org/privacy",
      sourceTitle: "Synthetic privacy page",
      postalAddress: "Synthetic Street 1\n12345 Berlin\nGermany",
      supportedRequestTypes: ["SUPPRESSION"],
      coverageCodes: ["DE"],
      accountRequired: false,
      instructions: "Synthetic instructions for the no-key test.",
      verifiedManualRoute: {
        reviewedAt: "2026-12-09T00:00:00.000Z",
        reviewedBy: "Synthetic review",
        verificationNote: "Synthetic verification note.",
        coverageType,
        coverageConfidence: "MEDIUM",
        coverageNotes: "Synthetic coverage notes.",
        responseBehaviorNotes: "Synthetic response notes.",
        coverageRequiresLegalReview: false,
        // B6 bypass vector: no legalRuleKey on the verified manual route.
      },
      routeSeed: {
        jurisdictionCode: "DE",
        requestType: "SUPPRESSION",
        channel: "POSTAL",
        status: "REVIEWED",
        templateKey: "de.postal-suppression",
        // B6 bypass vector: null legalRuleKey on the route declaration.
        legalRuleKey: null,
        matchingDetail: "postalAddress",
      },
    };
  }

  it("backfill keeps a STATUTORY no-key declaration UNVERIFIED with no cleared satellite", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const entry = noKeyEntry("synthetic-b6-backfill", "STATUTORY");
    const germany = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    await testPrisma.broker.create({
      data: resolveSourcedBrokerCoverage(
        sourcedBrokerSeedData(entry),
        new Map([["DE", germany.id]])
      ),
    });

    const dryRun = await backfillBrokerRoutes(testPrisma, {
      apply: false,
      entries: [entry],
    });
    expect(dryRun.declaredRoutes.find((r) => r.slug === entry.slug)).toMatchObject({
      status: "UNVERIFIED",
      boundVersion: false,
      result: "created",
    });
    expect(
      dryRun.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("skipped");
    // B5b/B6b: the route outcome and the package outcome are reported
    // independently — one route warning + one coverage-package warning.
    expect(dryRun.warnings).toHaveLength(2);
    expect(dryRun.warnings.some((w) => w.includes("no route legalRuleKey"))).toBe(true);
    expect(dryRun.warnings.some((w) => w.includes("no coverage legalRuleKey"))).toBe(
      true
    );

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    const route = await testPrisma.brokerRequestRoute.findFirstOrThrow({
      where: { broker: { slug: entry.slug } },
    });
    // Fail-closed: UNVERIFIED with null binding and null review evidence.
    expect(route).toMatchObject({
      status: "UNVERIFIED",
      legalRuleVersionId: null,
      reviewedAt: null,
      reviewedBy: null,
    });
    // The STATUTORY satellite is never cleared on an absent key.
    expect(await testPrisma.brokerJurisdictionCoverageReview.count()).toBe(0);
    expect(
      applied.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("skipped");

    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(rerun.declaredRoutes.find((r) => r.slug === entry.slug)).toMatchObject({
      result: "existing",
      status: "UNVERIFIED",
      boundVersion: false,
    });
    expect(await snapshotWritableState()).toEqual(before);
  });

  it("seed emitters keep a STATUTORY no-key declaration UNVERIFIED with no satellite", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const result = await seedRealBrokerDrafts(testPrisma, [
      noKeyEntry("synthetic-b6-seed", "STATUTORY"),
    ]);
    expect(result.created).toBe(1);
    const broker = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: "synthetic-b6-seed" },
      include: {
        requestRoutes: true,
        jurisdictionCoverage: { include: { review: true } },
      },
    });
    expect(broker.requestRoutes).toHaveLength(1);
    expect(broker.requestRoutes[0]).toMatchObject({
      status: "UNVERIFIED",
      legalRuleVersionId: null,
      reviewedAt: null,
      reviewedBy: null,
    });
    // Satellite absent — a STATUTORY flag is never cleared without a key.
    expect(broker.jurisdictionCoverage[0]!.review).toBeNull();
  });

  it("allows a voluntary no-key declaration to stay REVIEWED with an unbound cleared satellite", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const entry = noKeyEntry("synthetic-b6-voluntary", "VOLUNTARY_OPT_OUT");
    const germany = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    await testPrisma.broker.create({
      data: resolveSourcedBrokerCoverage(
        sourcedBrokerSeedData(entry),
        new Map([["DE", germany.id]])
      ),
    });

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(applied.warnings).toEqual([]);
    // No statutory binding is required: REVIEWED with a null binding is valid.
    const route = await testPrisma.brokerRequestRoute.findFirstOrThrow({
      where: { broker: { slug: entry.slug } },
    });
    expect(route).toMatchObject({
      status: "REVIEWED",
      legalRuleVersionId: null,
      reviewedBy: "Synthetic review",
    });
    const review = await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
      where: { coverage: { broker: { slug: entry.slug } } },
    });
    expect(review).toMatchObject({
      requiresLegalReview: false,
      legalRuleVersionId: null,
      reviewedBy: "Synthetic review",
    });
    expect(
      applied.declaredCoveragePackages.find((p) => p.slug === entry.slug)
    ).toMatchObject({ result: "created", bound: false });

    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(rerun.warnings).toEqual([]);
    expect(await snapshotWritableState()).toEqual(before);

    // The seed emitter keeps the same voluntary no-key behavior.
    const seeded = await seedRealBrokerDrafts(testPrisma, [
      noKeyEntry("synthetic-b6-voluntary-seed", "VOLUNTARY_OPT_OUT"),
    ]);
    expect(seeded.created).toBe(1);
    const broker = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: "synthetic-b6-voluntary-seed" },
      include: {
        requestRoutes: true,
        jurisdictionCoverage: { include: { review: true } },
      },
    });
    expect(broker.requestRoutes[0]).toMatchObject({
      status: "REVIEWED",
      legalRuleVersionId: null,
      reviewedBy: "Synthetic review",
    });
    expect(broker.jurisdictionCoverage[0]!.review).toMatchObject({
      requiresLegalReview: false,
      legalRuleVersionId: null,
    });
  });
});

describe("D2 resulting-state overlay and independent coverage keys (B5a/B6a/B5b)", () => {
  /** Synthetic declared entry with independently controllable route/coverage keys. */
  function keyedEntry(
    slug: string,
    options: {
      coverageType: "STATUTORY" | "VOLUNTARY_OPT_OUT";
      routeKey: string | null;
      coverageKey?: string;
      supportedRequestTypes: RequestType[];
      routeType: RequestType;
      coverageCodes?: string[];
    }
  ): ReviewedPostalBrokerSeed {
    return {
      slug,
      legalName: "Synthetic Keyed Broker",
      tradingNames: [],
      websiteUrl: "https://example.org/",
      category: "MARKETING_LIST_PROVIDER",
      countriesServed: ["DE"],
      sourceUrl: "https://example.org/privacy",
      sourceTitle: "Synthetic privacy page",
      postalAddress: "Synthetic Street 1\n12345 Berlin\nGermany",
      supportedRequestTypes: options.supportedRequestTypes,
      coverageCodes: options.coverageCodes ?? ["DE"],
      accountRequired: false,
      instructions: "Synthetic instructions for the keyed-entry test.",
      verifiedManualRoute: {
        reviewedAt: "2026-12-09T00:00:00.000Z",
        reviewedBy: "Synthetic review",
        verificationNote: "Synthetic verification note.",
        coverageType: options.coverageType,
        coverageConfidence: "MEDIUM",
        coverageNotes: "Synthetic coverage notes.",
        responseBehaviorNotes: "Synthetic response notes.",
        coverageRequiresLegalReview: false,
        ...(options.coverageKey !== undefined
          ? { legalRuleKey: options.coverageKey }
          : {}),
      },
      routeSeed: {
        jurisdictionCode: "DE",
        requestType: options.routeType,
        channel: "POSTAL",
        status: "REVIEWED",
        templateKey: "de.postal-suppression",
        legalRuleKey: options.routeKey,
        matchingDetail: "postalAddress",
      },
    };
  }

  async function installEntry(entry: ReviewedPostalBrokerSeed, codes: string[] = ["DE"]) {
    const jurisdictions = await testPrisma.jurisdiction.findMany({
      where: { code: { in: codes } },
    });
    const map = new Map(jurisdictions.map((j) => [j.code, j.id]));
    await testPrisma.broker.create({
      data: resolveSourcedBrokerCoverage(sourcedBrokerSeedData(entry), map),
    });
  }

  async function publishedVersion(key: string) {
    return testPrisma.legalRuleVersion.findFirstOrThrow({
      where: {
        status: "PUBLISHED",
        legalRule: { jurisdiction: { code: "DE" }, key },
      },
    });
  }

  it("B5a: an R1-blanket-demoted declared row receives no clearance; dry-run and apply agree; re-run writes nothing", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    // Declared VOLUNTARY no-key entry whose two coverage rows (DE + FR) are
    // identical, so R1 blanket-demotes both to UNKNOWN in the same run.
    const entry = keyedEntry("synthetic-b5a-blanket", {
      coverageType: "VOLUNTARY_OPT_OUT",
      routeKey: null,
      supportedRequestTypes: ["OPT_OUT"],
      routeType: "OPT_OUT",
      coverageCodes: ["DE", "FR"],
    });
    await installEntry(entry, ["DE", "FR"]);

    const beforeAny = await snapshotWritableState();
    const dryRun = await backfillBrokerRoutes(testPrisma, {
      apply: false,
      entries: [entry],
    });
    // Dry-run plans the demotion and writes nothing.
    expect(dryRun.r1BlanketDemotions).toContainEqual({
      broker: entry.slug,
      rows: 2,
    });
    expect(await snapshotWritableState()).toEqual(beforeAny);
    // B5a: the package reads the RESULTING (demoted) state, not the stale
    // VOLUNTARY snapshot — no clearance on the demoted row.
    const dryPackage = dryRun.declaredCoveragePackages.find((p) => p.slug === entry.slug);
    expect(dryPackage?.result).toBe("skipped");
    expect(dryRun.warnings.some((w) => w.includes("UNKNOWN"))).toBe(true);

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    // Dry-run/apply agreement on every reported decision.
    expect(applied.r1BlanketDemotions).toEqual(dryRun.r1BlanketDemotions);
    expect(applied.declaredRoutes).toEqual(dryRun.declaredRoutes);
    expect(applied.declaredCoveragePackages).toEqual(dryRun.declaredCoveragePackages);
    expect(applied.warnings).toEqual(dryRun.warnings);
    // Both rows demoted; no satellite cleared on the demoted row.
    const rows = await testPrisma.brokerJurisdictionCoverage.findMany({
      where: { broker: { slug: entry.slug } },
      include: { review: true },
    });
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.coverageType === "UNKNOWN")).toBe(true);
    expect(rows.every((r) => r.review === null)).toBe(true);
    expect(await testPrisma.brokerJurisdictionCoverageReview.count()).toBe(0);

    // Re-run: zero writes, byte-identical state, accurate reports.
    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(rerun.r1BlanketDemotions).toEqual([]);
    expect(
      rerun.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("skipped");
    expect(await snapshotWritableState()).toEqual(before);
  });

  it("B6a direction 1: valid route key + absent coverage key stays uncleared through backfill and seeds", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const entry = keyedEntry("synthetic-b6a-routekey-only", {
      coverageType: "STATUTORY",
      routeKey: "gdpr-objection-and-consent-withdrawal",
      // no coverageKey — one-sided missing key
      supportedRequestTypes: ["SUPPRESSION"],
      routeType: "SUPPRESSION",
    });
    await installEntry(entry);
    const objection = await publishedVersion("gdpr-objection-and-consent-withdrawal");

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    // Route key binds the route type: REVIEWED + bound.
    const route = await testPrisma.brokerRequestRoute.findFirstOrThrow({
      where: { broker: { slug: entry.slug } },
    });
    expect(route).toMatchObject({
      status: "REVIEWED",
      legalRuleVersionId: objection.id,
      reviewedBy: "Synthetic review",
    });
    // B6a: the absent COVERAGE key blocks clearance independently.
    expect(
      applied.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("skipped");
    expect(applied.warnings.some((w) => w.includes("no coverage legalRuleKey"))).toBe(
      true
    );
    expect(await testPrisma.brokerJurisdictionCoverageReview.count()).toBe(0);

    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(await snapshotWritableState()).toEqual(before);
    expect(
      rerun.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("skipped");

    // Seed path agrees: REVIEWED + bound route, absent satellite.
    const seeded = await seedRealBrokerDrafts(testPrisma, [
      keyedEntry("synthetic-b6a-routekey-only-seed", {
        coverageType: "STATUTORY",
        routeKey: "gdpr-objection-and-consent-withdrawal",
        supportedRequestTypes: ["SUPPRESSION"],
        routeType: "SUPPRESSION",
      }),
    ]);
    expect(seeded.created).toBe(1);
    const broker = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: "synthetic-b6a-routekey-only-seed" },
      include: {
        requestRoutes: true,
        jurisdictionCoverage: { include: { review: true } },
      },
    });
    expect(broker.requestRoutes[0]).toMatchObject({
      status: "REVIEWED",
      legalRuleVersionId: objection.id,
    });
    expect(broker.jurisdictionCoverage[0]!.review).toBeNull();
  });

  it("B6a direction 2: absent route key + valid coverage key clears only the coverage through backfill and seeds", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const entry = keyedEntry("synthetic-b6a-coveragekey-only", {
      coverageType: "STATUTORY",
      routeKey: null, // one-sided missing route key
      coverageKey: "gdpr-objection-and-consent-withdrawal",
      supportedRequestTypes: ["SUPPRESSION"],
      routeType: "SUPPRESSION",
    });
    await installEntry(entry);
    const objection = await publishedVersion("gdpr-objection-and-consent-withdrawal");

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    // Route key absent on a STATUTORY claim: UNVERIFIED, null binding/evidence.
    const route = await testPrisma.brokerRequestRoute.findFirstOrThrow({
      where: { broker: { slug: entry.slug } },
    });
    expect(route).toMatchObject({
      status: "UNVERIFIED",
      legalRuleVersionId: null,
      reviewedAt: null,
      reviewedBy: null,
    });
    expect(applied.warnings.some((w) => w.includes("no route legalRuleKey"))).toBe(true);
    // B6a: the valid COVERAGE key clears the satellite independently.
    expect(
      applied.declaredCoveragePackages.find((p) => p.slug === entry.slug)
    ).toMatchObject({ result: "created", bound: true });
    const review = await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
      where: { coverage: { broker: { slug: entry.slug } } },
    });
    expect(review).toMatchObject({
      requiresLegalReview: false,
      legalRuleVersionId: objection.id,
      reviewedBy: "Synthetic review",
    });
    expect(await strictCoverageConfirmed(entry.slug, "SUPPRESSION")).toBe(true);

    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(await snapshotWritableState()).toEqual(before);
    expect(
      rerun.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("existing");

    // Seed path agrees: UNVERIFIED route, cleared+bound satellite.
    const seeded = await seedRealBrokerDrafts(testPrisma, [
      keyedEntry("synthetic-b6a-coveragekey-only-seed", {
        coverageType: "STATUTORY",
        routeKey: null,
        coverageKey: "gdpr-objection-and-consent-withdrawal",
        supportedRequestTypes: ["SUPPRESSION"],
        routeType: "SUPPRESSION",
      }),
    ]);
    expect(seeded.created).toBe(1);
    const broker = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: "synthetic-b6a-coveragekey-only-seed" },
      include: {
        requestRoutes: true,
        jurisdictionCoverage: { include: { review: true } },
      },
    });
    expect(broker.requestRoutes[0]).toMatchObject({
      status: "UNVERIFIED",
      legalRuleVersionId: null,
      reviewedAt: null,
      reviewedBy: null,
    });
    expect(broker.jurisdictionCoverage[0]!.review).toMatchObject({
      requiresLegalReview: false,
      legalRuleVersionId: objection.id,
    });
  });

  it("B6a mismatched keys: route and coverage keys resolve against their own scopes", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const objection = await publishedVersion("gdpr-objection-and-consent-withdrawal");
    const access = await publishedVersion("gdpr-access-rectification-erasure");
    // Positive scope: route key binds the route type, coverage key binds the
    // (different) coverage types — each validated against its own scope.
    const positive = keyedEntry("synthetic-b6a-mismatch-positive", {
      coverageType: "STATUTORY",
      routeKey: "gdpr-objection-and-consent-withdrawal",
      coverageKey: "gdpr-access-rectification-erasure",
      supportedRequestTypes: ["ACCESS"],
      routeType: "SUPPRESSION",
    });
    // Negative scope: the coverage key does not support the coverage types.
    const negative = keyedEntry("synthetic-b6a-mismatch-negative", {
      coverageType: "STATUTORY",
      routeKey: "gdpr-objection-and-consent-withdrawal",
      coverageKey: "gdpr-access-rectification-erasure",
      supportedRequestTypes: ["SUPPRESSION"],
      routeType: "SUPPRESSION",
    });
    await installEntry(positive);
    await installEntry(negative);

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [positive, negative],
    });
    // Positive: route bound to the OBJECTION version, satellite bound to the
    // ACCESS version — independent keys, independent scopes.
    const positiveRoute = await testPrisma.brokerRequestRoute.findFirstOrThrow({
      where: { broker: { slug: positive.slug } },
    });
    expect(positiveRoute).toMatchObject({
      status: "REVIEWED",
      legalRuleVersionId: objection.id,
    });
    const positiveReview =
      await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
        where: { coverage: { broker: { slug: positive.slug } } },
      });
    expect(positiveReview).toMatchObject({
      requiresLegalReview: false,
      legalRuleVersionId: access.id,
    });
    expect(
      applied.declaredCoveragePackages.find((p) => p.slug === positive.slug)
    ).toMatchObject({ result: "created", bound: true });
    // Negative: route still binds, but the coverage key cannot support the
    // coverage types — no clearance.
    const negativeRoute = await testPrisma.brokerRequestRoute.findFirstOrThrow({
      where: { broker: { slug: negative.slug } },
    });
    expect(negativeRoute).toMatchObject({
      status: "REVIEWED",
      legalRuleVersionId: objection.id,
    });
    expect(
      applied.declaredCoveragePackages.find((p) => p.slug === negative.slug)?.result
    ).toBe("skipped");
    expect(
      applied.warnings.some(
        (w) =>
          w.includes(negative.slug) && w.includes("gdpr-access-rectification-erasure")
      )
    ).toBe(true);
    expect(
      await testPrisma.brokerJurisdictionCoverageReview.findFirst({
        where: { coverage: { broker: { slug: negative.slug } } },
      })
    ).toBeNull();

    const before = await snapshotWritableState();
    await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [positive, negative],
    });
    expect(await snapshotWritableState()).toEqual(before);
  });

  it("B6a mismatched keys through seed emitters: route and coverage keys resolve against their own scopes", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const objection = await publishedVersion("gdpr-objection-and-consent-withdrawal");
    const access = await publishedVersion("gdpr-access-rectification-erasure");
    // Positive scope: route key binds the route type, coverage key binds the
    // (different) coverage types — each validated against its own scope.
    const positive = keyedEntry("synthetic-b6a-mismatch-seed-positive", {
      coverageType: "STATUTORY",
      routeKey: "gdpr-objection-and-consent-withdrawal",
      coverageKey: "gdpr-access-rectification-erasure",
      supportedRequestTypes: ["ACCESS"],
      routeType: "SUPPRESSION",
    });
    // Negative scope: the coverage key does not support the coverage types.
    const negative = keyedEntry("synthetic-b6a-mismatch-seed-negative", {
      coverageType: "STATUTORY",
      routeKey: "gdpr-objection-and-consent-withdrawal",
      coverageKey: "gdpr-access-rectification-erasure",
      supportedRequestTypes: ["SUPPRESSION"],
      routeType: "SUPPRESSION",
    });

    const seeded = await seedRealBrokerDrafts(testPrisma, [positive, negative]);
    expect(seeded.created).toBe(2);

    // Positive: route bound to the OBJECTION version, satellite bound to the
    // ACCESS version — independent keys, independent scopes.
    const positiveBroker = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: positive.slug },
      include: {
        requestRoutes: true,
        jurisdictionCoverage: { include: { review: true } },
      },
    });
    expect(positiveBroker.requestRoutes[0]).toMatchObject({
      status: "REVIEWED",
      legalRuleVersionId: objection.id,
    });
    expect(positiveBroker.jurisdictionCoverage[0]!.review).toMatchObject({
      requiresLegalReview: false,
      legalRuleVersionId: access.id,
    });

    // Negative: route still binds, but the coverage key cannot support the
    // coverage types — satellite stays absent (fail-closed).
    const negativeBroker = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: negative.slug },
      include: {
        requestRoutes: true,
        jurisdictionCoverage: { include: { review: true } },
      },
    });
    expect(negativeBroker.requestRoutes[0]).toMatchObject({
      status: "REVIEWED",
      legalRuleVersionId: objection.id,
    });
    expect(negativeBroker.jurisdictionCoverage[0]!.review).toBeNull();
  });

  it("missing-contact under-clearance: no matching channel contact skips the route AND the coverage package (fail-closed)", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    // Synthetic Germany entry with a declared POSTAL route and a valid
    // coverage key. The broker's only contact method is deactivated so no
    // active contact matches the declared POSTAL channel.
    const entry = keyedEntry("synthetic-missing-contact", {
      coverageType: "STATUTORY",
      routeKey: "gdpr-objection-and-consent-withdrawal",
      coverageKey: "gdpr-objection-and-consent-withdrawal",
      supportedRequestTypes: ["SUPPRESSION"],
      routeType: "SUPPRESSION",
    });
    await installEntry(entry);
    // Deactivate every contact method so the channel-aware pickup finds none.
    await testPrisma.brokerContactMethod.updateMany({
      where: { broker: { slug: entry.slug } },
      data: { isActive: false },
    });

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });

    // Route outcome: missing-contact — creation skipped, fail-closed.
    expect(applied.declaredRoutes.find((r) => r.slug === entry.slug)).toMatchObject({
      result: "missing-contact",
      boundVersion: false,
    });
    expect(
      applied.warnings.some(
        (w) => w.includes(entry.slug) && w.includes("no active contact method")
      )
    ).toBe(true);
    // No route row was created.
    expect(
      await testPrisma.brokerRequestRoute.findFirst({
        where: { broker: { slug: entry.slug } },
      })
    ).toBeNull();

    // Under-clearance: the missing-contact `continue` skips the coverage
    // package entirely — no satellite row is created or completed, and the
    // package does not appear in the report. Strict reads stay fail-closed.
    // (The seed emitter path differs: createSourcedCoverageReviews runs
    // independently of createSeedRoute, so a fresh seed WOULD clear the
    // satellite. The backfill is deliberately more conservative here —
    // under-clearance, never over-clearance. See the header comment in
    // scripts/backfill-broker-routes.ts.)
    expect(
      applied.declaredCoveragePackages.find((p) => p.slug === entry.slug)
    ).toBeUndefined();
    expect(
      await testPrisma.brokerJurisdictionCoverageReview.findFirst({
        where: { coverage: { broker: { slug: entry.slug } } },
      })
    ).toBeNull();
    expect(await strictCoverageConfirmed(entry.slug, "SUPPRESSION")).toBe(false);

    // Re-run is a no-op: same missing-contact outcome, still no writes.
    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(rerun.declaredRoutes.find((r) => r.slug === entry.slug)).toMatchObject({
      result: "missing-contact",
    });
    expect(await snapshotWritableState()).toEqual(before);
  });

  it("B5b/B6b: route-level failure with a pre-existing invalid-cleared satellite reports existing, preserves it, and re-runs clean", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const access = await publishedVersion("gdpr-access-rectification-erasure");
    // Route key unresolvable (route-level failure); coverage key also
    // unresolvable; pre-existing CLEARED satellite on an INVALID binding
    // (access version does not support SUPPRESSION) with operator evidence.
    const entry = keyedEntry("synthetic-b5b-invalid-cleared", {
      coverageType: "STATUTORY",
      routeKey: "nonexistent-route-rule",
      coverageKey: "nonexistent-coverage-rule",
      supportedRequestTypes: ["SUPPRESSION"],
      routeType: "SUPPRESSION",
    });
    await installEntry(entry);
    const coverage = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
      where: { broker: { slug: entry.slug } },
    });
    await testPrisma.brokerJurisdictionCoverageReview.create({
      data: {
        coverageId: coverage.id,
        requiresLegalReview: false,
        legalRuleVersionId: access.id,
        reviewedAt: new Date("2026-12-01T00:00:00Z"),
        reviewedBy: "Operator Review",
      },
    });
    const satelliteBefore =
      await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
        where: { coverageId: coverage.id },
      });

    const dryRun = await backfillBrokerRoutes(testPrisma, {
      apply: false,
      entries: [entry],
    });
    // Route outcome: UNVERIFIED planned. Package outcome: already cleared ->
    // existing, with an accurate cleared-but-invalid warning.
    expect(dryRun.declaredRoutes.find((r) => r.slug === entry.slug)).toMatchObject({
      status: "UNVERIFIED",
      boundVersion: false,
      result: "created",
    });
    expect(
      dryRun.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("existing");
    expect(
      dryRun.warnings.some(
        (w) => w.includes(entry.slug) && w.includes("missing or invalid")
      )
    ).toBe(true);

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(applied.declaredRoutes).toEqual(dryRun.declaredRoutes);
    expect(applied.declaredCoveragePackages).toEqual(dryRun.declaredCoveragePackages);
    expect(applied.warnings).toEqual(dryRun.warnings);
    const route = await testPrisma.brokerRequestRoute.findFirstOrThrow({
      where: { broker: { slug: entry.slug } },
    });
    expect(route).toMatchObject({
      status: "UNVERIFIED",
      legalRuleVersionId: null,
      reviewedAt: null,
      reviewedBy: null,
    });
    // The invalid-cleared satellite is preserved byte-for-byte.
    const satelliteAfter =
      await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
        where: { coverageId: coverage.id },
      });
    expect(satelliteAfter).toEqual(satelliteBefore);
    // Strict reads fail closed on the invalid binding despite the cleared flag.
    expect(await strictCoverageConfirmed(entry.slug, "SUPPRESSION")).toBe(false);

    const before = await snapshotWritableState();
    const rerun = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(rerun.declaredRoutes.find((r) => r.slug === entry.slug)).toMatchObject({
      result: "existing",
      status: "UNVERIFIED",
    });
    expect(
      rerun.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("existing");
    expect(await snapshotWritableState()).toEqual(before);
  });

  it("B5b/B6b control: route-level failure with a pre-existing valid-cleared satellite reports existing without false warnings", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const access = await publishedVersion("gdpr-access-rectification-erasure");
    // Route key unresolvable; coverage key unresolvable; pre-existing CLEARED
    // satellite on a VALID binding (access version supports ACCESS).
    const entry = keyedEntry("synthetic-b5b-valid-cleared", {
      coverageType: "STATUTORY",
      routeKey: "nonexistent-route-rule",
      coverageKey: "nonexistent-coverage-rule",
      supportedRequestTypes: ["ACCESS"],
      routeType: "ACCESS",
    });
    await installEntry(entry);
    const coverage = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
      where: { broker: { slug: entry.slug } },
    });
    await testPrisma.brokerJurisdictionCoverageReview.create({
      data: {
        coverageId: coverage.id,
        requiresLegalReview: false,
        legalRuleVersionId: access.id,
        reviewedAt: new Date("2026-12-01T00:00:00Z"),
        reviewedBy: "Operator Review",
      },
    });

    const applied = await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    // Route fails closed; the package reports the persisted cleared state as
    // existing with NO invalid-binding warning (the binding is valid).
    expect(applied.declaredRoutes.find((r) => r.slug === entry.slug)).toMatchObject({
      status: "UNVERIFIED",
      boundVersion: false,
    });
    expect(
      applied.declaredCoveragePackages.find((p) => p.slug === entry.slug)?.result
    ).toBe("existing");
    expect(
      applied.warnings.some(
        (w) => w.includes("no route legalRuleKey") || w.includes("route key")
      )
    ).toBe(true);
    expect(applied.warnings.some((w) => w.includes("missing or invalid"))).toBe(false);
    // Operator state preserved; strict reads confirm the valid binding.
    const review = await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
      where: { coverageId: coverage.id },
    });
    expect(review).toMatchObject({
      requiresLegalReview: false,
      legalRuleVersionId: access.id,
      reviewedBy: "Operator Review",
    });
    expect(await strictCoverageConfirmed(entry.slug, "ACCESS")).toBe(true);

    const before = await snapshotWritableState();
    await backfillBrokerRoutes(testPrisma, {
      apply: true,
      entries: [entry],
    });
    expect(await snapshotWritableState()).toEqual(before);
  });
});

describe("Backfill evidence and historical route identities", () => {
  async function setup() {
    await seedJurisdictions(testPrisma, ["DE"]);
    await seedLegalRules(testPrisma, ["DE"]);
    const entry = await installGermanyEntry("jannausch-dialogmarketing");
    const broker = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: entry.slug },
      include: { contactMethods: true, jurisdictionCoverage: true },
    });
    const contact = broker.contactMethods[0]!;
    const coverage = broker.jurisdictionCoverage[0]!;
    const identity = {
      brokerId: broker.id,
      jurisdictionId: coverage.jurisdictionId,
      requestType: "ACCESS" as const,
      channel: "POSTAL" as const,
    };
    return { entry, broker, contact, coverage, identity };
  }

  async function planAndApply(entries: ReviewedPostalBrokerSeed[]) {
    const before = await snapshotWritableState();
    const audits = await testPrisma.auditLog.count();
    const planned = await backfillBrokerRoutes(testPrisma, { entries });
    expect(await testPrisma.auditLog.count()).toBe(audits);
    expect(await snapshotWritableState()).toEqual(before);
    const applied = await backfillBrokerRoutes(testPrisma, { entries, apply: true });
    expect(applied).toEqual({ ...planned, mode: "applied" });
    return applied;
  }

  it.each([
    "substitution",
    "ambiguity",
    "unverified",
    "reviewer",
    "source",
    "requirements",
  ])("skips %s without importing any review", async (change) => {
    const { entry, contact, broker } = await setup();
    if (change === "ambiguity")
      await testPrisma.brokerContactMethod.create({
        data: {
          brokerId: broker.id,
          type: "POSTAL",
          value: "Second address",
          isActive: true,
        },
      });
    else if (change === "requirements")
      await testPrisma.broker.update({
        where: { id: broker.id },
        data: { verificationRequirements: { identityDocument: true } },
      });
    else
      await testPrisma.brokerContactMethod.update({
        where: { id: contact.id },
        data:
          change === "substitution"
            ? { value: "New address" }
            : change === "unverified"
              ? { isVerified: false }
              : change === "reviewer"
                ? { verifiedBy: "Someone else" }
                : { sourceUrl: "https://example.org/changed" },
      });
    const result = await planAndApply([entry]);
    expect(result.declaredRoutes[0]).toMatchObject({
      result: "unverified-contact",
      boundVersion: false,
      status: null,
    });
    expect(result.warnings).toHaveLength(1);
    expect(await testPrisma.brokerRequestRoute.count()).toBe(0);
    expect(await testPrisma.brokerJurisdictionCoverageReview.count()).toBe(0);
    expect(await testPrisma.auditLog.count()).toBe(0);
  });

  it("does not extend the ACCESS declaration to DELETION even with a binding for both", async () => {
    const { entry, coverage } = await setup();
    const expanded = await testPrisma.brokerJurisdictionCoverage.update({
      where: { id: coverage.id },
      data: { supportedRequestTypes: ["ACCESS", "DELETION"] },
    });
    const result = await planAndApply([entry]);
    expect(result.declaredCoveragePackages[0]?.result).toBe("skipped");
    expect(await strictCoverageConfirmed(entry.slug, "DELETION")).toBe(false);
    expect(
      await testPrisma.brokerJurisdictionCoverage.findUnique({
        where: { id: coverage.id },
      })
    ).toEqual(expanded);
    expect(await testPrisma.brokerJurisdictionCoverageReview.count()).toBe(0);
    expect(await testPrisma.brokerRequestRoute.findFirst()).toMatchObject({
      requestType: "ACCESS",
      status: "REVIEWED",
    });
  });

  it("requires the coverage declaration to include the persisted jurisdiction", async () => {
    const { entry } = await setup();
    const report = await planAndApply([{ ...entry, coverageCodes: ["FR"] }]);
    expect(report.declaredCoveragePackages[0]?.result).toBe("skipped");
    expect(await testPrisma.brokerJurisdictionCoverageReview.count()).toBe(0);
  });

  it("never edits reserved LiveRamp or California claims", async () => {
    await seedJurisdictions(testPrisma, ["DE", "US-CA"]);
    for (const [slug, code] of [
      ["liveramp", "DE"],
      ["synthetic-reserved", "US-CA"],
    ] as const) {
      const { id: jurisdictionId } = await testPrisma.jurisdiction.findUniqueOrThrow({
        where: { code },
      });
      await testPrisma.broker.create({
        data: {
          slug,
          legalName: "Reserved fixture",
          category: "PEOPLE_SEARCH",
          isDemoData: false,
          jurisdictionCoverage: {
            create: {
              jurisdictionId,
              coverageType: "STATUTORY",
              supportedRequestTypes: ["ACCESS"],
            },
          },
        },
      });
    }
    const before = await snapshotWritableState();
    await planAndApply([]);
    expect(await snapshotWritableState()).toEqual(before);
    expect(await testPrisma.auditLog.count()).toBe(0);
  });

  it("allows later declared clearance after contact metadata alone", async () => {
    const { entry, coverage } = await setup();
    await testPrisma.brokerJurisdictionCoverage.update({
      where: { id: coverage.id },
      data: { coverageType: "VOLUNTARY_OPT_OUT" },
    });
    await planAndApply([]);
    const read = () =>
      testPrisma.brokerJurisdictionCoverageReview.findUniqueOrThrow({
        where: { coverageId: coverage.id },
      });
    expect(await read()).toMatchObject({
      requiresLegalReview: true,
      reviewedAt: null,
      reviewedBy: null,
    });
    await testPrisma.brokerJurisdictionCoverage.update({
      where: { id: coverage.id },
      data: { coverageType: "STATUTORY" },
    });
    await planAndApply([entry]);
    expect(await read()).toMatchObject({
      requiresLegalReview: false,
      reviewedBy: entry.verifiedManualRoute.reviewedBy,
    });
  });

  it.each(["archived", "retired"])(
    "preserves %s history alongside another eligible route and audits writes only",
    async (kind) => {
      const { entry, identity } = await setup();
      const history = await testPrisma.brokerRequestRoute.create({
        data: {
          ...identity,
          ...(kind === "archived" ? { deletedAt: new Date() } : { status: "RETIRED" }),
        },
      });
      const eligible = await installGermanyEntry("az-direct");
      const entries = [entry, eligible];
      expect(await testPrisma.auditLog.count()).toBe(0);
      const result = await planAndApply(entries);
      expect(result.declaredRoutes.map((route) => route.result)).toEqual([
        "historical",
        "created",
      ]);
      const before = await snapshotWritableState();
      await backfillBrokerRoutes(testPrisma, { entries, apply: true });
      expect(await snapshotWritableState()).toEqual(before);
      expect(
        await testPrisma.brokerRequestRoute.findUnique({ where: { id: history.id } })
      ).toEqual(history);
      expect(await testPrisma.auditLog.findMany()).toMatchObject([
        {
          actorType: "SYSTEM",
          action: "system.broker_routes_backfilled",
          metadata: { slug: eligible.slug, routesCreated: 1, reviewsChanged: 1 },
        },
      ]);
    }
  );

  it("serializes concurrent backfill and records a single audit proof", async () => {
    const { entry } = await setup();
    const apply = () =>
      backfillBrokerRoutes(testPrisma, { entries: [entry], apply: true });
    const reports = await Promise.all([apply(), apply()]);
    expect(reports.map((r) => r.declaredRoutes[0]!.result).sort()).toEqual([
      "created",
      "existing",
    ]);
    expect(await testPrisma.auditLog.count()).toBe(1);
  });

  it("permits one live successor across competing statuses and pins the historical request", async () => {
    const { identity, entry } = await setup();
    const old = await testPrisma.brokerRequestRoute.create({ data: identity });
    const { user, profile } = await workflowProfileFixture();
    const request = await testPrisma.removalRequest.create({
      data: {
        ...identity,
        userId: user.id,
        profileId: profile.id,
        brokerRequestRouteId: old.id,
        legalBasisText: "Synthetic history",
      },
    });
    assertRouteTransition(old.status, "RETIRED", "ADMIN");
    await testPrisma.brokerRequestRoute.update({
      where: { id: old.id },
      data: { status: "RETIRED" },
    });
    const attempts = await Promise.allSettled(
      (["UNVERIFIED", "REVIEWED"] as const).map((status) =>
        testPrisma.$transaction((tx) =>
          tx.brokerRequestRoute.create({
            data: {
              ...identity,
              status,
              reviewedAt: new Date(),
              reviewedBy: "Synthetic reviewer",
            },
          })
        )
      )
    );
    expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(attempts.find((r) => r.status === "rejected")?.reason).toMatchObject({
      code: "P2002",
    });
    expect((await planAndApply([entry])).declaredRoutes[0]?.result).toBe("existing");
    await expect(
      testPrisma.brokerRequestRoute.delete({ where: { id: old.id } })
    ).rejects.toMatchObject({ code: "P2003" });
    expect(
      await testPrisma.removalRequest.findUnique({ where: { id: request.id } })
    ).toMatchObject({ brokerRequestRouteId: old.id });
  });
});
