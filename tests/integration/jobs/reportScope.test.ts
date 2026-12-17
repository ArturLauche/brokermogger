import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { loadAccountExportPage } from "@/lib/db/repositories/accountExportData";
import { claimDueJobs } from "@/lib/db/repositories/jobs";
import {
  beginReportGeneration,
  loadReportPage,
} from "@/lib/db/repositories/reportGeneration";
import { getOwnedReport } from "@/lib/db/repositories/reports";
import type { ClaimedJob } from "@/lib/jobs/types";
import { changeReportJob, listReports, requestReport } from "@/lib/reports/service";
import { testPrisma as db } from "../../helpers/db";
import { workflowProfileFixture } from "../../helpers/workflow";

async function queued() {
  const { actor, profile, user } = await workflowProfileFixture();
  const report = await requestReport(actor, {
    profileId: profile.id,
    dateFrom: "2026-01-01",
    dateTo: "2026-12-31",
    format: "JSON",
    submissionKey: randomUUID(),
  });
  const row = await db.report.findUniqueOrThrow({ where: { id: report.id } });
  return { actor, profile, user, id: report.id, jobId: row.jobId! };
}

it.each(["PENDING", "RETRYABLE"] as const)(
  "rebinds a detached %s operation without replacing or cancelling it",
  async (status) => {
    const owner = await queued();
    await db.report.update({
      where: { id: owner.id },
      data: { jobId: null, status: "FAILED" },
    });
    await db.backgroundJob.update({
      where: { id: owner.jobId },
      data: { status, attemptCount: 1 },
    });
    expect((await getOwnedReport(owner.actor, owner.id)).job).toBeNull();
    await changeReportJob(owner.actor, { id: owner.id, operation: "retry" });
    const report = await getOwnedReport(owner.actor, owner.id);
    expect(report).toMatchObject({ status: "PENDING", job: { status, attemptCount: 1 } });
    const [job] = (await claimDueJobs(
      "reattached",
      1
    )) as ClaimedJob<"GENERATE_REPORT">[];
    expect(job?.id).toBe(owner.jobId);
    expect(await beginReportGeneration(job!)).toMatchObject({ id: owner.id });
  }
);

it("never restores the authority of an already claimed detached job", async () => {
  const owner = await queued();
  const [job] = (await claimDueJobs("claimed", 1)) as ClaimedJob<"GENERATE_REPORT">[];
  await db.report.update({ where: { id: owner.id }, data: { jobId: null } });
  await expect(
    changeReportJob(owner.actor, { id: owner.id, operation: "retry" })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(await beginReportGeneration(job!)).toBeNull();
  expect((await getOwnedReport(owner.actor, owner.id)).job).toBeNull();
});

it.each(["key", "payload", "both"])(
  "excludes a crossed same-owner job with a mismatched %s before returning a page",
  async (field) => {
    const owner = await queued();
    const other = await requestReport(owner.actor, {
      profileId: owner.profile.id,
      dateFrom: "2026-01-01",
      dateTo: "2026-12-31",
      format: "JSON",
      submissionKey: randomUUID(),
    });
    const linked = await db.report.findUniqueOrThrow({ where: { id: other.id } });
    await db.report.update({ where: { id: other.id }, data: { jobId: null } });
    if (field === "both")
      await db.report.update({ where: { id: owner.id }, data: { jobId: linked.jobId } });
    else
      await db.backgroundJob.update({
        where: { id: owner.jobId },
        data:
          field === "key"
            ? { idempotencyKey: "report:" + randomUUID() }
            : { payloadJson: { reportId: other.id } },
      });
    expect(
      (await listReports(owner.actor, { limit: 1 })).items.map((row) => row.id)
    ).toEqual([other.id]);
    expect((await listReports(owner.actor, { filter: "working" })).items).toEqual([]);
    await expect(getOwnedReport(owner.actor, owner.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      changeReportJob(owner.actor, { id: owner.id, operation: "cancel" })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  }
);

it.each(["detached", "removed"])(
  "recovers a legacy report with a %s job",
  async (state) => {
    const owner = await queued();
    await changeReportJob(owner.actor, { id: owner.id, operation: "cancel" });
    if (state === "removed") {
      await db.backgroundJob.delete({ where: { id: owner.jobId } });
    } else {
      await db.report.update({ where: { id: owner.id }, data: { jobId: null } });
    }
    await changeReportJob(owner.actor, { id: owner.id, operation: "retry" });
    const report = await getOwnedReport(owner.actor, owner.id);
    expect(report).toMatchObject({ status: "PENDING", job: { status: "PENDING" } });
    const jobs = await db.backgroundJob.findMany({
      where: { idempotencyKey: `report:${owner.id}` },
      select: { id: true, relatedUserId: true },
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.relatedUserId).toBe(owner.user.id);
    if (state === "detached") expect(jobs[0]?.id).toBe(owner.jobId);
  }
);

it("keeps a report with an inconsistent imported profile out of reads, jobs and exports", async () => {
  const owner = await queued();
  const other = await workflowProfileFixture();
  const [job] = (await claimDueJobs(
    "report-scope",
    1
  )) as ClaimedJob<"GENERATE_REPORT">[];
  expect(await beginReportGeneration(job!)).toMatchObject({ id: owner.id });
  await db.report.update({
    where: { id: owner.id },
    data: { profileId: other.profile.id },
  });
  expect.soft((await listReports(owner.actor)).items).toHaveLength(0);
  await expect
    .soft(getOwnedReport(owner.actor, owner.id))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  const exported = await loadAccountExportPage(owner.actor, {
    userId: owner.user.id,
    mode: "MASKED",
    section: "reports",
    cutoff: new Date(),
  });
  expect.soft(exported).toHaveLength(0);
  expect.soft(await loadReportPage(job!)).toBeNull();
  await expect
    .soft(changeReportJob(owner.actor, { id: owner.id, operation: "cancel" }))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  expect
    .soft(await db.backgroundJob.findUnique({ where: { id: owner.jobId } }))
    .toMatchObject({ status: "RUNNING" });
});

it("never displays or cancels another report’s linked job", async () => {
  const owner = await queued();
  const other = await queued();
  await db.report.update({ where: { id: other.id }, data: { jobId: null } });
  await db.report.update({ where: { id: owner.id }, data: { jobId: other.jobId } });
  expect.soft((await listReports(owner.actor)).items).toHaveLength(0);
  await expect
    .soft(changeReportJob(owner.actor, { id: owner.id, operation: "cancel" }))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  expect
    .soft(await db.backgroundJob.findUnique({ where: { id: other.jobId } }))
    .toMatchObject({ status: "PENDING" });
});

it.each([true, false])(
  "does not revive an unrelated job through a retry key (detached %s)",
  async (detached) => {
    const owner = await queued();
    const other = await queued();
    await changeReportJob(owner.actor, { id: owner.id, operation: "cancel" });
    await changeReportJob(other.actor, { id: other.id, operation: "cancel" });
    if (detached)
      await db.report.update({ where: { id: other.id }, data: { jobId: null } });
    await db.backgroundJob.update({
      where: { id: owner.jobId },
      data: { idempotencyKey: randomUUID() },
    });
    await db.backgroundJob.update({
      where: { id: other.jobId },
      data: { idempotencyKey: `report:${owner.id}` },
    });
    await expect
      .soft(changeReportJob(owner.actor, { id: owner.id, operation: "retry" }))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
    expect
      .soft(await db.backgroundJob.findUnique({ where: { id: other.jobId } }))
      .toMatchObject({ status: "CANCELLED" });
  }
);

it("does not treat another account's file as the result of a report", async () => {
  const owner = await queued();
  const other = await workflowProfileFixture();
  const file = await db.evidenceFile.create({
    data: {
      userId: other.user.id,
      profileId: other.profile.id,
      kind: "REPORT",
      storageKey: randomUUID(),
      storageBackend: "memory",
      contentType: "application/json",
      byteSize: 1,
      checksumSha256: "0".repeat(64),
    },
  });
  await db.report.update({
    where: { id: owner.id },
    data: { status: "READY", evidenceFileId: file.id },
  });
  const list = await listReports(owner.actor);
  expect.soft(list.items[0]?.evidenceFile ?? null).toBeNull();
  await expect
    .soft(getOwnedReport(owner.actor, owner.id))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
});
