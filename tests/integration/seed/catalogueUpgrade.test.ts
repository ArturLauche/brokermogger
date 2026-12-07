import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { verifyAuditChain } from "@/lib/audit/service";
import {
  createPrismaClient,
  parseDatabaseConnectionSettings,
} from "@/lib/db/createPrismaClient";
import { TEST_DATABASE_URL } from "../../setup/integration-env";
import { workflowProfileFixture } from "../../helpers/workflow";
import { testPrisma, waitForBlockedTransaction } from "../../helpers/db";
import { LEGACY_LIVERAMP } from "@/prisma/catalogue/legacyLiveRamp";
import { upgradeLiveRampCatalogue } from "@/prisma/catalogue/upgrade";
import { seedJurisdictions } from "@/prisma/seeds/jurisdictions";
import { seedRealBrokerDrafts, sourcedBrokerSeedData } from "@/prisma/seeds/realBrokers";

const include = {
  aliases: true,
  contactMethods: true,
  jurisdictionCoverage: { orderBy: { id: "asc" }, include: { jurisdiction: true } },
  seedSources: true,
} as const;

const liveRamp = () =>
  testPrisma.broker.findUniqueOrThrow({ where: { slug: "liveramp" }, include });

async function seedLegacy() {
  await seedJurisdictions(testPrisma, LEGACY_LIVERAMP.coverageCodes);
  const { jurisdictionCoverage, ...data } = sourcedBrokerSeedData(LEGACY_LIVERAMP);
  const jurisdictions = await testPrisma.jurisdiction.findMany();
  return testPrisma.broker.create({
    data: {
      ...data,
      jurisdictionCoverage: {
        create: jurisdictionCoverage.create.map(({ code, ...coverage }) => ({
          ...coverage,
          jurisdictionId: jurisdictions.find(
            (jurisdiction) => jurisdiction.code === code
          )!.id,
        })),
      },
    },
    include,
  });
}

const upgrade = (apply?: { preview: string }) =>
  upgradeLiveRampCatalogue(testPrisma, TEST_DATABASE_URL, apply);

async function preview() {
  const result = await upgrade();
  if (result.status !== "eligible") throw new Error(JSON.stringify(result));
  return result;
}

describe("LiveRamp catalogue upgrade", () => {
  it("previews an exact legacy install, applies once, and preserves existing requests and snapshots", async () => {
    const broker = await seedLegacy();
    const { actor, profile } = await workflowProfileFixture();
    const request = await testPrisma.removalRequest.create({
      data: {
        userId: actor.userId,
        profileId: profile.id,
        brokerId: broker.id,
        jurisdictionId: broker.jurisdictionCoverage.find(
          ({ jurisdiction }) => jurisdiction.code === "US-NJ"
        )!.jurisdictionId,
        requestType: "ACCESS",
        channel: "WEB_FORM",
        destinationType: "PRIVACY_PORTAL_URL",
        destinationValue: "https://historical.example.invalid/portal",
        legalBasisText: "Synthetic historical legal basis.",
      },
    });
    const snapshot = await testPrisma.requestSnapshot.create({
      data: {
        removalRequestId: request.id,
        version: 1,
        subject: "Synthetic historical subject",
        body: "Synthetic historical body",
        contentHash: "historical-content",
        identifierDigest: "historical-identifiers",
        variables: { jurisdiction: "US-NJ" },
      },
    });
    await testPrisma.systemSetting.create({
      data: {
        key: "sending.enabled_by_admin",
        valueJson: true,
        description: "Synthetic sending setting",
      },
    });
    const settings = await testPrisma.systemSetting.findMany();
    const auditCount = await testPrisma.auditLog.count();
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("No network allowed"));
    try {
      const plan = await preview();
      expect(await preview()).toEqual(plan);
      expect(plan.changes).toMatchObject({
        broker: expect.arrayContaining([
          {
            field: "verificationStatus",
            before: "SOURCE_FOUND",
            after: "REQUEST_METHOD_VERIFIED",
          },
          { field: "isActive", before: false, after: true },
        ]),
        contact: expect.arrayContaining([
          { field: "isVerified", before: false, after: true },
        ]),
        provenance: expect.arrayContaining([
          {
            field: "retrievedAt",
            before: new Date("2026-09-30T00:00:00Z"),
            after: new Date("2026-12-04T00:00:00Z"),
          },
        ]),
        coverage: {
          "US-CA": expect.arrayContaining([
            { field: "coverageType", before: "UNKNOWN", after: "VOLUNTARY_OPT_OUT" },
          ]),
          remove: expect.arrayContaining([
            expect.objectContaining({ code: "US-NJ", after: null }),
          ]),
        },
        productionSendingEnabled: false,
      });
      expect(plan.changes.coverage.remove).toHaveLength(20);
      expect(await liveRamp()).toEqual(broker);
      expect(await testPrisma.auditLog.count()).toBe(auditCount);

      expect(await upgrade(plan)).toMatchObject({
        status: "applied",
      });
      const updated = await liveRamp();
      expect(updated).toMatchObject({
        id: broker.id,
        isActive: true,
        productionSendingEnabled: false,
        privacyEmail: null,
        verificationStatus: "REQUEST_METHOD_VERIFIED",
        contactMethods: [
          {
            id: broker.contactMethods[0]!.id,
            type: "PRIVACY_PORTAL_URL",
            isVerified: true,
            value: broker.contactMethods[0]!.value,
          },
        ],
        seedSources: [
          {
            id: broker.seedSources[0]!.id,
            retrievedAt: new Date("2026-12-04T00:00:00Z"),
          },
        ],
        jurisdictionCoverage: [
          {
            coverageType: "VOLUNTARY_OPT_OUT",
            supportedRequestTypes: ["OPT_OUT"],
            jurisdiction: { code: "US-CA" },
          },
        ],
      });
      expect(updated.updatedAt.getTime()).toBeGreaterThan(broker.updatedAt.getTime());
      expect(await upgrade(plan)).toMatchObject({
        status: "already-current",
      });
      expect(await liveRamp()).toEqual(updated);
      expect(
        await testPrisma.removalRequest.findUnique({ where: { id: request.id } })
      ).toEqual(request);
      expect(
        await testPrisma.requestSnapshot.findUnique({ where: { id: snapshot.id } })
      ).toEqual(snapshot);
      expect(await testPrisma.systemSetting.findMany()).toEqual(settings);
      expect(await testPrisma.outboundEmail.count()).toBe(0);
      expect(await testPrisma.backgroundJob.count()).toBe(0);
      expect(await testPrisma.manualSubmission.count()).toBe(0);
      expect(fetch).not.toHaveBeenCalled();
      expect(await testPrisma.auditLog.count()).toBe(auditCount + 1);
      expect(
        await testPrisma.auditLog.findFirstOrThrow({
          where: { action: "admin.broker_catalogue_upgraded" },
        })
      ).toMatchObject({
        actorType: "SYSTEM",
        actorUserId: null,
        resourceId: broker.id,
        metadata: {
          transition: "liveramp-ca-opt-out-v1",
          slug: "liveramp",
          coverageRowsRemoved: 20,
        },
      });
      expect(await verifyAuditChain()).toMatchObject({ valid: true });
    } finally {
      fetch.mockRestore();
    }
  });

  it("rejects a preview from a different schema even when the catalogue rows are identical", async () => {
    const original = await seedLegacy();
    const source = parseDatabaseConnectionSettings(TEST_DATABASE_URL).schema;
    const schema = `catalogue_clone_${randomUUID().replaceAll("-", "")}`;
    const url = new URL(TEST_DATABASE_URL);
    url.searchParams.set("schema", schema);
    const cloneUrl = url.toString();
    const clone = createPrismaClient({ connectionString: cloneUrl });
    await testPrisma.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    try {
      for (const table of [
        "Broker",
        "BrokerAlias",
        "BrokerContactMethod",
        "BrokerJurisdictionCoverage",
        "BrokerSeedSource",
        "Jurisdiction",
        "AuditLog",
      ]) {
        // The schema is generated above and the source identifier is validated by the factory.
        await testPrisma.$executeRawUnsafe(
          `CREATE TABLE "${schema}"."${table}" AS TABLE "${source}"."${table}"`
        );
      }
      const readClone = () =>
        clone.broker.findUniqueOrThrow({ where: { id: original.id }, include });
      expect(await readClone()).toEqual(original);

      const plan = await preview();
      expect(await preview()).toEqual(plan);
      expect(plan.target).toMatch(/^db-[a-f0-9]{12}$/);
      const copiedPlan = await upgradeLiveRampCatalogue(clone, cloneUrl);
      if (copiedPlan.status !== "eligible") throw new Error(JSON.stringify(copiedPlan));
      expect(copiedPlan.changes).toEqual(plan.changes);
      expect(copiedPlan.target).not.toBe(plan.target);
      expect(copiedPlan.preview).not.toBe(plan.preview);
      expect(await upgrade(copiedPlan)).toMatchObject({
        status: "stale",
        target: plan.target,
      });
      expect(await upgradeLiveRampCatalogue(clone, cloneUrl, plan)).toMatchObject({
        status: "stale",
        target: copiedPlan.target,
      });
      await expect(upgradeLiveRampCatalogue(testPrisma, cloneUrl, plan)).rejects.toThrow(
        "Cannot confirm the catalogue database and schema."
      );
      expect(await liveRamp()).toEqual(original);
      expect(await readClone()).toEqual(original);
      expect(await testPrisma.auditLog.count()).toBe(0);
      expect(await clone.auditLog.count()).toBe(0);

      expect(await upgrade(plan)).toMatchObject({
        status: "applied",
        target: plan.target,
      });
      expect(await testPrisma.auditLog.count()).toBe(1);
      expect(await readClone()).toEqual(original);
      expect(await clone.auditLog.count()).toBe(0);
    } finally {
      await clone.$disconnect();
      await testPrisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    }
  });

  it("skips a missing entry and the route already installed by the current seed", async () => {
    expect(await upgrade()).toMatchObject({
      status: "missing",
    });
    expect(await testPrisma.broker.count()).toBe(0);
    await seedJurisdictions(testPrisma);
    await seedRealBrokerDrafts(testPrisma);
    const before = await liveRamp();
    expect(await upgrade()).toMatchObject({
      status: "already-current",
    });
    expect(await liveRamp()).toEqual(before);
    expect(await testPrisma.auditLog.count()).toBe(0);
  });

  it("reports catalogue conflicts without exposing custom values or issuing a token", async () => {
    const broker = await seedLegacy();
    const plan = await preview();
    await testPrisma.broker.update({
      where: { id: broker.id },
      data: {
        webFormUrl: "https://custom.example.invalid/form",
        verificationStatus: "INACTIVE",
      },
    });
    await testPrisma.brokerContactMethod.update({
      where: { id: broker.contactMethods[0]!.id },
      data: { label: "Custom evidence" },
    });
    await testPrisma.brokerSeedSource.update({
      where: { id: broker.seedSources[0]!.id },
      data: { notes: "Custom source notes" },
    });
    await testPrisma.brokerJurisdictionCoverage.update({
      where: { id: broker.jurisdictionCoverage[0]!.id },
      data: { isActive: false },
    });
    const before = await liveRamp();
    const conflict = await upgrade(plan);
    expect(conflict).toMatchObject({
      status: "conflict",
      issues: expect.arrayContaining([
        "broker.webFormUrl differs",
        "broker.verificationStatus differs",
        "contact.label differs",
        "The provenance rows differ.",
        "The coverage codes or coverage fields differ.",
      ]),
    });
    expect(conflict).not.toHaveProperty("preview");
    expect(JSON.stringify(conflict)).not.toMatch(
      /custom.example.invalid|Custom evidence|Custom source notes/
    );
    expect(await liveRamp()).toEqual(before);
    expect(await testPrisma.auditLog.count()).toBe(0);
  });

  it("rejects a stale preview even if the refreshed entry is still eligible", async () => {
    await seedLegacy();
    const initial = await preview();
    await testPrisma.jurisdiction.update({
      where: { code: "US-CA" },
      data: { description: "Synthetic operator note." },
    });
    expect(await upgrade(initial)).toMatchObject({
      status: "stale",
    });
    const refreshed = await preview();
    expect(refreshed.preview).not.toBe(initial.preview);
    expect(await upgrade(refreshed)).toMatchObject({
      status: "applied",
    });
    expect(
      await testPrisma.jurisdiction.findUnique({ where: { code: "US-CA" } })
    ).toMatchObject({
      description: "Synthetic operator note.",
    });
  });

  it("rechecks the legacy state after an editor holding the broker lock commits", async () => {
    const broker = await seedLegacy();
    const plan = await preview();
    const acquire = Promise.withResolvers<void>();
    const editor = testPrisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "Broker" WHERE id = ${broker.id} FOR UPDATE`;
      await tx.broker.update({
        where: { id: broker.id },
        data: { notes: "Operator edit" },
      });
      acquire.resolve();
      await waitForBlockedTransaction(tx);
    });
    await acquire.promise;
    const [result] = await Promise.all([upgrade(plan), editor]);
    expect(result).toMatchObject({
      status: "conflict",
      issues: expect.arrayContaining(["broker.notes differs"]),
    });
    expect(await liveRamp()).toMatchObject({ notes: "Operator edit", isActive: false });
    expect(await testPrisma.auditLog.count()).toBe(0);
  });

  it("rolls back the broker and its children when writing audit evidence fails", async () => {
    const before = await seedLegacy();
    const plan = await preview();
    await testPrisma.$executeRaw`
      CREATE FUNCTION reject_catalogue_upgrade_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'synthetic audit failure'; END; $$
    `;
    await testPrisma.$executeRaw`
      CREATE TRIGGER reject_catalogue_upgrade_audit BEFORE INSERT ON "AuditLog"
      FOR EACH ROW EXECUTE FUNCTION reject_catalogue_upgrade_audit()
    `;
    try {
      await expect(upgrade(plan)).rejects.toThrow(/synthetic audit failure/);
      expect(await liveRamp()).toEqual(before);
      expect(await testPrisma.auditLog.count()).toBe(0);
    } finally {
      await testPrisma.$executeRaw`DROP TRIGGER reject_catalogue_upgrade_audit ON "AuditLog"`;
      await testPrisma.$executeRaw`DROP FUNCTION reject_catalogue_upgrade_audit()`;
    }
    expect(await upgrade(plan)).toMatchObject({
      status: "applied",
    });
  });
});
