import { Prisma, type BackgroundJob, type JobType } from "@prisma/client";
import type { PrismaTransaction } from "@/lib/db/client";
import type { JobLease } from "@/lib/jobs/types";

type LockedJob = Pick<
  BackgroundJob,
  "relatedUserId" | "relatedRequestId" | "idempotencyKey" | "payloadJson"
> & { checkedAt: Date };

type PayloadMatch = Record<string, string | number | boolean>;

/**
 * NOW() is the start of the transaction, before any wait for an account or
 * job lock. Lock the matching row first, then sample the database clock once
 * for both expiry and the caller's time checks. The queue only needs the
 * attempt and lease fields. Handlers also bind their operation to the payload.
 */
export function currentJobLeaseSql(
  job: JobLease,
  binding?: { type: JobType; payload: PayloadMatch }
) {
  const details = binding
    ? Prisma.sql`, "relatedUserId", "relatedRequestId", "idempotencyKey", "payloadJson"`
    : Prisma.empty;
  const match = binding
    ? Prisma.sql`AND type::text = ${binding.type} AND "payloadJson" @> ${JSON.stringify(binding.payload)}::jsonb`
    : Prisma.empty;
  return Prisma.sql`
    WITH locked AS MATERIALIZED (
      SELECT id, "attemptCount", "lockExpiresAt" ${details}
      FROM "BackgroundJob"
      WHERE id = ${job.id} AND "leaseToken" = ${job.leaseToken}
        AND status = 'RUNNING' ${match}
      FOR UPDATE
    ), checked AS MATERIALIZED (
      SELECT locked.*, clock_timestamp() AS "checkedAt" FROM locked
    )
    SELECT * FROM checked WHERE "lockExpiresAt" > "checkedAt"
  `;
}

export async function lockJobLeaseInTx(
  tx: PrismaTransaction,
  job: JobLease,
  type: JobType,
  payload: PayloadMatch
) {
  const [lease] = await tx.$queryRaw<LockedJob[]>(
    currentJobLeaseSql(job, { type, payload })
  );
  return lease ?? null;
}
