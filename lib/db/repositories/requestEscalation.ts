import { AppError, NotFoundError } from "@/lib/core/errors";
import { prisma, type PrismaTransaction } from "@/lib/db/client";
import type { ActorContext } from "@/lib/permissions/actor";
import { requirePermission } from "@/lib/permissions/policy";
import { canPrepareEscalation } from "@/lib/requests/escalationEligibility";
import { canTransition } from "@/lib/requests/stateMachine";
import { parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";
import {
  assertCurrentProfileConsent,
  loadRequestForDecision,
  lockRequestForDecision,
} from "./requestDecision";
import { appendRequestEventInTx, applyRequestStatusInTx } from "./requests";

/** Read the decision, not a later informational receipt with the same status.
 * Requests are locked by the caller, and the event chain has strictly increasing timestamps. */
export function lastEscalationDecisionInTx(tx: PrismaTransaction, requestId: string) {
  return tx.removalRequestEvent.findFirst({
    where: {
      removalRequestId: requestId,
      toStatus: "ESCALATION_RECOMMENDED",
      OR: [
        { type: "STATUS_CHANGE" },
        {
          type: "NOTE",
          actorType: "USER",
          payload: { path: ["escalationPrepared"], equals: true },
        },
      ],
    },
    orderBy: { createdAt: "desc" },
    select: { actorType: true, fromStatus: true },
  });
}

export async function prepareEscalationRecord(actor: ActorContext, rawId: string) {
  const id = parseWithSchema(entityIdSchema, rawId);
  return prisma.$transaction(async (tx) => {
    const request = await loadRequestForDecision(tx, actor, id, "request:update");
    assertCurrentProfileConsent(request.profile);
    if (!canPrepareEscalation(request))
      throw new AppError({
        code: "CONFLICT",
        message:
          "Record a rejection, partial completion or an overdue submitted request before preparing escalation guidance.",
      });
    if (
      await tx.outboundEmail.count({
        where: {
          removalRequestId: id,
          dispatchState: { in: ["DISPATCHING", "AMBIGUOUS", "RECONCILIATION_REQUIRED"] },
        },
      })
    )
      throw new AppError({
        code: "CONFLICT",
        message: "Resolve the delivery outcome before preparing an escalation summary.",
      });
    if (request.status === "ESCALATION_RECOMMENDED") {
      // A stale but valid form can explicitly adopt a watcher's recommendation.
      // Keep that decision across later receipt corrections; retries remain idempotent.
      if ((await lastEscalationDecisionInTx(tx, id))?.actorType === "SYSTEM")
        await appendRequestEventInTx(tx, {
          removalRequestId: id,
          type: "NOTE",
          fromStatus: request.status,
          toStatus: request.status,
          actorType: "USER",
          actorUserId: actor.userId,
          message:
            "The account holder prepared the recommended escalation summary. No complaint was filed.",
          payload: { escalationPrepared: true },
        });
      return { requestId: id };
    }
    let from = request.status;
    if (!canTransition(from, "ESCALATION_RECOMMENDED", "USER")) {
      await applyRequestStatusInTx(tx, {
        requestId: id,
        from,
        to: "NO_RESPONSE",
        actor: "SYSTEM",
        actorUserId: null,
        message:
          "The recorded response date passed without a confirmed outcome. This can be an estimate; it is not a finding of a legal violation.",
      });
      from = "NO_RESPONSE";
    }
    await applyRequestStatusInTx(tx, {
      requestId: id,
      from,
      to: "ESCALATION_RECOMMENDED",
      actor: "USER",
      actorUserId: actor.userId,
      message:
        "The account holder prepared an escalation summary. No authority has been contacted and no complaint has been filed by Brokermogger.",
      cancelPendingJobTypes: ["PREPARE_FOLLOW_UP", "RECHECK_REMINDER", "SEND_REQUEST"],
    });
    await tx.removalRequest.update({
      where: { id },
      data: {
        nextFollowUpAt: null,
        approvedSnapshotId: null,
        approvedEnvelopeHash: null,
        approvalConsentRecordId: null,
      },
    });
    return { requestId: id };
  });
}

/** Owner-only, minimized preparation data. No identifier, letter or reply plaintext. */
export async function getEscalationSummary(actor: ActorContext, rawId: string) {
  const id = parseWithSchema(entityIdSchema, rawId);
  return prisma.$transaction(async (tx) => {
    const ref = await lockRequestForDecision(tx, actor, id, "request:update");
    requirePermission(actor, "evidence:download", { ownerUserId: ref.userId });
    const request = await tx.removalRequest.findFirst({
      where: {
        id,
        userId: ref.userId,
        deletedAt: null,
        profile: { deletedAt: null, ownerUserId: ref.userId },
      },
      select: {
        id: true,
        userId: true,
        status: true,
        externalReference: true,
        requestType: true,
        legalBasisText: true,
        deadlineAt: true,
        deadlineOn: true,
        deadlineIsEstimate: true,
        deadlineNote: true,
        deadlineBasis: true,
        deadlineAnchorOn: true,
        sentAt: true,
        legalRuleVersionId: true,
        broker: { select: { legalName: true } },
      },
    });
    if (!request) throw new NotFoundError();
    if (request.status !== "ESCALATION_RECOMMENDED")
      throw new AppError({
        code: "CONFLICT",
        message: "Prepare the escalation summary from the request first.",
      });
    const rule = request.legalRuleVersionId
      ? await tx.legalRuleVersion.findUnique({
          where: { id: request.legalRuleVersionId },
          select: {
            version: true,
            sourceUrl: true,
            sourceTitle: true,
            escalationAuthority: true,
            escalationPath: true,
            escalationUrl: true,
            confidence: true,
            requiresLegalReview: true,
            lastReviewedAt: true,
          },
        })
      : null;
    const originalStatus = await tx.removalRequestEvent.findFirst({
      where: {
        removalRequestId: id,
        type: "STATUS_CHANGE",
        toStatus: "ESCALATION_RECOMMENDED",
      },
      orderBy: { createdAt: "desc" },
      select: { fromStatus: true },
    });
    const replies = await tx.brokerResponse.groupBy({
      by: ["classification"],
      where: {
        removalRequestId: id,
        userId: ref.userId,
        deletedAt: null,
        confirmedAt: { not: null },
      },
      _count: { _all: true },
    });
    const submissions = await tx.manualSubmission.aggregate({
      where: { removalRequestId: id },
      _count: { _all: true },
      _min: { submittedOn: true, receivedOn: true },
      _max: { submittedOn: true },
    });
    const snapshots = await tx.requestSnapshot.count({
      where: { removalRequestId: id, erasedAt: null },
    });
    const files = await tx.evidenceFile.count({
      where: {
        removalRequestId: id,
        deletedAt: null,
        storageState: "READY",
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    });
    const realEmails = await tx.outboundEmail.count({
      where: { removalRequestId: id, dispatchState: "ACCEPTED", provider: "RESEND" },
    });
    const simulatedEmails = await tx.outboundEmail.count({
      where: {
        removalRequestId: id,
        dispatchState: "ACCEPTED",
        provider: { in: ["MOCK", "SANDBOX"] },
      },
    });
    return {
      requestId: id,
      reference: request.externalReference,
      brokerName: request.broker.legalName,
      requestType: request.requestType,
      previousStatus: originalStatus?.fromStatus ?? null,
      legalBasis: request.legalBasisText,
      deadlineAt: request.deadlineAt,
      deadlineOn: request.deadlineOn,
      deadlineIsEstimate: request.deadlineIsEstimate,
      deadlineNote: request.deadlineNote,
      sentAt: request.sentAt,
      rule,
      replies: replies.map((row) => ({
        classification: row.classification,
        count: row._count._all,
      })),
      manualSubmissionCount: submissions._count._all,
      firstManualSubmission: submissions._min.submittedOn,
      lastManualSubmission: submissions._max.submittedOn,
      recordedReceipt:
        request.deadlineBasis === "RECORDED_RECEIPT" ? request.deadlineAnchorOn : null,
      snapshotCount: snapshots,
      evidenceCount: files,
      realAcceptedEmails: realEmails,
      simulatedEmails,
    };
  });
}
