/** Deadline side effects commit with the request state, under the current worker lease. */
import { prisma } from "@/lib/db/client";
import { hasCurrentProfileConsent } from "@/lib/consent/current";
import { pendingOutcomeInTx, matchesFollowUpJurisdiction } from "./followUpGuard";
import type { JobLease } from "@/lib/jobs/types";
import type { ActorContext } from "@/lib/permissions/actor";
import { parseJobPayload } from "@/lib/jobs/payloads";
import {
  deadlineHandledKey,
  deadlineWarningKey,
  isRecheckReminderApplicable,
  personalReminderKey,
  reminderNoticeKey,
} from "@/lib/requests/reminders";
import { WAITING_STATUSES } from "@/lib/requests/stateMachine";
import { lockJobLeaseInTx } from "./jobLease";
import { loadRequestForDecision } from "./requestDecision";
import { createNotificationInTx } from "./notifications";
import { applyRequestStatusInTx } from "./requests";
import { queueFollowUpInTx, recommendEscalationInTx } from "./requestFollowUp";

export async function scheduleOverdueRequest(
  actor: ActorContext,
  input: {
    requestId: string;
    now: Date;
    firstReminderDays: number;
    maxFollowUps: number;
    job: JobLease;
  }
) {
  return prisma.$transaction(
    async (tx) => {
      const request = await loadRequestForDecision(
        tx,
        actor,
        input.requestId,
        "request:update"
      );
      if (!(await lockJobLeaseInTx(tx, input.job, "DEADLINE_WATCH", {})))
        return { marked: false, queued: false };
      if (
        (!WAITING_STATUSES.includes(request.status) &&
          request.status !== "NO_RESPONSE") ||
        !request.deadlineAt ||
        request.deadlineAt > input.now ||
        (await pendingOutcomeInTx(tx, request))
      )
        return { marked: false, queued: false };
      if (
        request.status === "NO_RESPONSE" &&
        request.deadlineHandledForAt?.getTime() === request.deadlineAt.getTime() &&
        request.deadlineHandledFollowUpCount === request.followUpCount
      )
        return { marked: false, queued: false };
      if (request.status !== "NO_RESPONSE")
        await applyRequestStatusInTx(tx, {
          requestId: request.id,
          from: request.status,
          to: "NO_RESPONSE",
          actor: "SYSTEM",
          actorUserId: null,
          message:
            "The recorded response date passed without a confirmed broker outcome. This date is not a guarantee of a response.",
        });
      const overdue = { ...request, status: "NO_RESPONSE" as const };
      const unresolved = await tx.outboundEmail.count({
        where: {
          removalRequestId: request.id,
          dispatchState: { in: ["DISPATCHING", "AMBIGUOUS", "RECONCILIATION_REQUIRED"] },
        },
      });
      const hasConsent = hasCurrentProfileConsent(request.profile);
      const eligible =
        hasConsent &&
        !unresolved &&
        !!request.sentAt &&
        (await matchesFollowUpJurisdiction(tx, request));
      let queued = false;
      const finalReminder =
        request.templateVersion?.template.requestType === "FINAL_REMINDER";
      if (eligible && !finalReminder && request.followUpCount < input.maxFollowUps) {
        const latestManual =
          request.followUpCount > 0
            ? await tx.manualSubmission.aggregate({
                where: { removalRequestId: request.id },
                _max: { submittedOn: true },
              })
            : null;
        const latestEmail =
          request.followUpCount > 0
            ? await tx.outboundEmail.aggregate({
                where: {
                  removalRequestId: request.id,
                  dispatchState: "ACCEPTED",
                  ...(request.deadlineSnapshotId
                    ? { snapshotId: { not: request.deadlineSnapshotId } }
                    : {}),
                },
                _max: { sentAt: true },
              })
            : null;
        const anchor = new Date(
          Math.max(
            request.deadlineAt.getTime(),
            ...(request.followUpCount > 0
              ? [
                  request.sentAt?.getTime() ?? 0,
                  latestManual?._max.submittedOn?.getTime() ?? 0,
                  latestEmail?._max.sentAt?.getTime() ?? 0,
                ]
              : [])
          )
        );
        const runAt = new Date(anchor.getTime() + input.firstReminderDays * 86400_000);
        await queueFollowUpInTx(
          tx,
          actor,
          overdue,
          input.maxFollowUps,
          runAt,
          undefined,
          request.deadlineAt
        );
        queued = true;
      } else if (eligible)
        await recommendEscalationInTx(
          tx,
          overdue,
          finalReminder ? "final_reminder" : "limit"
        );
      if (hasConsent)
        await createNotificationInTx(tx, {
          userId: request.userId,
          profileId: request.profileId,
          removalRequestId: request.id,
          type: "RECHECK_RECOMMENDED",
          severity: queued ? "INFO" : "ACTION_REQUIRED",
          title: queued ? "Follow-up scheduled" : "Review this overdue request",
          body: queued
            ? "A follow-up draft has been scheduled. It will require your review and approval before submission."
            : "Review your consent, correspondence and previous delivery outcome before taking the next step.",
          actionUrl: `/requests/${request.id}`,
          dedupeKey: deadlineHandledKey(
            request.id,
            request.followUpCount,
            request.deadlineAt
          ),
        });
      await tx.removalRequest.update({
        where: { id: request.id },
        data: {
          deadlineHandledForAt: request.deadlineAt,
          deadlineHandledFollowUpCount: request.followUpCount,
        },
      });
      return { marked: true, queued };
    },
    { timeout: 15_000 }
  );
}

export async function recordDeadlineWarning(
  actor: ActorContext,
  input: { requestId: string; now: Date; warningBefore: Date; job: JobLease }
) {
  return prisma.$transaction(async (tx) => {
    const request = await loadRequestForDecision(
      tx,
      actor,
      input.requestId,
      "request:update"
    );
    if (!(await lockJobLeaseInTx(tx, input.job, "DEADLINE_WATCH", {}))) return false;
    if (
      !WAITING_STATUSES.includes(request.status) ||
      !request.deadlineAt ||
      request.deadlineAt <= input.now ||
      request.deadlineAt > input.warningBefore ||
      !hasCurrentProfileConsent(request.profile) ||
      (await pendingOutcomeInTx(tx, request))
    )
      return false;
    if (request.deadlineWarningForAt?.getTime() === request.deadlineAt.getTime())
      return false;
    await createNotificationInTx(tx, {
      userId: request.userId,
      profileId: request.profileId,
      removalRequestId: request.id,
      type: "DEADLINE_APPROACHING",
      severity: "WARNING",
      title: request.deadlineIsEstimate
        ? "Estimated response target approaching"
        : "Response target approaching",
      body: "Review the response target and its receipt or calendar assumptions. This reminder does not promise a response or removal.",
      actionUrl: `/requests/${request.id}`,
      dedupeKey: deadlineWarningKey(request.id, request.deadlineAt),
    });
    await tx.removalRequest.update({
      where: { id: request.id },
      data: { deadlineWarningForAt: request.deadlineAt },
    });
    return true;
  });
}

export async function recordRecheckReminder(
  actor: ActorContext,
  requestId: string,
  job: JobLease
) {
  return prisma.$transaction(async (tx) => {
    const request = await loadRequestForDecision(tx, actor, requestId, "request:update");
    if (
      !(await lockJobLeaseInTx(tx, job, "RECHECK_REMINDER", {
        removalRequestId: requestId,
      }))
    )
      return false;
    if (
      !request.sentAt ||
      !isRecheckReminderApplicable(request.status) ||
      !hasCurrentProfileConsent(request.profile) ||
      (await pendingOutcomeInTx(tx, request))
    )
      return false;
    const stored = await tx.backgroundJob.findUniqueOrThrow({
      where: { id: job.id },
      select: {
        relatedUserId: true,
        relatedRequestId: true,
        payloadJson: true,
        idempotencyKey: true,
      },
    });
    if (stored.relatedUserId !== request.userId || stored.relatedRequestId !== requestId)
      return false;
    const { personal } = parseJobPayload("RECHECK_REMINDER", stored.payloadJson);
    if (personal) {
      if (
        stored.idempotencyKey !== personalReminderKey(requestId) ||
        request.currentSnapshotId !== personal.snapshotId ||
        new Date(personal.dueAt) > new Date()
      )
        return false;
    } else if (stored.idempotencyKey === personalReminderKey(requestId)) return false;
    const dedupeKey = personal
      ? reminderNoticeKey(requestId, personal.occurrenceId)
      : `recheck-reminder:${job.id}`;
    if (
      await tx.notification.findUnique({
        where: { userId_dedupeKey: { userId: request.userId, dedupeKey } },
        select: { id: true },
      })
    )
      return false;
    await createNotificationInTx(tx, {
      userId: request.userId,
      profileId: request.profileId,
      removalRequestId: request.id,
      type: "RECHECK_RECOMMENDED",
      severity: "ACTION_REQUIRED",
      title: personal
        ? "Your one-time request reminder"
        : "Review your request’s progress",
      body: personal
        ? "You asked to check this request. Review its progress before deciding whether to follow up. This reminder does not send anything to a broker."
        : "Review the recorded correspondence. If the broker publishes a listing, you can check it yourself. Brokermogger does not scrape or log in on your behalf.",
      actionUrl: `/requests/${request.id}`,
      dedupeKey,
    });
    return true;
  });
}
