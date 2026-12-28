/**
 * D2 foundation satellite integration tests (BrokerJurisdictionCoverageReview).
 *
 * Covers the storage-level contract of the one-to-one coverage-review
 * satellite: the legacy coverage table keeps its exact base column set, the
 * coverage delete cascades to the satellite, a deleted legal-rule version
 * SetNulls the satellite binding, and admin coverage saves write the legacy
 * row and the satellite atomically (validation failures leave both
 * untouched; commands omitting review fields leave the satellite absent).
 * Synthetic data only; no external contact.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { saveBrokerCoverage } from "@/lib/db/repositories/adminBrokers";
import { seedJurisdictions } from "@/prisma/seeds/jurisdictions";
import { seedLegalRules } from "@/prisma/seeds/legalRules";
import { testActor } from "../../helpers/actor";
import { testPrisma } from "../../helpers/db";

/** Base column set of the legacy coverage table (no D2 scalars). */
const LEGACY_COVERAGE_COLUMNS = [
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
].sort();

async function maintainer() {
  const user = await testPrisma.user.create({
    data: { email: `${randomUUID()}@example.org`, role: "MAINTAINER" },
  });
  return testActor(user.id, "MAINTAINER");
}

async function scope(id: string) {
  const row = await testPrisma.broker.findUniqueOrThrow({ where: { id } });
  return { brokerId: id, expectedUpdatedAt: row.updatedAt.toISOString() };
}

async function syntheticBroker(slug: string) {
  return testPrisma.broker.create({
    data: {
      slug,
      legalName: "Synthetic Satellite Broker",
      category: "DATA_ENRICHMENT",
      isDemoData: false,
      isActive: false,
      verificationStatus: "SOURCE_FOUND",
    },
  });
}

describe("D2 coverage-review satellite storage contract", () => {
  it("keeps the legacy coverage table at its exact base column set", async () => {
    const columns = await testPrisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'BrokerJurisdictionCoverage'
    `;
    expect(columns.map((row) => row.column_name).sort()).toEqual(LEGACY_COVERAGE_COLUMNS);
    const satellite = await testPrisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'BrokerJurisdictionCoverageReview'
    `;
    expect(satellite.map((row) => row.column_name).sort()).toEqual(
      [
        "id",
        "coverageId",
        "legalRuleVersionId",
        "requiresLegalReview",
        "sourceUrl",
        "reviewedAt",
        "reviewedBy",
        "createdAt",
        "updatedAt",
      ].sort()
    );
  });

  it("cascades a coverage delete to its satellite row", async () => {
    await seedJurisdictions(testPrisma);
    const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    const broker = await syntheticBroker(`satellite-cascade-${randomUUID()}`);
    const coverage = await testPrisma.brokerJurisdictionCoverage.create({
      data: {
        brokerId: broker.id,
        jurisdictionId: jurisdiction.id,
        coverageType: "VOLUNTARY_OPT_OUT",
        supportedRequestTypes: ["OPT_OUT"],
        notes: "Synthetic cascade probe row.",
      },
    });
    const satellite = await testPrisma.brokerJurisdictionCoverageReview.create({
      data: {
        coverageId: coverage.id,
        requiresLegalReview: false,
        reviewedAt: new Date("2026-12-09T00:00:00Z"),
        reviewedBy: "Synthetic review",
        sourceUrl: "https://example.org/privacy",
      },
    });
    await testPrisma.brokerJurisdictionCoverage.delete({ where: { id: coverage.id } });
    expect(
      await testPrisma.brokerJurisdictionCoverageReview.findUnique({
        where: { id: satellite.id },
      })
    ).toBeNull();
  });

  it("SetNulls the satellite binding when the bound legal-rule version is deleted", async () => {
    await seedJurisdictions(testPrisma);
    const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    const broker = await syntheticBroker(`satellite-setnull-${randomUUID()}`);
    const coverage = await testPrisma.brokerJurisdictionCoverage.create({
      data: {
        brokerId: broker.id,
        jurisdictionId: jurisdiction.id,
        coverageType: "STATUTORY",
        supportedRequestTypes: ["DELETION"],
        notes: "Synthetic SetNull probe row.",
      },
    });
    const rule = await testPrisma.legalRule.create({
      data: {
        jurisdictionId: jurisdiction.id,
        key: `synthetic-satellite-${randomUUID()}`,
        lawName: "Synthetic satellite probe law",
        shortName: "Synthetic probe",
        description: "Synthetic rule for the SetNull probe.",
      },
    });
    // DRAFT versions stay deletable (the immutable-catalogue trigger only
    // protects published history), which isolates the FK SetNull behavior.
    const version = await testPrisma.legalRuleVersion.create({
      data: {
        legalRuleId: rule.id,
        version: 1,
        status: "DRAFT",
        supportedRequestTypes: ["DELETION"],
        legalBasisText: "Synthetic legal basis text for the SetNull probe.",
        changeNotes: "Synthetic initial version for the SetNull probe.",
        escalationPath: "Synthetic escalation path.",
        riskNotes: "Synthetic risk notes.",
        sourceUrl: "https://example.org/law",
        sourceTitle: "Synthetic law page",
        lastReviewedAt: new Date("2026-09-30T00:00:00Z"),
        reviewedBy: "Synthetic review",
        effectiveFrom: new Date("2018-05-25T00:00:00Z"),
      },
    });
    const satellite = await testPrisma.brokerJurisdictionCoverageReview.create({
      data: {
        coverageId: coverage.id,
        requiresLegalReview: false,
        legalRuleVersionId: version.id,
        reviewedAt: new Date("2026-12-09T00:00:00Z"),
        reviewedBy: "Synthetic review",
      },
    });
    await testPrisma.legalRuleVersion.delete({ where: { id: version.id } });
    const after = await testPrisma.brokerJurisdictionCoverageReview.findUniqueOrThrow({
      where: { id: satellite.id },
    });
    expect(after.legalRuleVersionId).toBeNull();
    // Strict reads fail closed on the NULL binding (covered in unit tests);
    // the satellite row itself survives with its recorded review.
    expect(after.requiresLegalReview).toBe(false);
  });
});

describe("D2 admin coverage saves write legacy row and satellite atomically", () => {
  it("writes both in one transaction when review fields are provided", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const actor = await maintainer();
    const broker = await syntheticBroker(`satellite-admin-${randomUUID()}`);
    const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    const version = await testPrisma.legalRuleVersion.findFirstOrThrow({
      where: {
        status: "PUBLISHED",
        legalRule: {
          jurisdiction: { code: "DE" },
          key: "gdpr-access-rectification-erasure",
        },
        supportedRequestTypes: { has: "DELETION" },
      },
    });
    await saveBrokerCoverage(actor, {
      ...(await scope(broker.id)),
      jurisdictionId: jurisdiction.id,
      coverageType: "STATUTORY",
      supportedRequestTypes: "DELETION",
      confidence: "HIGH",
      isActive: "true",
      notes: "Synthetic source https://example.org/privacy with scope conditions.",
      sourceUrl: "https://example.org/privacy",
      reviewedAt: "2026-12-09",
      requiresLegalReview: "false",
      legalRuleVersionId: version.id,
    });
    const coverage = await testPrisma.brokerJurisdictionCoverage.findUniqueOrThrow({
      where: {
        brokerId_jurisdictionId: { brokerId: broker.id, jurisdictionId: jurisdiction.id },
      },
      include: { review: true },
    });
    expect(coverage.coverageType).toBe("STATUTORY");
    expect(coverage.review).toMatchObject({
      requiresLegalReview: false,
      legalRuleVersionId: version.id,
      reviewedBy: actor.userId,
      sourceUrl: "https://example.org/privacy",
    });
    expect(coverage.review?.reviewedAt).toEqual(new Date("2026-12-09T00:00:00Z"));
    // The production-sending reset still rides the same transaction.
    expect(
      (await testPrisma.broker.findUniqueOrThrow({ where: { id: broker.id } }))
        .productionSendingEnabled
    ).toBe(false);
  });

  it("leaves both untouched when the write-time binding validation fails", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const actor = await maintainer();
    const broker = await syntheticBroker(`satellite-admin-invalid-${randomUUID()}`);
    const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    await expect(
      saveBrokerCoverage(actor, {
        ...(await scope(broker.id)),
        jurisdictionId: jurisdiction.id,
        coverageType: "STATUTORY",
        supportedRequestTypes: "DELETION",
        confidence: "HIGH",
        isActive: "true",
        notes: "Synthetic source https://example.org/privacy with scope conditions.",
        requiresLegalReview: "false",
        legalRuleVersionId: "",
      })
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(
      await testPrisma.brokerJurisdictionCoverage.findUnique({
        where: {
          brokerId_jurisdictionId: {
            brokerId: broker.id,
            jurisdictionId: jurisdiction.id,
          },
        },
      })
    ).toBeNull();
    expect(await testPrisma.brokerJurisdictionCoverageReview.count()).toBe(0);
  });

  it("leaves the satellite absent when the command omits review fields", async () => {
    await seedJurisdictions(testPrisma);
    const actor = await maintainer();
    const broker = await syntheticBroker(`satellite-admin-legacy-${randomUUID()}`);
    const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    await saveBrokerCoverage(actor, {
      ...(await scope(broker.id)),
      jurisdictionId: jurisdiction.id,
      coverageType: "VOLUNTARY_OPT_OUT",
      supportedRequestTypes: "OPT_OUT",
      confidence: "LOW",
      isActive: "true",
      notes: "Synthetic source https://example.org/privacy with scope conditions.",
    });
    const coverage = await testPrisma.brokerJurisdictionCoverage.findUniqueOrThrow({
      where: {
        brokerId_jurisdictionId: { brokerId: broker.id, jurisdictionId: jurisdiction.id },
      },
      include: { review: true },
    });
    expect(coverage.coverageType).toBe("VOLUNTARY_OPT_OUT");
    expect(coverage.review).toBeNull();
  });
});

describe("D2 admin resulting-state validation (B4: pre-existing satellite state)", () => {
  async function setupClearedStatutory(supportedTypes: string) {
    await seedJurisdictions(testPrisma);
    const actor = await maintainer();
    const broker = await syntheticBroker(`satellite-resulting-${randomUUID()}`);
    const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    // Synthetic reviewed in-force version supporting ONLY Deletion.
    const rule = await testPrisma.legalRule.create({
      data: {
        jurisdictionId: jurisdiction.id,
        key: `synthetic-resulting-${randomUUID()}`,
        lawName: "Synthetic resulting-state probe law",
        shortName: "Synthetic probe",
      },
    });
    const version = await testPrisma.legalRuleVersion.create({
      data: {
        legalRuleId: rule.id,
        version: 1,
        status: "PUBLISHED",
        supportedRequestTypes: ["DELETION"],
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
    // Existing cleared STATUTORY row bound to the Deletion-only version.
    await saveBrokerCoverage(actor, {
      ...(await scope(broker.id)),
      jurisdictionId: jurisdiction.id,
      coverageType: "STATUTORY",
      supportedRequestTypes: supportedTypes,
      confidence: "HIGH",
      isActive: "true",
      notes: "Synthetic source https://example.org/privacy with scope conditions.",
      requiresLegalReview: "false",
      legalRuleVersionId: version.id,
    });
    return { actor, broker, jurisdiction, version };
  }

  it("rejects a supportedRequestTypes expansion the pre-existing binding cannot support", async () => {
    const { actor, broker, jurisdiction } = await setupClearedStatutory("DELETION");
    await expect(
      saveBrokerCoverage(actor, {
        ...(await scope(broker.id)),
        jurisdictionId: jurisdiction.id,
        coverageType: "STATUTORY",
        supportedRequestTypes: "DELETION,ACCESS", // expansion beyond the binding
        confidence: "HIGH",
        isActive: "true",
        notes: "Synthetic source https://example.org/privacy with scope conditions.",
        // review fields omitted — the pre-existing cleared flag + binding carry over
      })
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    // Atomic: coverage row and satellite unchanged.
    const coverage = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
      where: { brokerId: broker.id },
      include: { review: true },
    });
    expect(coverage.supportedRequestTypes).toEqual(["DELETION"]);
    expect(coverage.review?.requiresLegalReview).toBe(false);
  });

  it("rejects a coverageType change to STATUTORY on a cleared voluntary row without a binding", async () => {
    await seedJurisdictions(testPrisma);
    const actor = await maintainer();
    const broker = await syntheticBroker(`satellite-typechange-${randomUUID()}`);
    const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    // Cleared VOLUNTARY row (no binding needed for a voluntary claim).
    await saveBrokerCoverage(actor, {
      ...(await scope(broker.id)),
      jurisdictionId: jurisdiction.id,
      coverageType: "VOLUNTARY_OPT_OUT",
      supportedRequestTypes: "OPT_OUT",
      confidence: "LOW",
      isActive: "true",
      notes: "Synthetic source https://example.org/privacy with scope conditions.",
      requiresLegalReview: "false",
    });
    // Changing the type to STATUTORY while omitting review fields would leave a
    // cleared STATUTORY claim with no binding — must be rejected atomically.
    await expect(
      saveBrokerCoverage(actor, {
        ...(await scope(broker.id)),
        jurisdictionId: jurisdiction.id,
        coverageType: "STATUTORY",
        supportedRequestTypes: "OPT_OUT",
        confidence: "LOW",
        isActive: "true",
        notes: "Synthetic source https://example.org/privacy with scope conditions.",
      })
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const coverage = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
      where: { brokerId: broker.id },
      include: { review: true },
    });
    expect(coverage.coverageType).toBe("VOLUNTARY_OPT_OUT"); // unchanged
    expect(coverage.review?.requiresLegalReview).toBe(false); // operator review preserved
  });

  it("allows a valid unchanged-binding legacy command and leaves the satellite untouched", async () => {
    const { actor, broker, jurisdiction, version } =
      await setupClearedStatutory("DELETION");
    const before = await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
      where: { coverage: { brokerId: broker.id } },
    });
    await saveBrokerCoverage(actor, {
      ...(await scope(broker.id)),
      jurisdictionId: jurisdiction.id,
      coverageType: "STATUTORY",
      supportedRequestTypes: "DELETION", // unchanged — the binding still supports it
      confidence: "MEDIUM", // legacy field change only
      isActive: "true",
      notes: "Synthetic source https://example.org/privacy with scope conditions.",
      // review fields omitted
    });
    const after = await testPrisma.brokerJurisdictionCoverageReview.findFirstOrThrow({
      where: { coverage: { brokerId: broker.id } },
    });
    expect(after.requiresLegalReview).toBe(before.requiresLegalReview);
    expect(after.legalRuleVersionId).toBe(version.id);
    expect(after.reviewedBy).toBe(before.reviewedBy);
    expect(after.reviewedAt).toEqual(before.reviewedAt);
    const coverage = await testPrisma.brokerJurisdictionCoverage.findFirstOrThrow({
      where: { brokerId: broker.id },
    });
    expect(coverage.confidence).toBe("MEDIUM");
  });
});
