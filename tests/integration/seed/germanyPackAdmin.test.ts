import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { GERMANY_POSTAL_RIGHTS } from "@/lib/brokers/requirements";
import { germanyPackOperationFeedback } from "@/lib/catalogue/packs/germanyResult";
import { operateGermanyCataloguePack } from "@/lib/db/repositories/cataloguePacks";
import { GERMANY_BROKER_PILOT } from "@/prisma/seeds/data/germany-brokers";
import { backfillBrokerRoutes } from "@/scripts/backfill-broker-routes";
import { seedLegalRules } from "@/prisma/seeds/legalRules";
import { seedJurisdictions } from "@/prisma/seeds/jurisdictions";
import { systemActor } from "@/lib/permissions/actor";
import { testActor } from "../../helpers/actor";
import { testPrisma, waitForBlockedTransaction } from "../../helpers/db";
import { workflowFixture } from "../../helpers/workflow";

async function maintainer() {
  const user = await testPrisma.user.create({
    data: { email: `${randomUUID()}@example.org`, role: "MAINTAINER" },
  });
  return testActor(user.id, "MAINTAINER");
}

async function eligiblePreview(
  actor: Awaited<ReturnType<typeof maintainer>>,
  pack: "germany" | "germany-postal-rights"
) {
  const operation = await operateGermanyCataloguePack(actor, { intent: "preview", pack });
  if (operation.result.status !== "eligible" || !operation.result.preview)
    throw new Error(`Expected an eligible ${pack} preview`);
  return operation.result;
}

describe("Germany catalogue pack admin operations", () => {
  it.each(["demotion", "suspension", "system"] as const)(
    "refuses web apply after %s without catalogue or audit writes",
    async (change) => {
      await seedJurisdictions(testPrisma, ["DE"]);
      const actor = await maintainer();
      const plan = await eligiblePreview(actor, "germany");
      if (change !== "system")
        await testPrisma.user.update({
          where: { id: actor.userId },
          data: change === "demotion" ? { role: "USER" } : { status: "SUSPENDED" },
        });
      await expect(
        operateGermanyCataloguePack(
          change === "system" ? systemActor("invalid-web") : actor,
          {
            intent: "apply",
            pack: "germany",
            preview: plan.preview,
          }
        )
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(await testPrisma.broker.count()).toBe(0);
      expect(await testPrisma.requestTemplate.count()).toBe(0);
      expect(await testPrisma.auditLog.count()).toBe(0);
    }
  );

  it("waits for a concurrent account edit and uses the committed role", async () => {
    await seedJurisdictions(testPrisma, ["DE"]);
    const actor = await maintainer();
    const { preview } = await eligiblePreview(actor, "germany-postal-rights");
    let operation: Promise<unknown> | undefined;
    await testPrisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: actor.userId }, data: { role: "USER" } });
      operation = operateGermanyCataloguePack(actor, {
        intent: "apply",
        pack: "germany-postal-rights",
        preview,
      }).catch((error: unknown) => error);
      await waitForBlockedTransaction(tx);
    });
    expect(await operation).toMatchObject({ code: "FORBIDDEN" });
    expect(await testPrisma.broker.count()).toBe(0);
    expect(await testPrisma.requestTemplate.count()).toBe(0);
    expect(await testPrisma.auditLog.count()).toBe(0);
  });

  it("attributes both publication and broker writes and reports the separate backfill", async () => {
    await seedJurisdictions(testPrisma);
    await seedLegalRules(testPrisma);
    const actor = await maintainer();
    const pack = "germany";
    const { preview } = await eligiblePreview(actor, pack);
    const applied = await operateGermanyCataloguePack(actor, {
      intent: "apply",
      pack,
      preview,
    });
    const audit = await testPrisma.auditLog.findMany();
    expect(audit).toHaveLength(GERMANY_BROKER_PILOT.length + 1);
    expect(audit.every((row) => row.actorUserId === actor.userId)).toBe(true);
    expect(audit.map((row) => row.action)).toContain("admin.template_created");
    expect(applied.result.backfill?.status).toBe("pending");
    const check = () => operateGermanyCataloguePack(actor, { intent: "preview", pack });
    expect((await check()).result).toMatchObject({
      status: "no-changes",
      backfill: {
        status: "pending",
        previewCommand: "npx tsx scripts/backfill-broker-routes.ts",
      },
    });
    expect(await testPrisma.brokerRequestRoute.count()).toBe(0);
    await backfillBrokerRoutes(testPrisma, { apply: true });
    expect((await check()).result.backfill?.status).toBe("complete");
  });

  it("previews and applies inactive routes through the existing importer, then repeats cleanly", async () => {
    await workflowFixture({ brokerCount: 0 });
    const actor = await maintainer();
    const preview = await eligiblePreview(actor, "germany");
    const slugs = GERMANY_BROKER_PILOT.map(({ slug }) => slug);
    expect(preview.create).toHaveLength(slugs.length);
    expect(preview.create).toEqual(expect.arrayContaining(slugs));

    const applied = await operateGermanyCataloguePack(actor, {
      intent: "apply",
      pack: "germany",
      preview: preview.preview!,
    });
    expect(applied.result.status).toBe("applied");
    expect(applied.result.create).toEqual(expect.arrayContaining(slugs));
    const installed = await testPrisma.broker.findMany({
      where: { slug: { in: slugs } },
    });
    expect(installed).toHaveLength(slugs.length);
    for (const broker of installed) {
      expect(broker).toMatchObject({
        isActive: false,
        isDemoData: false,
        productionSendingEnabled: false,
      });
    }

    const auditCount = await testPrisma.auditLog.count();
    const repeated = await operateGermanyCataloguePack(actor, {
      intent: "apply",
      pack: "germany",
      preview: preview.preview!,
    });
    expect(repeated.result.status).toBe("no-changes");
    expect(await testPrisma.auditLog.count()).toBe(auditCount);
    expect(await testPrisma.outboundEmail.count()).toBe(0);
    expect(await testPrisma.backgroundJob.count()).toBe(0);
  });

  it("rejects a stale preview and preserves an occupied archived broker on a fresh apply", async () => {
    await workflowFixture({ brokerCount: 0 });
    const actor = await maintainer();
    const stalePreview = await eligiblePreview(actor, "germany");
    const slug = "deutsche-post-direkt";
    const custom = await testPrisma.broker.create({
      data: {
        slug,
        legalName: "Synthetic operator entry",
        category: "MARKETING_LIST_PROVIDER",
        isActive: false,
        deletedAt: new Date(),
      },
    });

    const stale = await operateGermanyCataloguePack(actor, {
      intent: "apply",
      pack: "germany",
      preview: stalePreview.preview!,
    });
    expect(stale.result.status).toBe("stale");
    expect(await testPrisma.broker.count()).toBe(1);

    const fresh = await eligiblePreview(actor, "germany");
    expect(fresh.preserve).toContain(slug);
    const before = await testPrisma.broker.findUniqueOrThrow({
      where: { id: custom.id },
    });
    const applied = await operateGermanyCataloguePack(actor, {
      intent: "apply",
      pack: "germany",
      preview: fresh.preview!,
    });
    expect(applied.result.status).toBe("applied");
    expect(applied.result.preserve).toContain(slug);
    expect(
      await testPrisma.broker.findUniqueOrThrow({ where: { id: custom.id } })
    ).toEqual(before);
  });

  it("enforces curation permissions and rejects LiveRamp, core, and unknown pack commands", async () => {
    await expect(
      operateGermanyCataloguePack(testActor("ordinary-user", "USER"), {
        intent: "preview",
        pack: "germany",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const actor = await maintainer();
    for (const pack of ["liveramp", "core", "unknown"]) {
      await expect(
        operateGermanyCataloguePack(actor, { intent: "preview", pack })
      ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    }
    expect(await testPrisma.broker.count()).toBe(0);
  });

  it("surfaces blocked template outcomes instead of reporting an unqualified success", async () => {
    await workflowFixture({ brokerCount: 0 });
    const actor = await maintainer();
    const key = GERMANY_POSTAL_RIGHTS.erasure.templateKey;
    await testPrisma.requestTemplate.create({
      data: {
        key,
        name: "Retired operator letter",
        requestType: "DELETION",
        channel: "POSTAL",
        isActive: false,
      },
    });

    const preview = await eligiblePreview(actor, "germany-postal-rights");
    expect(preview.templates).toContainEqual({
      key,
      outcome: "blocked",
      reason: expect.stringContaining("occupied"),
    });
    expect(germanyPackOperationFeedback("preview", preview).status).toBe("preview");

    const applied = await operateGermanyCataloguePack(actor, {
      intent: "apply",
      pack: "germany-postal-rights",
      preview: preview.preview!,
    });
    expect(applied.result.status).toBe("applied");
    expect(applied.result.templates).toContainEqual({
      key,
      outcome: "blocked",
      reason: expect.stringContaining("occupied"),
    });
    const feedback = germanyPackOperationFeedback("apply", applied.result);
    expect(feedback.status).toBe("error");
    expect(feedback.message).toContain("applied");
    expect(feedback.message).toContain("blocked");
  });
});
