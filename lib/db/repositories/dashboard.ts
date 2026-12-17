import { Prisma } from "@prisma/client";

import { getSetting } from "@/lib/config/runtimeSettings";
import { isAppError, NotFoundError } from "@/lib/core/errors";
import { prisma, type PrismaTransaction } from "@/lib/db/client";
import type { ActorContext } from "@/lib/permissions/actor";
import { can, requirePermission } from "@/lib/permissions/policy";
import {
  canOfferFollowUp,
  hasCurrentManualApproval,
  isAwaitingDraftReview,
  UNCERTAIN_DISPATCH_STATES,
} from "@/lib/requests/actionAvailability";
import { canPrepareEscalation } from "@/lib/requests/escalationEligibility";
import { canTransition, WAITING_STATUSES } from "@/lib/requests/stateMachine";
import { attentionScope, priorityPage } from "./attention";
import { followUpJurisdictionCheck } from "./followUpGuard";
import { dashboardSubmissionEvidence, listDashboardActivity } from "./dashboardActivity";
import { findCurrentApprovalProofInTx } from "./requestApprovedMessage";
import {
  assertCurrentProfileConsent,
  currentProfileConsentSelect,
} from "./requestDecision";

const REQUEST_LINK = {
  id: true,
  broker: { select: { legalName: true } },
} satisfies Prisma.RemovalRequestSelect;

const attentionSelect = (pendingReply: Prisma.BrokerResponseWhereInput) =>
  ({
    ...REQUEST_LINK,
    updatedAt: true,
    requestType: true,
    status: true,
    userId: true,
    profileId: true,
    jurisdictionId: true,
    channel: true,
    currentSnapshotId: true,
    approvedSnapshotId: true,
    approvedByUserId: true,
    approvedEnvelopeHash: true,
    approvedAt: true,
    approvalConsentRecordId: true,
    sentAt: true,
    deadlineAt: true,
    followUpCount: true,
    templateVersion: { select: { template: { select: { requestType: true } } } },
    profile: { select: currentProfileConsentSelect },
    snapshots: {
      orderBy: { version: "desc" },
      take: 1,
      select: {
        id: true,
        envelopeHash: true,
        manualSubmission: { select: { id: true } },
      },
    },
    outboundEmails: {
      where: { dispatchState: { in: UNCERTAIN_DISPATCH_STATES } },
      take: 1,
      select: { id: true },
    },
    responses: {
      where: pendingReply,
      orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
      take: 1,
      select: { id: true },
    },
  }) satisfies Prisma.RemovalRequestSelect;

async function getDashboardAction(
  tx: PrismaTransaction,
  actor: ActorContext,
  request: Prisma.RemovalRequestGetPayload<{
    select: ReturnType<typeof attentionSelect>;
  }>,
  canFollowUp: boolean,
  now: Date
) {
  const resource = { ownerUserId: request.userId };
  const path = `/requests/${request.id}`;
  const reply = request.responses[0];
  if (reply && can(actor, "response:confirm", resource).allowed)
    return { label: "Review reply", href: `/responses/${reply.id}` };

  // Reply classification is available even where current consent prevents another message.
  let canPrepare = true;
  let householdConsentId: string | undefined;
  try {
    householdConsentId = assertCurrentProfileConsent(request.profile)?.id;
  } catch (error) {
    if (
      !isAppError(error) ||
      !["CONSENT_REQUIRED", "CONSENT_INVALID"].includes(error.code)
    )
      throw error;
    canPrepare = false;
  }
  const snapshot = request.snapshots[0];
  const uncertainDispatch = request.outboundEmails.length > 0;
  const canUpdate = can(actor, "request:update", resource).allowed;
  const canRecord = can(actor, "request:recordOutcome", resource).allowed;
  if (canPrepare && !uncertainDispatch) {
    if (
      isAwaitingDraftReview(request.status) &&
      snapshot &&
      snapshot.id === request.currentSnapshotId &&
      snapshot.envelopeHash &&
      can(actor, "request:approve", resource).allowed
    )
      return { label: "Review draft", href: `${path}/review` };
    if (
      canRecord &&
      hasCurrentManualApproval(request, snapshot, Boolean(snapshot?.manualSubmission)) &&
      (await findCurrentApprovalProofInTx(tx, {
        request,
        consentStatus: request.profile.consentStatus,
        householdConsentId,
        envelopeHash: request.approvedEnvelopeHash,
        now,
      }))
    )
      return { label: "Submit manually", href: `${path}/submit` };
    if (canUpdate && canFollowUp)
      return { label: "Prepare follow-up", href: `${path}#prepare-follow-up` };
    if (
      canUpdate &&
      snapshot?.id === request.currentSnapshotId &&
      snapshot &&
      !snapshot.manualSubmission &&
      (request.status === "DRAFT" ||
        (["PREPARED", "FAILED"].includes(request.status) &&
          canTransition(request.status, "DRAFT", "USER")))
    )
      return { label: "Edit draft", href: `${path}/edit` };
  }
  if (canRecord && request.sentAt && request.status === "BROKER_REQUESTED_VERIFICATION")
    return { label: "Review verification", href: `${path}#verification-step` };
  if (
    canUpdate &&
    request.status === "ESCALATION_RECOMMENDED" &&
    canPrepareEscalation(request, now)
  )
    return { label: "Review escalation summary", href: `${path}/escalation` };
  return null;
}

/** Bounded lists and counts from one ownership-scoped snapshot. */
export async function getOwnedDashboard(
  actor: ActorContext,
  profileId: string | null,
  now = new Date()
) {
  requirePermission(actor, "request:read", { ownerUserId: actor.userId });
  const followUpLimit = await getSetting("followUpMaxAttempts");
  return prisma.$transaction(
    async (tx) => {
      const owner = await tx.user.findFirst({
        where: {
          id: actor.userId,
          status: "ACTIVE",
          deletionRequestedAt: null,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (!owner) throw new NotFoundError("This account is not active.");
      if (
        profileId &&
        !(await tx.userProfile.findFirst({
          where: { id: profileId, ownerUserId: actor.userId, deletedAt: null },
          select: { id: true },
        }))
      )
        throw new NotFoundError("This profile does not exist.");

      const where: Prisma.RemovalRequestWhereInput = {
        userId: actor.userId,
        deletedAt: null,
        profile: { ownerUserId: actor.userId, deletedAt: null },
        ...(profileId ? { profileId } : {}),
      };
      const evidence = dashboardSubmissionEvidence(actor.userId);
      const scope = attentionScope(actor.userId);
      const { pendingReply } = scope;
      const waiting = { status: { in: [...WAITING_STATUSES] } };
      const submittedWaiting = { ...where, ...waiting, ...evidence.sentRequest };
      const upcomingWhere: Prisma.RemovalRequestWhereInput = {
        ...submittedWaiting,
        deadlineAt: { gt: now },
        AND: [
          {
            OR: [
              { deadlineBasis: null },
              { deadlineBasis: { not: "SIMULATED_DISPATCH" } },
            ],
          },
        ],
      };
      const attentionWhere = { ...where, ...scope.filter };
      // Prisma's pg adapter shares one pg.Client per transaction.
      const groups = await tx.removalRequest.groupBy({
        by: ["status"],
        where,
        _count: { _all: true },
      });
      const byStatus = new Map(groups.map((group) => [group.status, group._count._all]));
      // Every list and count below is a subset of this same repeatable-read scope.
      // An empty owned scope is conclusive only after the account and profile checks.
      if (!groups.length)
        return {
          total: 0,
          byStatus,
          brokerCount: 0,
          sentCount: 0,
          awaitingCount: 0,
          attentionCount: 0,
          upcomingCount: 0,
          attention: [],
          upcoming: [],
          recent: [],
        };
      const brokers = await tx.$queryRaw<{ count: number }[]>(Prisma.sql`
        SELECT COUNT(DISTINCT r."brokerId")::int AS count
        FROM "RemovalRequest" r
        JOIN "UserProfile" p ON p.id = r."profileId"
        WHERE r."userId" = ${actor.userId} AND p."ownerUserId" = ${actor.userId}
          AND r."deletedAt" IS NULL AND p."deletedAt" IS NULL
        ${profileId ? Prisma.sql`AND r."profileId" = ${profileId}` : Prisma.empty}
      `);
      const sentCount = await tx.removalRequest.count({
        where: { ...where, ...evidence.sentRequest },
      });
      const awaitingCount = sentCount
        ? await tx.removalRequest.count({
            where: { ...submittedWaiting, responses: { none: pendingReply } },
          })
        : 0;
      const upcomingCount = sentCount
        ? await tx.removalRequest.count({ where: upcomingWhere })
        : 0;
      const attentionCount = await tx.removalRequest.count({ where: attentionWhere });
      const { items: attention } = attentionCount
        ? await priorityPage(scope, where, 5, undefined, (args) =>
            tx.removalRequest.findMany({ ...args, select: attentionSelect(pendingReply) })
          )
        : { items: [] };
      const upcoming = upcomingCount
        ? await tx.removalRequest.findMany({
            where: upcomingWhere,
            select: {
              ...REQUEST_LINK,
              deadlineAt: true,
              deadlineOn: true,
              deadlineIsEstimate: true,
            },
            orderBy: [{ deadlineAt: "asc" }, { id: "asc" }],
            take: 5,
          })
        : [];
      const recent = await listDashboardActivity(tx, where, actor.userId, evidence);
      const candidates = attention.filter((request) =>
        canOfferFollowUp(request, followUpLimit, request.outboundEmails.length > 0)
      );
      const matchesLocation = await followUpJurisdictionCheck(tx, candidates);
      const actions = [];
      for (const request of attention)
        actions.push({
          id: request.id,
          broker: request.broker,
          requestType: request.requestType,
          status: request.status,
          // Keep the stored status for counts. A recorded reply changes what the owner needs to do.
          waitingWithReply:
            WAITING_STATUSES.includes(request.status) && request.responses.length > 0,
          action: await getDashboardAction(
            tx,
            actor,
            request,
            candidates.includes(request) && matchesLocation(request),
            now
          ),
        });
      return {
        total: groups.reduce((total, group) => total + group._count._all, 0),
        byStatus,
        brokerCount: brokers[0]?.count ?? 0,
        sentCount,
        awaitingCount,
        attentionCount,
        upcomingCount,
        attention: actions,
        upcoming,
        recent,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
  );
}
