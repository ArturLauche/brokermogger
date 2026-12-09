import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { verifyAuditChain } from "@/lib/audit/service";
import {
  getInitialBrokerContext,
  listEligibleContextsForBroker,
} from "@/lib/db/repositories/catalog";
import { generateRequests } from "@/lib/requests/lifecycle";
import { importGermanyCatalogue } from "@/prisma/catalogue/germany";
import { GERMANY_BROKER_PILOT } from "@/prisma/seeds/data/germany-brokers";
import { seedJurisdictions } from "@/prisma/seeds/jurisdictions";
import { seedRealBrokerDrafts } from "@/prisma/seeds/realBrokers";
import { testPrisma } from "../../helpers/db";
import { workflowFixture } from "../../helpers/workflow";
import { TEST_DATABASE_URL } from "../../setup/integration-env";

const slugs = GERMANY_BROKER_PILOT.map(({ slug }) => slug);
const where = { slug: { in: slugs } };
const catalogue = (apply?: { preview: string }) =>
  importGermanyCatalogue(testPrisma, TEST_DATABASE_URL, apply);

function command(...args: string[]) {
  const stdout = execFileSync(
    process.execPath,
    ["--import", "tsx", "scripts/upgrade-catalogue.ts", ...args],
    { env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL }, encoding: "utf8" }
  );
  return JSON.parse(stdout);
}

describe("Germany broker catalogue import", () => {
  it("uses the CLI to preview and create inactive postal routes once", async () => {
    await seedJurisdictions(testPrisma);
    await seedRealBrokerDrafts(testPrisma);
    expect(await testPrisma.broker.count({ where })).toBe(0);

    const plan = command("--pack", "germany");
    expect(plan).toMatchObject({ status: "eligible", changes: { preserve: [] } });
    expect(plan.changes.create.map(({ slug }: { slug: string }) => slug)).toEqual(slugs);
    expect(await testPrisma.broker.count({ where })).toBe(0);
    expect(await testPrisma.auditLog.count()).toBe(0);

    expect(command("--apply", "germany", "--preview", plan.preview)).toMatchObject({
      status: "applied",
      created: slugs,
    });
    const installed = await testPrisma.broker.findMany({
      where,
      include: {
        contactMethods: true,
        jurisdictionCoverage: { include: { jurisdiction: true } },
        seedSources: true,
      },
    });
    for (const route of GERMANY_BROKER_PILOT) {
      expect(installed.find(({ slug }) => slug === route.slug)).toMatchObject({
        isActive: false,
        isDemoData: false,
        productionSendingEnabled: false,
        manualReviewRequired: true,
        privacyEmail: null,
        webFormUrl: null,
        verificationStatus: "REQUEST_METHOD_VERIFIED",
        contactMethods: [
          {
            type: "POSTAL",
            value: route.postalAddress,
            isVerified: true,
            isPreferred: true,
            sourceUrl: route.sourceUrl,
            verifiedAt: new Date("2026-12-09T00:00:00Z"),
          },
        ],
        jurisdictionCoverage: [
          {
            coverageType: "STATUTORY",
            supportedRequestTypes: ["SUPPRESSION"],
            jurisdiction: { code: "DE", region: null },
          },
        ],
        seedSources: expect.arrayContaining([
          expect.objectContaining({ sourceUrl: route.sourceUrl, isDemo: false }),
        ]),
      });
    }

    expect(command("--apply", "germany", "--preview", plan.preview)).toMatchObject({
      status: "no-changes",
      preserve: slugs,
    });
    expect(await testPrisma.auditLog.count()).toBe(slugs.length);
    expect(await verifyAuditChain()).toMatchObject({ valid: true });
    expect(await testPrisma.outboundEmail.count()).toBe(0);
    expect(await testPrisma.backgroundJob.count()).toBe(0);
  });

  it("rejects a stale plan and retains an archived custom record", async () => {
    await seedJurisdictions(testPrisma, ["DE"]);
    const before = await catalogue();
    if (before.status !== "eligible") throw new Error("Expected an import plan");

    const custom = await testPrisma.broker.create({
      data: {
        slug: slugs[0]!,
        legalName: "Synthetic operator entry",
        category: "MARKETING_LIST_PROVIDER",
        notes: "Local instructions.",
        isActive: false,
        deletedAt: new Date(),
      },
    });
    expect(await catalogue(before)).toMatchObject({ status: "stale" });
    expect(await testPrisma.broker.count({ where })).toBe(1);
    expect(await testPrisma.auditLog.count()).toBe(0);

    const updated = await catalogue();
    if (updated.status !== "eligible") throw new Error("Expected an updated plan");
    expect(updated.changes.preserve).toEqual([custom.slug]);
    const applied = await Promise.all([catalogue(updated), catalogue(updated)]);
    expect(applied.map(({ status }) => status).sort()).toEqual(["applied", "no-changes"]);
    expect(await testPrisma.broker.findUnique({ where: { id: custom.id } })).toEqual(
      custom
    );
    expect(await testPrisma.auditLog.count()).toBe(1);
  });

  it("requires the existing active Germany jurisdiction", async () => {
    expect(await catalogue()).toMatchObject({ status: "conflict" });
    await seedJurisdictions(testPrisma, ["DE"]);
    await testPrisma.jurisdiction.update({
      where: { code: "DE" },
      data: { isActive: false },
    });
    expect(await catalogue()).toMatchObject({ status: "conflict" });
    expect(await testPrisma.broker.count({ where })).toBe(0);
  });

  it("only offers suppression once active and rejects incompatible draft requests", async () => {
    const { actor, profile, input } = await workflowFixture({
      catalogue: ["DE", "FR"],
      brokerCount: 0,
    });
    const plan = await catalogue();
    if (plan.status !== "eligible") throw new Error("Expected an import plan");
    await catalogue(plan);
    const broker = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: "az-direct" },
    });
    const germany = await getInitialBrokerContext(profile);
    expect(
      await listEligibleContextsForBroker(germany, broker.id, "recommended")
    ).toEqual([]);
    await testPrisma.broker.update({
      where: { id: broker.id },
      data: { isActive: true },
    });
    expect(
      await listEligibleContextsForBroker(germany, broker.id, "recommended")
    ).toMatchObject([{ requestType: "SUPPRESSION", emailEnabled: false }]);
    await expect(
      generateRequests(actor, { ...input, brokerIds: [broker.id] })
    ).rejects.toMatchObject({ code: "BROKER_NOT_SENDABLE" });

    const outsideGermany = await testPrisma.userProfile.update({
      where: { id: profile.id },
      data: { countryCode: "FR" },
    });
    const france = await getInitialBrokerContext(outsideGermany);
    expect(await listEligibleContextsForBroker(france, broker.id, "recommended")).toEqual(
      []
    );
    await expect(
      generateRequests(actor, {
        ...input,
        brokerIds: [broker.id],
        requestType: "SUPPRESSION",
      })
    ).rejects.toMatchObject({ code: "BROKER_NOT_SENDABLE" });
    expect(await testPrisma.removalRequest.count()).toBe(0);
  });
});
