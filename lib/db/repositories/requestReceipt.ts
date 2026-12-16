import { AppError, NotFoundError } from "@/lib/core/errors";
import { prisma, type PrismaTransaction } from "@/lib/db/client";
import { dateInTimeZone, formatIsoDate } from "@/lib/format/datetime";
import type { ActorContext } from "@/lib/permissions/actor";
import { requirePermission } from "@/lib/permissions/policy";
import type { RequestReceiptCommand } from "@/lib/requests/receipt";
import { dismissNotificationsInTx } from "./notifications";
import { supersededRequestWorkWhere } from "./requestCancellation";
import { loadRequestForDecision } from "./requestDecision";
import {
  calculateResponseTargetInTx,
  originalManualSubmission,
  type SubmissionReference,
} from "./responseTargets";
import { appendRequestEventInTx, applyRequestStatusInTx } from "./requests";
import { readFollowUpWork } from "@/lib/requests/followUpWork";

async function originalSubmission(
  tx: PrismaTransaction,
  request: SubmissionReference & { deadlineTimezone: string | null },
  timeZone: string
) {
  const snapshotId = request.deadlineSnapshotId;
  const manual = await originalManualSubmission(tx, request);
  const email = await tx.outboundEmail.findFirst({
    where: {
      removalRequestId: request.id,
      userId: request.userId,
      provider: "RESEND",
      dispatchState: "ACCEPTED",
      sentAt: { not: null },
      snapshotId: snapshotId ? snapshotId : { not: null },
    },
    orderBy: [{ sentAt: "asc" }, { id: "asc" }],
    select: { snapshotId: true, sentAt: true },
  });
  if (manual && (!email?.sentAt || manual.submittedOn <= email.sentAt))
    return {
      snapshotId: manual.snapshotId,
      submittedOn: formatIsoDate(manual.submittedOn),
    };
  if (email?.snapshotId && email.sentAt)
    return {
      snapshotId: email.snapshotId,
      submittedOn: dateInTimeZone(email.sentAt, request.deadlineTimezone ?? timeZone),
    };
  return null;
}

/** A receipt correction is available only for an actual initial submission owned by this account. */
export async function getRequestReceiptContext(actor: ActorContext, requestId: string) {
  requirePermission(actor, "request:recordOutcome", { ownerUserId: actor.userId });
  return prisma.$transaction(async (tx) => {
    const request = await tx.removalRequest.findFirst({
      where: {
        id: requestId,
        userId: actor.userId,
        deletedAt: null,
        user: { status: "ACTIVE", deletionRequestedAt: null },
      },
      select: {
        id: true,
        userId: true,
        deadlineSnapshotId: true,
        deadlineTimezone: true,
        user: { select: { timezone: true } },
      },
    });
    if (!request) throw new NotFoundError();
    return originalSubmission(tx, request, request.user.timezone);
  });
}

export async function persistRequestReceipt(
  actor: ActorContext,
  input: RequestReceiptCommand
) {
  return prisma.$transaction(async (tx) => {
    const request = await loadRequestForDecision(
      tx,
      actor,
      input.requestId,
      "request:recordOutcome"
    );
    if (
      input.previousBasis !== request.deadlineBasis ||
      input.previousAnchorOn !==
        (request.deadlineAnchorOn ? formatIsoDate(request.deadlineAnchorOn) : null)
    )
      throw new AppError({
        code: "CONFLICT",
        message:
          "The response clock changed. Refresh the request before recording its receipt date.",
      });
    const source = await originalSubmission(tx, request, request.user.timezone);
    if (!source)
      throw new AppError({
        code: "CONFLICT",
        message:
          "Record an actual submission first. A simulated or sandbox email is not a broker receipt.",
      });
    const today = dateInTimeZone(new Date(), request.user.timezone);
    if (input.receivedOn < source.submittedOn || input.receivedOn > today)
      throw new AppError({
        code: "VALIDATION_FAILED",
        message: "Receipt must be between original submission and today.",
        details: {
          fieldErrors: {
            receivedOn: `Choose a date from ${source.submittedOn} to ${today}.`,
          },
        },
      });
    const clock = await calculateResponseTargetInTx(tx, {
      requestId: request.id,
      snapshotId: source.snapshotId,
      receiptOn: input.receivedOn,
      timeZone: request.user.timezone,
    });
    const targetChanged = clock.deadlineAt?.getTime() !== request.deadlineAt?.getTime();
    // A failed or operator-cancelled attempt can still own the next slot.
    // The pinned origin, not the lease status, identifies automatic preparation.
    const preparation = targetChanged
      ? await tx.backgroundJob.findFirst({
          where: {
            idempotencyKey: `follow-up:${request.id}:${request.followUpCount + 1}`,
            type: "PREPARE_FOLLOW_UP",
            relatedUserId: request.userId,
            relatedRequestId: request.id,
          },
          select: { id: true, payloadJson: true },
        })
      : null;
    const work = preparation
      ? readFollowUpWork(preparation.payloadJson, request.id, request.followUpCount + 1)
      : null;
    const obsoleteId = work?.origin === "DEADLINE" ? preparation?.id : null;
    if (targetChanged) {
      // Only the old response target was superseded. The owner's separate
      // reminder and any explicitly requested preparation still apply.
      await dismissNotificationsInTx(tx, {
        userId: request.userId,
        removalRequestId: request.id,
        OR: [
          { type: "DEADLINE_APPROACHING" },
          { type: "RECHECK_RECOMMENDED", dedupeKey: { startsWith: "deadline-handled:" } },
        ],
      });
      await tx.backgroundJob.updateMany({
        where: {
          relatedUserId: request.userId,
          relatedRequestId: request.id,
          AND: supersededRequestWorkWhere,
          OR: [
            ...(obsoleteId ? [{ id: obsoleteId }] : []),
            {
              type: "RECHECK_REMINDER",
              idempotencyKey: {
                in: [
                  `recheck:${request.id}:${request.followUpCount}`,
                  ...(request.deadlineAt
                    ? [
                        `recheck:${request.id}:${request.followUpCount}:${request.deadlineAt.toISOString()}`,
                      ]
                    : []),
                ],
              },
            },
          ],
        },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          lockedAt: null,
          lockedBy: null,
          lockExpiresAt: null,
          leaseToken: null,
          lastError: "The account holder corrected the original response target.",
        },
      });
    }
    let currentStatus = request.status;
    if (
      (obsoleteId && request.status === "FOLLOW_UP_SCHEDULED") ||
      (request.status === "NO_RESPONSE" &&
        (!clock.deadlineAt || clock.deadlineAt > new Date()))
    ) {
      await applyRequestStatusInTx(tx, {
        requestId: request.id,
        from: request.status,
        to: "WAITING_FOR_BROKER",
        actor: "USER",
        actorUserId: actor.userId,
        message:
          "The original receipt date corrected the response target. Obsolete automatic preparation was stopped; any submitted message remains unchanged.",
      });
      currentStatus = "WAITING_FOR_BROKER";
    }
    await tx.removalRequest.update({ where: { id: request.id }, data: clock });
    if (targetChanged)
      await tx.removalRequest.update({
        where: { id: request.id },
        data: {
          deadlineRevision: { increment: 1 },
          deadlineWarningForAt: null,
          deadlineHandledForAt: null,
          deadlineHandledFollowUpCount: null,
          ...(obsoleteId ? { nextFollowUpAt: null } : {}),
        },
      });
    await appendRequestEventInTx(tx, {
      removalRequestId: request.id,
      type: "CORRECTION",
      fromStatus: currentStatus,
      toStatus: currentStatus,
      actorType: "USER",
      actorUserId: actor.userId,
      message:
        "The account holder recorded the original request’s receipt date. Existing messages were preserved; review any dates they mention before approving or submitting them.",
      payload: {
        snapshotId: source.snapshotId,
        receivedOn: input.receivedOn,
        previousAnchorOn: input.previousAnchorOn,
        previousBasis: input.previousBasis,
      },
    });
  });
}
