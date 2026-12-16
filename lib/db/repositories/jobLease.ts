import type { BackgroundJob, JobType } from "@prisma/client";
import type { PrismaTransaction } from "@/lib/db/client";
import type { JobLease } from "@/lib/jobs/types";

type LockedJob = Pick<
  BackgroundJob,
  "relatedUserId" | "relatedRequestId" | "idempotencyKey" | "payloadJson"
> & { checkedAt: Date };

/**
 * Lock before reading the clock. NOW() is the start of the transaction and
 * can predate a wait on the account or the job itself. Use the same database
 * clock as the queue for the handler's time checks.
 */
export async function lockJobLeaseInTx(
  tx: PrismaTransaction,
  job: JobLease,
  type: JobType,
  payload: Record<string, string | number | boolean>
) {
  const [lease] = await tx.$queryRaw<LockedJob[]>`
    WITH locked AS MATERIALIZED (
      SELECT "lockExpiresAt", "relatedUserId", "relatedRequestId", "idempotencyKey", "payloadJson"
      FROM "BackgroundJob"
      WHERE id = ${job.id} AND "leaseToken" = ${job.leaseToken}
        AND type::text = ${type} AND "payloadJson" @> ${JSON.stringify(payload)}::jsonb
        AND status = 'RUNNING'
      FOR UPDATE
    )
    SELECT "relatedUserId", "relatedRequestId", "idempotencyKey", "payloadJson",
           clock_timestamp() AS "checkedAt"
    FROM locked
    WHERE "lockExpiresAt" > clock_timestamp()
  `;
  return lease ?? null;
}
