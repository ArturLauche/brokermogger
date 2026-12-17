import type { JobType, Prisma } from "@prisma/client";
import { CANCELLABLE_STATUSES } from "@/lib/admin/jobCommands";
import type { PrismaTransaction } from "@/lib/db/client";
import { dismissNotificationsInTx } from "./notifications";

// Failed reminders and preparations can be retried by an operator. Retire
// obsolete work even if a future state would permit a fresh request.
export const supersededRequestWorkWhere = {
  OR: [
    { status: { in: [...CANCELLABLE_STATUSES] } },
    { type: { in: ["RECHECK_REMINDER", "PREPARE_FOLLOW_UP"] }, status: "FAILED" },
  ],
} satisfies Prisma.BackgroundJobWhereInput;

/** Caller holds the owner lock. Cancel claimed work without rewriting already accepted delivery. */
export async function cancelRequestWorkInTx(
  tx: PrismaTransaction,
  requestId: string,
  types: readonly JobType[]
) {
  await tx.backgroundJob.updateMany({
    where: {
      relatedRequestId: requestId,
      type: { in: [...types] },
      ...supersededRequestWorkWhere,
    },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
      lastError: "Cancelled because this work no longer applies to the request.",
      lockedAt: null,
      lockedBy: null,
      lockExpiresAt: null,
      leaseToken: null,
    },
  });
  if (types.includes("RECHECK_REMINDER")) {
    await dismissNotificationsInTx(tx, {
      removalRequestId: requestId,
      OR: [
        { type: { in: ["RECHECK_RECOMMENDED", "DEADLINE_APPROACHING"] } },
        { dedupeKey: { startsWith: "follow-up-approval:" } },
      ],
    });
  }
  if (types.includes("SEND_REQUEST")) {
    await tx.outboundEmail.updateMany({
      where: { removalRequestId: requestId, dispatchState: "PREPARED" },
      data: { dispatchState: "CANCELLED", dispatchToken: null },
    });
    await tx.outboundEmail.updateMany({
      where: {
        removalRequestId: requestId,
        dispatchState: { in: ["DISPATCHING", "AMBIGUOUS"] },
      },
      data: {
        dispatchState: "RECONCILIATION_REQUIRED",
        dispatchToken: null,
        lastError:
          "The request changed after dispatch began. The provider may still deliver the message; accepted email cannot be recalled.",
      },
    });
  }
}

/** A confirmed reply can leave delivery status unchanged. It still supersedes old work. */
export async function pauseFollowUpsInTx(
  tx: PrismaTransaction,
  request: { id: string; followUpCount: number; nextFollowUpAt: Date | null }
) {
  await cancelRequestWorkInTx(
    tx,
    request.id,
    request.followUpCount > 0
      ? ["PREPARE_FOLLOW_UP", "RECHECK_REMINDER", "SEND_REQUEST"]
      : ["PREPARE_FOLLOW_UP", "RECHECK_REMINDER"]
  );
  if (request.nextFollowUpAt)
    await tx.removalRequest.update({
      where: { id: request.id },
      data: { nextFollowUpAt: null },
    });
}
