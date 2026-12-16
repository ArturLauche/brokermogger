import { hasCurrentProfileConsent } from "@/lib/consent/current";
import { currentProfileConsentSelect } from "./requestDecision";
import {
  assertLatestOutcomeInTx,
  lastOutcomeIdInTx,
  pendingOutcomeInTx,
  matchesFollowUpJurisdiction,
} from "./followUpGuard";
import { readPersonalReminderInTx } from "./requestReminders";
import { prisma } from "@/lib/db/client";
import { NotFoundError } from "@/lib/core/errors";
import type { ActorContext } from "@/lib/permissions/actor";
import { isCrossAccountAccess, requirePermission } from "@/lib/permissions/policy";
import { hasSubmittedFollowUpInTx } from "./requestFollowUp";
import { readFollowUpWork } from "@/lib/requests/followUpWork";

/** Queue status for an owner's recovery controls; payloads and errors remain private. */
export async function getRequestWork(actor: ActorContext, requestId: string) {
  const request = await prisma.removalRequest.findFirst({
    where: {
      id: requestId,
      deletedAt: null,
      profile: { deletedAt: null },
      user: { status: "ACTIVE", deletionRequestedAt: null, deletedAt: null },
    },
    select: {
      id: true,
      userId: true,
      followUpCount: true,
      jurisdictionId: true,
      currentSnapshotId: true,
      // Filter before limiting, independently of the 25-row correspondence history.
      responses: {
        where: { userId: actor.userId, deletedAt: null, confirmedAt: null },
        orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
        take: 1,
        select: { id: true },
      },
      sentAt: true,
      profile: { select: { ...currentProfileConsentSelect, ownerUserId: true } },
    },
  });
  if (!request || request.profile.ownerUserId !== request.userId)
    throw new NotFoundError();
  requirePermission(actor, "request:read", { ownerUserId: request.userId });
  if (isCrossAccountAccess(actor, { ownerUserId: request.userId }))
    return {
      followUp: null,
      send: null,
      hasSubmittedFollowUp: false,
      pendingReply: null,
      lastOutcomeId: null,
      unconfirmedReply: null,
      reminder: null,
      hasConsent: false,
      matchesJurisdiction: false,
    };
  const select = {
    id: true,
    status: true,
    runAt: true,
    attemptCount: true,
    maxAttempts: true,
    lockExpiresAt: true,
  } as const;
  const [
    followUp,
    send,
    hasSubmittedFollowUp,
    pendingReply,
    lastOutcomeId,
    reminder,
    matchesJurisdiction,
  ] = await Promise.all([
    prisma.backgroundJob.findFirst({
      where: {
        idempotencyKey: `follow-up:${requestId}:${request.followUpCount + 1}`,
        type: "PREPARE_FOLLOW_UP",
        relatedUserId: request.userId,
        relatedRequestId: requestId,
      },
      select: { ...select, payloadJson: true },
    }),
    prisma.backgroundJob.findFirst({
      where: {
        relatedRequestId: requestId,
        relatedUserId: request.userId,
        type: "SEND_REQUEST",
        payloadJson: { path: ["snapshotId"], equals: request.currentSnapshotId ?? "" },
      },
      orderBy: { createdAt: "desc" },
      select,
    }),
    hasSubmittedFollowUpInTx(prisma, requestId),
    request.sentAt ? pendingOutcomeInTx(prisma, request) : null,
    request.sentAt ? lastOutcomeIdInTx(prisma, request) : null,
    request.sentAt ? readPersonalReminderInTx(prisma, request) : null,
    request.sentAt ? matchesFollowUpJurisdiction(prisma, request) : true,
  ]);
  const safeFollowUp = followUp
    ? (() => {
        const { payloadJson, ...status } = followUp;
        const payload = readFollowUpWork(
          payloadJson,
          requestId,
          request.followUpCount + 1
        );
        return {
          ...status,
          kind: payload ? (payload.kind ?? "FOLLOW_UP") : null,
          invalidPayload: !payload,
        };
      })()
    : null;
  return {
    followUp: safeFollowUp,
    send,
    hasSubmittedFollowUp,
    pendingReply,
    lastOutcomeId,
    unconfirmedReply: request.responses[0] ?? null,
    reminder,
    matchesJurisdiction,
    hasConsent: hasCurrentProfileConsent(request.profile),
  };
}

/** Only the owner's detail page reads history. Bracket every visible read
 * with the same immutable revision used at submit time. If an outcome
 * changes mid-render, retry through the request error boundary. */
export async function readRequestWithWork<T>(
  actor: ActorContext,
  requestId: string,
  read: () => Promise<T>
) {
  const work = await getRequestWork(actor, requestId);
  const detail = await read();
  await assertLatestOutcomeInTx(
    prisma,
    { id: requestId, userId: actor.userId },
    work.lastOutcomeId
  );
  return { work, detail };
}
