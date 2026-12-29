import { z } from "zod";
import { confirmedRequestCoverage, requestCoverage } from "@/lib/brokers/coverage";
import { AppError } from "@/lib/core/errors";
import { selectRequestDelivery } from "@/lib/brokers/sendable";
import { assertRenderedDelivery } from "@/lib/requests/rendering";
import { followUpKindSchema, type FollowUpKind } from "@/lib/requests/followUpKind";
import {
  followUpBlocker,
  UNCERTAIN_DISPATCH_STATES,
} from "@/lib/requests/actionAvailability";
import { followUpLimitKey } from "@/lib/requests/reminders";
import { readFollowUpWork } from "@/lib/requests/followUpWork";
import { evaluateManualReview } from "@/lib/requests/manualReview";
import { prisma, type PrismaTransaction } from "@/lib/db/client";
import { parseJobPayload } from "@/lib/jobs/payloads";
import type { JobLease } from "@/lib/jobs/types";
import type { ActorContext } from "@/lib/permissions/actor";
import { parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";
import { lockJobLeaseInTx } from "./jobLease";
import { createNotificationInTx } from "./notifications";
import { assertCurrentProfileConsent, loadRequestForDecision } from "./requestDecision";
import { applyRequestStatusInTx, insertSnapshot, type SnapshotInput } from "./requests";
import { assertCurrentLegalBasisInTx } from "./requestLegalEligibility";

import {
  assertFollowUpCurrentInTx,
  assertLatestOutcomeInTx,
  pendingOutcomeInTx,
  matchesFollowUpJurisdiction,
} from "./followUpGuard";

type Decision = Awaited<ReturnType<typeof loadRequestForDecision>>;
const scheduleSchema = z.object({
  requestId: entityIdSchema,
  maxFollowUps: z.number().int().min(0).max(5),
  kind: followUpKindSchema.optional(),
  expectedSnapshotId: entityIdSchema.optional(),
  expectedOutcomeId: entityIdSchema.nullable(),
});

export async function evaluateRequestManualReviewInTx(
  tx: PrismaTransaction,
  request: Decision,
  delivery: ReturnType<typeof selectRequestDelivery>,
  legalRuleVersionId: string | null,
  hasCustomText = false
) {
  const selectedContact = request.broker.contactMethods.find(
    (method) =>
      !method.deletedAt &&
      method.isActive &&
      method.type === delivery.destinationType &&
      method.value.trim() === (delivery.destinationValue ?? "").trim()
  );
  const selectedContactVerified = Boolean(selectedContact?.isVerified);
  const hasSensitiveIdentifier =
    request.includedIdentifierIds.length > 0 &&
    (await tx.profileIdentifier.count({
      where: {
        profileId: request.profileId,
        id: { in: request.includedIdentifierIds },
        sensitivity: "SENSITIVE",
        deletedAt: null,
      },
    })) > 0;
  const previouslyRejected =
    (await tx.removalRequest.count({
      where: {
        userId: request.userId,
        brokerId: request.brokerId,
        id: { not: request.id },
        status: "REJECTED",
        deletedAt: null,
      },
    })) > 0;
  const ruleVersion = legalRuleVersionId
    ? await tx.legalRuleVersion.findUnique({
        where: { id: legalRuleVersionId },
        select: {
          confidence: true,
          requiresLegalReview: true,
          verificationRequirements: true,
        },
      })
    : null;
  const coverage = requestCoverage(
    request.broker.jurisdictionCoverage,
    request.jurisdictionId
  );
  const verification = (ruleVersion?.verificationRequirements ?? {}) as {
    governmentIdExpected?: boolean;
  };
  const brokerRequiresId =
    Boolean(verification.governmentIdExpected) ||
    Boolean(
      (request.broker.verificationRequirements as { identityDocument?: boolean } | null)
        ?.identityDocument
    );
  return evaluateManualReview({
    brokerManualReviewRequired: request.broker.manualReviewRequired,
    coverageUnconfirmed: !confirmedRequestCoverage(coverage, request.requestType),
    confidence: ruleVersion?.confidence ?? "LOW",
    requiresLegalReview: ruleVersion?.requiresLegalReview ?? true,
    brokerRequiresId,
    profileIsOtherPerson: request.profile.kind !== "SELF",
    consentStatus: request.profile.consentStatus,
    includesSensitiveIdentifiers: hasSensitiveIdentifier,
    hasVerifiedContactMethod: selectedContactVerified,
    brokerPreviouslyRejected: previouslyRejected,
    hasCustomText,
    targetsRestrictedSource: request.broker.riskTier === "RESTRICTED",
    riskTier: request.broker.riskTier,
    destinationUnverified: !selectedContactVerified,
    unusualVolume: false,
  });
}

/** The caller has already checked the request owner; only a yes/no proof is returned. */
export async function hasSubmittedFollowUpInTx(tx: PrismaTransaction, requestId: string) {
  const rows = await tx.$queryRaw<{ submitted: boolean }[]>`
    SELECT (
      EXISTS (SELECT 1 FROM "OutboundEmail" WHERE "removalRequestId" = ${requestId}
        AND purpose = 'BROKER_FOLLOW_UP' AND "dispatchState" = 'ACCEPTED' AND status <> 'BOUNCED')
      OR EXISTS (SELECT 1 FROM "ManualSubmission" m JOIN "RequestSnapshot" s ON s.id = m."snapshotId"
        WHERE m."removalRequestId" = ${requestId} AND (s.variables->>'followUpNumber') ~ '^[1-9][0-9]?$')
    ) AS submitted
  `;
  return rows[0]?.submitted ?? false;
}

async function assertReminderPrerequisites(
  tx: PrismaTransaction,
  request: Decision,
  kind: FollowUpKind
) {
  if (request.templateVersion?.template.requestType === "FINAL_REMINDER")
    throw new AppError({
      code: "CONFLICT",
      message:
        "A final reminder has already been prepared. Review escalation guidance or close this request.",
    });
  if (kind === "FINAL_REMINDER" && !(await hasSubmittedFollowUpInTx(tx, request.id)))
    throw new AppError({
      code: "CONFLICT",
      message:
        "Submit a follow-up and record its outcome before preparing a final reminder.",
    });
}

async function lockReminderLease(
  tx: PrismaTransaction,
  job: JobLease,
  request: Decision,
  followUpNumber: number,
  kind: FollowUpKind
) {
  const { id: requestId, deadlineAt } = request;
  const lease = await lockJobLeaseInTx(tx, job, "PREPARE_FOLLOW_UP", {
    removalRequestId: requestId,
    followUpNumber,
  });
  if (!lease) return false;
  if (lease.relatedUserId !== request.userId || lease.relatedRequestId !== requestId)
    return false;
  const payload = parseJobPayload("PREPARE_FOLLOW_UP", lease.payloadJson);
  return (
    (payload.kind ?? "FOLLOW_UP") === kind &&
    (payload.origin !== "DEADLINE" ||
      (!!deadlineAt &&
        deadlineAt.toISOString() === payload.expectedDeadlineAt &&
        deadlineAt <= lease.checkedAt))
  );
}

/** Caller holds the account/profile/request locks and has checked current consent. */
export async function queueFollowUpInTx(
  tx: PrismaTransaction,
  actor: ActorContext,
  request: Decision,
  maxFollowUps: number,
  runAt: Date,
  requestedKind?: FollowUpKind,
  automaticTarget?: Date
) {
  await assertFollowUpCurrentInTx(tx, request);
  const followUpNumber = request.followUpCount + 1;
  const idempotencyKey = `follow-up:${request.id}:${followUpNumber}`;
  await tx.$executeRaw`
    SELECT 1 FROM "BackgroundJob" WHERE "idempotencyKey" = ${idempotencyKey} FOR UPDATE
  `;
  const previous = await tx.backgroundJob.findUnique({ where: { idempotencyKey } });
  if (
    previous &&
    (previous.type !== "PREPARE_FOLLOW_UP" ||
      previous.relatedRequestId !== request.id ||
      previous.relatedUserId !== request.userId)
  )
    throw new AppError({
      code: "CONFLICT",
      message:
        "The scheduled preparation is bound to different records. Ask the instance operator to review it.",
    });
  const previousPayload = previous
    ? readFollowUpWork(previous.payloadJson, request.id, followUpNumber)
    : null;
  const damaged = !!previous && !previousPayload;
  if (damaged && !requestedKind)
    throw new AppError({
      code: "CONFLICT",
      message:
        "This preparation is damaged. Explicitly choose a follow-up or final reminder to replace it.",
    });
  // A reply can retire a preparation before it consumes a sequence number.
  // A retry of a still-scheduled job must keep its kind. A new decision after
  // cancellation belongs to the current request, even if it reuses that slot.
  const superseded =
    previous?.status === "CANCELLED" && request.status !== "FOLLOW_UP_SCHEDULED";
  const previousKind =
    previousPayload && !superseded ? (previousPayload.kind ?? "FOLLOW_UP") : null;
  const kind = requestedKind ?? previousKind ?? "FOLLOW_UP";
  if (previousKind && previousKind !== kind)
    throw new AppError({
      code: "CONFLICT",
      message:
        "A different reminder is already scheduled. Retry that preparation from the request history.",
    });
  await assertReminderPrerequisites(tx, request, kind);
  const blocker = followUpBlocker(request, maxFollowUps);
  if (blocker === "limit")
    throw new AppError({
      code: "QUOTA_EXCEEDED",
      message:
        "This request has reached the instance’s follow-up limit. Review the escalation guidance or close the request.",
    });
  if (blocker === "submission")
    throw new AppError({
      code: "CONFLICT",
      message: "Record the original submission before preparing a follow-up.",
    });
  if (
    await tx.outboundEmail.count({
      where: {
        removalRequestId: request.id,
        dispatchState: { in: UNCERTAIN_DISPATCH_STATES },
      },
    })
  )
    throw new AppError({
      code: "CONFLICT",
      message: "Resolve the previous delivery outcome before preparing another message.",
    });
  if (request.status !== "FOLLOW_UP_SCHEDULED")
    await applyRequestStatusInTx(tx, {
      requestId: request.id,
      from: request.status,
      to: "FOLLOW_UP_SCHEDULED",
      actor: actor.isSystem ? "SYSTEM" : "USER",
      actorUserId: actor.isSystem ? null : actor.userId,
      message:
        kind === "FINAL_REMINDER"
          ? "A final reminder was requested. It will need fresh approval before submission."
          : "A follow-up draft was requested. It will need fresh approval before submission.",
    });
  const payloadJson = parseJobPayload("PREPARE_FOLLOW_UP", {
    removalRequestId: request.id,
    followUpNumber,
    kind,
    ...(automaticTarget
      ? { origin: "DEADLINE", expectedDeadlineAt: automaticTarget.toISOString() }
      : { origin: "MANUAL" }),
  });
  if (!previous)
    await tx.backgroundJob.create({
      data: {
        type: "PREPARE_FOLLOW_UP",
        payloadJson,
        idempotencyKey,
        runAt,
        relatedRequestId: request.id,
        relatedUserId: request.userId,
      },
    });
  else if (damaged || ["FAILED", "CANCELLED", "COMPLETED"].includes(previous.status))
    await tx.backgroundJob.update({
      where: { id: previous.id },
      data: {
        status: "PENDING",
        payloadJson,
        runAt,
        attemptCount: 0,
        completedAt: null,
        cancelledAt: null,
        lockedAt: null,
        lockedBy: null,
        lockExpiresAt: null,
        leaseToken: null,
        lastError: null,
      },
    });
  else if (previous.status !== "RUNNING")
    await tx.backgroundJob.update({
      where: { id: previous.id },
      data: { payloadJson, ...(runAt < previous.runAt ? { runAt } : {}) },
    });
  else if (!automaticTarget && previousPayload?.origin === "DEADLINE")
    // Adopt the same-kind slot in place. The worker checks its persisted
    // payload under this same lock before rendering and committing.
    await tx.backgroundJob.update({ where: { id: previous.id }, data: { payloadJson } });
  await tx.removalRequest.update({
    where: { id: request.id },
    data: {
      nextFollowUpAt:
        previous &&
        !damaged &&
        ["PENDING", "RETRYABLE", "RUNNING"].includes(previous.status) &&
        previous.runAt < runAt
          ? previous.runAt
          : runAt,
    },
  });
  return { requestId: request.id };
}

export async function scheduleRequestFollowUp(
  actor: ActorContext,
  requestId: string,
  maxFollowUps: number,
  kind?: FollowUpKind,
  expectedSnapshotId?: string,
  expectedOutcomeId: string | null = null
) {
  const input = parseWithSchema(scheduleSchema, {
    requestId,
    maxFollowUps,
    kind,
    expectedSnapshotId,
    expectedOutcomeId,
  });
  return prisma.$transaction(async (tx) => {
    const request = await loadRequestForDecision(
      tx,
      actor,
      input.requestId,
      "request:update"
    );
    assertCurrentProfileConsent(request.profile);
    if (
      input.expectedSnapshotId &&
      request.currentSnapshotId !== input.expectedSnapshotId
    )
      throw new AppError({
        code: "CONFLICT",
        message:
          "Another message has been prepared. Check the latest submission before following up.",
      });
    await assertLatestOutcomeInTx(tx, request, input.expectedOutcomeId);
    return queueFollowUpInTx(
      tx,
      actor,
      request,
      input.maxFollowUps,
      new Date(),
      input.kind
    );
  });
}

/** Cap changes and stale jobs must pass the same fence as draft publication. */
export async function canPrepareFollowUp(
  actor: ActorContext,
  requestId: string,
  followUpNumber: number,
  job: JobLease,
  maxFollowUps: number,
  kind: FollowUpKind = "FOLLOW_UP"
) {
  return prisma.$transaction(async (tx) => {
    const request = await loadRequestForDecision(tx, actor, requestId, "request:update");
    if (!(await lockReminderLease(tx, job, request, followUpNumber, kind))) return false;
    if (
      request.status !== "FOLLOW_UP_SCHEDULED" ||
      request.followUpCount + 1 !== followUpNumber ||
      (await pendingOutcomeInTx(tx, request)) ||
      !(await matchesFollowUpJurisdiction(tx, request))
    )
      return false;
    assertCurrentProfileConsent(request.profile);
    await assertReminderPrerequisites(tx, request, kind);
    if (followUpNumber <= maxFollowUps) return true;
    await recommendEscalationInTx(tx, request);
    return false;
  });
}

export async function recommendEscalationInTx(
  tx: PrismaTransaction,
  request: Decision,
  reason: "limit" | "final_reminder" = "limit"
) {
  await applyRequestStatusInTx(tx, {
    requestId: request.id,
    from: request.status,
    to: "ESCALATION_RECOMMENDED",
    actor: "SYSTEM",
    actorUserId: null,
    message:
      reason === "final_reminder"
        ? "The response date has passed after the final reminder. Review the correspondence and authority guidance. No further reminder or complaint is sent automatically."
        : "The instance’s follow-up limit has been reached. Review your recorded correspondence and the authority guidance. No complaint is filed automatically.",
  });
  await tx.removalRequest.update({
    where: { id: request.id },
    data: { nextFollowUpAt: null },
  });
  await createNotificationInTx(tx, {
    userId: request.userId,
    profileId: request.profileId,
    removalRequestId: request.id,
    type: "RECHECK_RECOMMENDED",
    severity: "ACTION_REQUIRED",
    title: "Review the next step",
    body: "Review the request history and escalation guidance, or close the request. Nothing is filed automatically.",
    actionUrl: `/requests/${request.id}`,
    dedupeKey: followUpLimitKey(
      request.id,
      request.followUpCount,
      request.deadlineRevision
    ),
  });
}

export async function commitFollowUpDraft(
  actor: ActorContext,
  input: {
    requestId: string;
    followUpNumber: number;
    previousSnapshotId: string | null;
    job: JobLease;
    maxFollowUps: number;
    kind?: FollowUpKind;
    snapshot: Omit<SnapshotInput, "version" | "removalRequestId" | "createdByUserId">;
  }
) {
  return prisma.$transaction(async (tx) => {
    const request = await loadRequestForDecision(
      tx,
      actor,
      input.requestId,
      "request:update"
    );
    if (
      !(await lockReminderLease(
        tx,
        input.job,
        request,
        input.followUpNumber,
        input.kind ?? "FOLLOW_UP"
      ))
    )
      return { created: false };
    if (
      request.followUpCount >= input.followUpNumber ||
      request.status !== "FOLLOW_UP_SCHEDULED" ||
      (await pendingOutcomeInTx(tx, request)) ||
      !(await matchesFollowUpJurisdiction(tx, request))
    )
      return { created: false };
    assertCurrentProfileConsent(request.profile);
    await assertReminderPrerequisites(tx, request, input.kind ?? "FOLLOW_UP");
    if (input.followUpNumber > input.maxFollowUps) {
      await recommendEscalationInTx(tx, request);
      return { created: false };
    }
    if (
      request.currentSnapshotId !== input.previousSnapshotId ||
      request.followUpCount + 1 !== input.followUpNumber
    )
      throw new AppError({
        code: "CONFLICT",
        message: "The request changed while its follow-up was being prepared.",
      });
    const previous = await tx.requestSnapshot.aggregate({
      where: { removalRequestId: request.id },
      _max: { version: true },
    });
    if (
      input.snapshot.variables.followUpKind !== (input.kind ?? "FOLLOW_UP") ||
      Number(input.snapshot.variables.followUpNumber) !== input.followUpNumber
    )
      throw new AppError({
        code: "CONFLICT",
        message: "The prepared reminder no longer matches this operation.",
      });
    const delivery = selectRequestDelivery(request.broker);
    assertRenderedDelivery(input.snapshot.variables, delivery);
    const legal = await assertCurrentLegalBasisInTx(tx, {
      ...request,
      ...delivery,
      legalRuleVersionId: input.snapshot.legalRuleVersionId,
    });
    const review = await evaluateRequestManualReviewInTx(
      tx,
      request,
      delivery,
      input.snapshot.legalRuleVersionId,
      false
    );
    const previouslyResolved = new Set(
      request.manualReviewResolvedAt ? request.manualReviewReasons : []
    );
    const needsManualReview =
      review.required &&
      (!request.manualReviewResolvedAt ||
        review.reasons.some((reason) => !previouslyResolved.has(reason)));
    await tx.removalRequest.update({
      where: { id: request.id },
      data: {
        ...delivery,
        ...legal,
        legalRuleVersionId: input.snapshot.legalRuleVersionId,
        manualReviewRequired: review.required,
        manualReviewReasons: review.reasons,
        ...(needsManualReview
          ? { manualReviewResolvedAt: null, manualReviewResolvedBy: null }
          : {}),
      },
    });
    const snapshot = await insertSnapshot(
      {
        ...input.snapshot,
        removalRequestId: request.id,
        version: (previous._max.version ?? 0) + 1,
        createdByUserId: actor.isSystem ? null : actor.userId,
      },
      tx,
      request.broker
    );
    await tx.removalRequest.update({
      where: { id: request.id },
      data: {
        ...snapshot,
        followUpCount: input.followUpNumber,
        nextFollowUpAt: null,
        templateVersionId: input.snapshot.templateVersionId,
      },
    });
    await applyRequestStatusInTx(tx, {
      requestId: request.id,
      from: "FOLLOW_UP_SCHEDULED",
      to: needsManualReview ? "MANUAL_REVIEW_REQUIRED" : "AWAITING_USER_APPROVAL",
      actor: actor.isSystem ? "SYSTEM" : "USER",
      actorUserId: actor.isSystem ? null : actor.userId,
      message: needsManualReview
        ? "The follow-up draft needs manual review before approval. Nothing will be sent without fresh approval."
        : "The follow-up draft is ready for review. Nothing will be sent without fresh approval.",
    });
    await createNotificationInTx(tx, {
      userId: request.userId,
      profileId: request.profileId,
      removalRequestId: request.id,
      type: "APPROVAL_NEEDED",
      severity: "ACTION_REQUIRED",
      title:
        input.kind === "FINAL_REMINDER"
          ? "Final reminder ready to review"
          : "Follow-up ready to review",
      body:
        input.kind === "FINAL_REMINDER"
          ? "The final reminder is waiting for your review and approval."
          : "A follow-up draft is waiting for your review and approval.",
      actionUrl: `/requests/${request.id}/review`,
      dedupeKey: `follow-up-approval:${request.id}:${input.followUpNumber}`,
    });
    return { created: true };
  });
}
