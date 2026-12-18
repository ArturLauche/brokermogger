import { describe, expect, it } from "vitest";
import { REAL_BROKER_DRAFTS } from "@/prisma/seeds/data/real-brokers";
import { seedJurisdictions } from "@/prisma/seeds/jurisdictions";
import { seedRealBrokerDrafts } from "@/prisma/seeds/realBrokers";
import { testPrisma } from "../../helpers/db";

const REVIEWED_AT = new Date("2026-12-04T00:00:00.000Z");
const EXPECTED_TOTAL = REAL_BROKER_DRAFTS.length;
const EXPECTED_REVIEWED = REAL_BROKER_DRAFTS.filter((b) => b.verifiedManualRoute).length;
const EXPECTED_DRAFTS = REAL_BROKER_DRAFTS.filter((b) => !b.verifiedManualRoute).length;

describe("sourced broker entries", () => {
  it("activates reviewed manual routes (including LiveRamp California opt-out) and leaves unverified sourced entries as disabled drafts", async () => {
    await seedJurisdictions(testPrisma);
    expect((await seedRealBrokerDrafts(testPrisma)).created).toBe(EXPECTED_TOTAL);
    const rows = await testPrisma.broker.findMany({
      include: {
        contactMethods: true,
        jurisdictionCoverage: { include: { jurisdiction: true } },
        seedSources: true,
      },
      orderBy: { slug: "asc" },
    });

    const liveRamp = rows.find((row) => row.slug === "liveramp")!;
    expect(liveRamp).toMatchObject({
      legalName: "LiveRamp",
      isActive: true,
      isDemoData: false,
      productionSendingEnabled: false,
      verificationStatus: "REQUEST_METHOD_VERIFIED",
      lastVerifiedAt: REVIEWED_AT,
      optOutUrl: "https://liveramp.com/privacy/my-privacy-choices",
    });
    expect(liveRamp.contactMethods).toHaveLength(1);
    expect(liveRamp.contactMethods[0]).toMatchObject({
      type: "PRIVACY_PORTAL_URL",
      isVerified: true,
      verifiedAt: REVIEWED_AT,
      verifiedBy: "Brokermogger maintainers",
      sourceUrl: "https://liveramp.com/privacy/my-privacy-choices",
    });
    expect(liveRamp.contactMethods[0]!.verificationNote).toMatch(/Opt Out Request/);
    expect(liveRamp.jurisdictionCoverage).toHaveLength(1);
    expect(liveRamp.jurisdictionCoverage[0]).toMatchObject({
      coverageType: "VOLUNTARY_OPT_OUT",
      confidence: "LOW",
      isActive: true,
      supportedRequestTypes: ["OPT_OUT"],
      jurisdiction: { code: "US-CA" },
    });
    expect(liveRamp.jurisdictionCoverage[0]!.notes).toMatch(
      /available to everyone in the US/
    );
    expect((liveRamp.knownResponseBehavior as { notes?: string }).notes).toMatch(
      /15-day opt-out response claim/
    );
    expect(liveRamp.seedSources).toHaveLength(1);
    expect(liveRamp.seedSources[0]).toMatchObject({
      sourceType: "OFFICIAL_PRIVACY_PAGE",
      isDemo: false,
      retrievedAt: REVIEWED_AT,
    });

    const reviewedSlugs = new Set(
      REAL_BROKER_DRAFTS.filter((b) => b.verifiedManualRoute).map((b) => b.slug)
    );
    const reviewedRows = rows.filter((row) => reviewedSlugs.has(row.slug));
    expect(reviewedRows).toHaveLength(EXPECTED_REVIEWED);
    expect(
      reviewedRows.every(
        (row) =>
          row.isActive &&
          !row.isDemoData &&
          !row.productionSendingEnabled &&
          row.lastVerifiedAt !== null &&
          row.verificationStatus === "REQUEST_METHOD_VERIFIED" &&
          row.contactMethods.length === 1 &&
          row.contactMethods[0]!.isVerified
      )
    ).toBe(true);

    const drafts = rows.filter((row) => !reviewedSlugs.has(row.slug));
    expect(drafts).toHaveLength(EXPECTED_DRAFTS);
    expect(
      drafts.every(
        (row) =>
          !row.isActive &&
          !row.isDemoData &&
          !row.productionSendingEnabled &&
          row.lastVerifiedAt === null &&
          row.verificationStatus === "SOURCE_FOUND"
      )
    ).toBe(true);
    expect(
      drafts.every((row) =>
        row.contactMethods.every(
          (method) => !method.isVerified && method.type === "PRIVACY_PORTAL_URL"
        )
      )
    ).toBe(true);
    expect(
      drafts.every((row) =>
        row.jurisdictionCoverage.every(
          (coverage) =>
            coverage.coverageType === "UNKNOWN" && coverage.confidence === "LOW"
        )
      )
    ).toBe(true);
    expect(
      rows.every(
        (row) =>
          row.seedSources.length > 0 &&
          row.seedSources.every(
            (source) => !source.isDemo && source.sourceType === "OFFICIAL_PRIVACY_PAGE"
          )
      )
    ).toBe(true);

    const people = rows.find((row) => row.slug === "peopleconnect")!;
    expect(people.notes).toMatch(/deleting it can also delete.*suppressions/i);
    expect(
      people.jurisdictionCoverage.every(
        (coverage) => coverage.supportedRequestTypes.join(",") === "SUPPRESSION"
      )
    ).toBe(true);
    await testPrisma.broker.update({
      where: { id: people.id },
      data: { notes: "Operator correction after review", isActive: true },
    });
    await testPrisma.brokerContactMethod.update({
      where: { id: people.contactMethods[0]!.id },
      data: { isActive: false },
    });
    const before = await testPrisma.broker.findUniqueOrThrow({
      where: { id: people.id },
      include: { contactMethods: true, jurisdictionCoverage: true, seedSources: true },
    });
    const second = await seedRealBrokerDrafts(testPrisma);
    expect(second).toMatchObject({ created: 0, skipped: EXPECTED_TOTAL, updated: 0 });
    expect(await testPrisma.broker.count()).toBe(EXPECTED_TOTAL);
    expect(
      await testPrisma.broker.findUniqueOrThrow({
        where: { id: people.id },
        include: { contactMethods: true, jurisdictionCoverage: true, seedSources: true },
      })
    ).toEqual(before);
  });

  it("serializes competing first installs without duplicate broker children", async () => {
    await seedJurisdictions(testPrisma);
    const results = await Promise.all([
      seedRealBrokerDrafts(testPrisma),
      seedRealBrokerDrafts(testPrisma),
    ]);
    expect(results.reduce((sum, result) => sum + result.created, 0)).toBe(EXPECTED_TOTAL);
    expect(await testPrisma.broker.count()).toBe(EXPECTED_TOTAL);
    expect(await testPrisma.brokerContactMethod.count()).toBe(EXPECTED_TOTAL);
  });
});
