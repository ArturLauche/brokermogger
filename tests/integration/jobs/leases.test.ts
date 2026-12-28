import { systemActor } from "@/lib/permissions/actor";
import { describe, expect, it, vi } from "vitest";

import { cancelJobRow, retryJobRow } from "@/lib/db/repositories/admin";
import {
  claimDueJobs,
  expireStaleLocks,
  heartbeatJob,
  insertJob,
  markJobCompleted,
  markJobRetryable,
} from "@/lib/db/repositories/jobs";
import { runClaimedJob } from "@/lib/jobs/queue";
import { testPrisma, waitForBlockedTransaction } from "../../helpers/db";

const reviewJob = (id: string) =>
  testPrisma.backgroundJob.findUniqueOrThrow({ where: { id } });

async function queued(key = "lease-test") {
  return insertJob({
    type: "RETENTION_SWEEP",
    payload: { dryRun: true },
    idempotencyKey: key,
  });
}

describe("fenced job leases", () => {
  it("does not claim future jobs or charge an attempt before they are due", async () => {
    const job = await insertJob({
      type: "RETENTION_SWEEP",
      payload: { dryRun: true },
      idempotencyKey: "synthetic-future-claim",
      runAt: new Date(Date.now() + 60_000),
    });
    expect(await claimDueJobs("early-worker", 1)).toEqual([]);
    expect(
      await testPrisma.backgroundJob.findUniqueOrThrow({ where: { id: job.id } })
    ).toMatchObject({
      status: "PENDING",
      attemptCount: 0,
      leaseToken: null,
    });
    await testPrisma.$executeRaw`UPDATE "BackgroundJob" SET "runAt" = NOW() - INTERVAL '1 minute' WHERE "id" = ${job.id}`;
    expect((await claimDueJobs("due-worker", 1))[0]?.id).toBe(job.id);
  });
  it("marks an exhausted requested retry failed so an operator can recover it", async () => {
    await insertJob({
      type: "RETENTION_SWEEP",
      payload: { dryRun: true },
      idempotencyKey: "exhausted",
      maxAttempts: 1,
    });
    const [job] = await claimDueJobs("worker", 1);
    await runClaimedJob(job!, {
      RETENTION_SWEEP: async () => ({
        message: "Waiting for a receipt.",
        retryAfterSeconds: 60,
      }),
    });
    expect(
      await testPrisma.backgroundJob.findUniqueOrThrow({ where: { id: job!.id } })
    ).toMatchObject({ status: "FAILED", attemptCount: 1, leaseToken: null });
    await retryJobRow(systemActor("lease-test"), job!.id, await reviewJob(job!.id));
    expect((await claimDueJobs("recovered", 1))[0]?.id).toBe(job!.id);
  });
  it("gives concurrent workers distinct jobs", async () => {
    await queued("one");
    await queued("two");
    const claimed = (
      await Promise.all([claimDueJobs("first", 2), claimDueJobs("second", 2)])
    ).flat();
    expect(claimed).toHaveLength(2);
    expect(new Set(claimed.map((row) => row.id)).size).toBe(2);
    expect(new Set(claimed.map((row) => row.leaseToken)).size).toBe(2);
  });

  it("rejects completion, retry and renewal from a worker whose lease was replaced", async () => {
    await queued();
    const [old] = await claimDueJobs("old", 1);
    await testPrisma.backgroundJob.update({
      where: { id: old!.id },
      data: { lockExpiresAt: new Date(0) },
    });
    const [current] = await claimDueJobs("new", 1);
    expect(current!.leaseToken).not.toBe(old!.leaseToken);
    expect(await heartbeatJob(old!)).toBe(false);
    expect(await markJobCompleted(old!, { message: "stale" }, 1)).toBe(false);
    expect(
      await markJobRetryable({
        job: old!,
        attemptCount: 1,
        errorMessage: "stale",
        runAt: new Date(),
        durationMs: 1,
      })
    ).toBe(false);
    expect(await markJobCompleted(current!, { message: "current" }, 1)).toBe(true);
    const logs = await testPrisma.backgroundJobLog.findMany();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ message: "current", attempt: 2 });
  });

  it("does not overwrite cancellation after an in-flight handler returns", async () => {
    await queued();
    const [job] = await claimDueJobs("worker", 1);
    await runClaimedJob(job!, {
      RETENTION_SWEEP: async () => {
        const review = await reviewJob(job!.id);
        expect(await heartbeatJob(job!)).toBe(true);
        await cancelJobRow(systemActor("lease-test"), job!.id, review);
        return { message: "finished too late" };
      },
    });
    expect(
      (await testPrisma.backgroundJob.findUniqueOrThrow({ where: { id: job!.id } }))
        .status
    ).toBe("CANCELLED");
    expect(await testPrisma.backgroundJobLog.count()).toBe(0);
    await expect(
      retryJobRow(systemActor("lease-test"), job!.id, await reviewJob(job!.id))
    ).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it.each(["renewal", "completion"])(
    "rejects %s if the lease expires while waiting on the job row",
    async (operation) => {
      await queued();
      const [job] = await claimDueJobs("worker", 1);
      let result!: Promise<boolean>;
      await testPrisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT 1 FROM "BackgroundJob" WHERE id = ${job!.id} FOR UPDATE`;
        result =
          operation === "renewal"
            ? heartbeatJob(job!)
            : markJobCompleted(job!, { message: "late" }, 1);
        await waitForBlockedTransaction(tx);
        // TIMESTAMP(3) rounds the sampled clock to milliseconds. Keep the
        // row locked until the database confirms its stored expiry has passed.
        await tx.$executeRaw`UPDATE "BackgroundJob" SET "lockExpiresAt" = clock_timestamp() + INTERVAL '2 milliseconds' WHERE id = ${job!.id}`;
        await vi.waitFor(
          async () => {
            const [row] = await tx.$queryRaw<{ expired: boolean }[]>`
              SELECT "lockExpiresAt" <= clock_timestamp() AS expired
              FROM "BackgroundJob" WHERE id = ${job!.id}
            `;
            expect(row?.expired).toBe(true);
          },
          { timeout: 1_000 }
        );
      });
      expect(await result).toBe(false);
      expect(await testPrisma.backgroundJobLog.count({ where: { jobId: job!.id } })).toBe(
        0
      );
      const [next] = await claimDueJobs("replacement", 1);
      expect(next?.id).toBe(job!.id);
      expect(next?.leaseToken).not.toBe(job!.leaseToken);
    }
  );

  it("does not expire a renewed lease or revive an expired one", async () => {
    await queued();
    const [job] = await claimDueJobs("worker", 1);
    expect(await heartbeatJob(job!)).toBe(true);
    expect(await expireStaleLocks()).toBe(0);
    await testPrisma.backgroundJob.update({
      where: { id: job!.id },
      data: { lockExpiresAt: new Date(0), attemptCount: 3 },
    });
    expect(await heartbeatJob(job!)).toBe(false);
    expect(await expireStaleLocks()).toBe(1);
    const failed = await testPrisma.backgroundJob.findUniqueOrThrow({
      where: { id: job!.id },
    });
    expect(failed).toMatchObject({ status: "FAILED", leaseToken: null });
    await retryJobRow(systemActor("lease-test"), job!.id, failed);
    expect((await claimDueJobs("new", 1))[0]!.attemptCount).toBe(1);
  });

  it("records generic errors without copying exception messages into the database", async () => {
    await queued();
    const [job] = await claimDueJobs("worker", 1);
    await runClaimedJob(job!, {
      RETENTION_SWEEP: async () => {
        throw new Error("private@example.org SQL parameter");
      },
    });
    const rows = await testPrisma.backgroundJob.findMany({ include: { logs: true } });
    expect(JSON.stringify(rows)).not.toContain("private@example.org");
    expect(rows[0]!.status).toBe("RETRYABLE");
  });
});
