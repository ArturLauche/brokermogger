import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  getExportForDownload,
  listAccountExports,
} from "@/lib/db/repositories/accountExports";
import { deleteAccountExport, requestAccountExport } from "@/lib/exports/service";
import { testPrisma as db } from "../../helpers/db";
import { workflowProfileFixture } from "../../helpers/workflow";

async function queuedCopy() {
  const { actor, user } = await workflowProfileFixture();
  const copy = await requestAccountExport(actor, {
    mode: "MASKED",
    confirmationAccepted: false,
    submissionKey: randomUUID(),
  });
  const { jobId } = await db.accountExport.findUniqueOrThrow({ where: { id: copy.id } });
  return { actor, user, id: copy.id, jobId: jobId! };
}

it("isolates an export with an unrelated job during listing and deletion", async () => {
  const owner = await queuedCopy();
  const other = await queuedCopy();
  await db.accountExport.update({ where: { id: other.id }, data: { jobId: null } });
  await db.accountExport.update({
    where: { id: owner.id },
    data: { jobId: other.jobId },
  });
  const list = await listAccountExports(owner.actor);
  expect.soft(list.items[0]?.job ?? null).toBeNull();
  await deleteAccountExport(owner.actor, owner.id);
  expect
    .soft(await db.backgroundJob.findUnique({ where: { id: other.jobId } }))
    .toMatchObject({ status: "PENDING" });
  expect
    .soft(await db.accountExport.findUnique({ where: { id: owner.id } }))
    .toMatchObject({ deletedAt: expect.any(Date) });
});

it.each(["other account", "different file type"])(
  "keeps an unrelated file outside the export lifecycle (%s)",
  async (reason) => {
    const owner = await queuedCopy();
    const other = await workflowProfileFixture();
    const file = await db.evidenceFile.create({
      data: {
        userId: reason === "other account" ? other.user.id : owner.user.id,
        kind: reason === "other account" ? "ACCOUNT_EXPORT" : "REPORT",
        storageKey: randomUUID(),
        storageBackend: "memory",
        contentType: "application/json",
        byteSize: 1,
        checksumSha256: "0".repeat(64),
      },
    });
    await db.accountExport.update({
      where: { id: owner.id },
      data: {
        status: "READY",
        evidenceFileId: file.id,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const list = await listAccountExports(owner.actor);
    expect.soft(list.items[0]?.evidenceFile ?? null).toBeNull();
    await expect
      .soft(getExportForDownload(owner.actor, owner.id))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
    await deleteAccountExport(owner.actor, owner.id);
    expect
      .soft(await db.evidenceFile.findUnique({ where: { id: file.id } }))
      .toMatchObject({ deletedAt: null, storageState: "READY" });
    expect
      .soft(await db.backgroundJob.count({ where: { type: "PURGE_EVIDENCE" } }))
      .toBe(0);
  }
);
