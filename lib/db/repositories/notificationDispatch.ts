import type { Notification } from "@prisma/client";
import { prisma, type PrismaTransaction } from "@/lib/db/client";
import { hasCurrentProfileConsent } from "@/lib/consent/current";
import { isAwaitingDraftReview } from "@/lib/requests/actionAvailability";
import {
  deadlineHandledKey,
  deadlineWarningKey,
  isRecheckReminderApplicable,
  reminderNoticeKey,
} from "@/lib/requests/reminders";
import { currentProfileConsentSelect } from "./requestDecision";
import { pendingOutcomeInTx, matchesFollowUpJurisdiction } from "./followUpGuard";
import { readPersonalReminderInTx } from "./requestReminders";
import { env } from "@/lib/config/env";
import type { SendResult } from "@/lib/email/types";
import type { ClaimedJob } from "@/lib/jobs/types";
import { notificationPreferences } from "@/lib/notifications/preferences";
import { needsDeliveryReconciliation } from "@/lib/requests/dispatchPolicy";
import { WAITING_STATUSES } from "@/lib/requests/stateMachine";
import { readAccountEmail } from "@/lib/security/accountEmail";
import { lockJobLeaseInTx } from "./jobLease";

type NotificationJob = ClaimedJob<"DISPATCH_NOTIFICATION">;

/** A queued generic email still needs a current action in the owner's inbox. */
async function isCurrentActionInTx(tx: PrismaTransaction, notification: Notification) {
  const followUp = notification.dedupeKey?.startsWith("follow-up-approval:");
  if (
    !followUp &&
    notification.type !== "DEADLINE_APPROACHING" &&
    notification.type !== "RECHECK_RECOMMENDED"
  )
    return true;
  if (!notification.removalRequestId) return false;
  const request = await tx.removalRequest.findFirst({
    where: {
      id: notification.removalRequestId,
      userId: notification.userId,
      deletedAt: null,
      profile: { ownerUserId: notification.userId, deletedAt: null },
      ...(notification.profileId ? { profileId: notification.profileId } : {}),
    },
    select: {
      id: true,
      userId: true,
      currentSnapshotId: true,
      deadlineAt: true,
      deadlineRevision: true,
      followUpCount: true,
      jurisdictionId: true,
      status: true,
      profile: { select: currentProfileConsentSelect },
    },
  });
  if (
    !request ||
    !hasCurrentProfileConsent(request.profile) ||
    (await pendingOutcomeInTx(tx, request))
  )
    return false;
  if (followUp)
    return (
      isAwaitingDraftReview(request.status) &&
      (await matchesFollowUpJurisdiction(tx, request)) &&
      notification.dedupeKey ===
        `follow-up-approval:${request.id}:${request.followUpCount}`
    );
  // A queued email from an older app may predate dismissal on receipt correction.
  if (notification.type === "DEADLINE_APPROACHING")
    return (
      WAITING_STATUSES.includes(request.status) &&
      !!request.deadlineAt &&
      request.deadlineAt > new Date() &&
      notification.dedupeKey ===
        deadlineWarningKey(request.id, request.deadlineAt, request.deadlineRevision)
    );
  if (!isRecheckReminderApplicable(request.status)) return false;
  if (notification.dedupeKey?.startsWith("deadline-handled:"))
    return (
      !!request.deadlineAt &&
      request.deadlineAt <= new Date() &&
      notification.dedupeKey ===
        deadlineHandledKey(
          request.id,
          request.followUpCount,
          request.deadlineAt,
          request.deadlineRevision
        )
    );
  if (!notification.dedupeKey?.startsWith("personal-notice:")) return true;
  const reminder = await readPersonalReminderInTx(tx, request);
  return (
    reminder &&
    reminder.status !== "CANCELLED" &&
    reminder.snapshotId === request.currentSnapshotId &&
    notification.dedupeKey === reminderNoticeKey(request.id, reminder.occurrenceId)
  );
}

/** The account lock orders opt-out/deletion against dispatch; the lease fences stale workers. */
export async function beginNotificationEmail(job: NotificationJob) {
  return prisma.$transaction(async (tx) => {
    const ref = await tx.notification.findUnique({
      where: { id: job.payload.notificationId },
      select: { userId: true },
    });
    if (!ref) return null;
    await tx.$executeRaw`SELECT 1 FROM "User" WHERE id = ${ref.userId} FOR UPDATE`;
    if (
      !(await lockJobLeaseInTx(tx, job, "DISPATCH_NOTIFICATION", {
        notificationId: job.payload.notificationId,
      }))
    )
      return null;
    const user = await tx.user.findFirst({
      where: {
        id: ref.userId,
        status: "ACTIVE",
        deletedAt: null,
        deletionRequestedAt: null,
      },
      select: {
        id: true,
        email: true,
        emailEnc: true,
        emailVerified: true,
        preferences: true,
      },
    });
    const notification = await tx.notification.findUnique({
      where: { id: job.payload.notificationId },
    });
    if (!user || !notification || notification.emailedAt) return null;
    const prefs = notificationPreferences(user.preferences);
    if (
      !user.emailVerified ||
      !prefs?.emailEnabled ||
      !notification.emailConsentId ||
      notification.emailConsentId !== prefs.emailConsentId ||
      notification.channel !== "EMAIL" ||
      notification.readAt ||
      notification.dismissedAt ||
      !(await isCurrentActionInTx(tx, notification))
    ) {
      await tx.notification.update({
        where: { id: notification.id },
        data: {
          emailDispatchState: notification.emailDispatchStartedAt
            ? "AMBIGUOUS"
            : "CANCELLED",
          emailLeaseToken: null,
        },
      });
      return null;
    }
    if (
      notification.emailDispatchState === "ACCEPTED" ||
      notification.emailDispatchState === "CANCELLED" ||
      notification.emailDispatchState === "RECONCILIATION_REQUIRED"
    )
      return null;
    const provider =
      env.EMAIL_PROVIDER === "mock"
        ? "MOCK"
        : env.EMAIL_PROVIDER === "sandbox"
          ? "SANDBOX"
          : "RESEND";
    if (
      needsDeliveryReconciliation(notification.emailDispatchStartedAt) ||
      (notification.emailProvider && notification.emailProvider !== provider)
    ) {
      await tx.notification.update({
        where: { id: notification.id },
        data: { emailDispatchState: "RECONCILIATION_REQUIRED", emailLeaseToken: null },
      });
      return null;
    }
    if (
      notification.emailDispatchState === "DISPATCHING" &&
      notification.emailLeaseToken === job.leaseToken
    )
      return null;
    await tx.notification.update({
      where: { id: notification.id },
      data: {
        emailDispatchState: "DISPATCHING",
        emailDispatchStartedAt: notification.emailDispatchStartedAt ?? new Date(),
        emailLeaseToken: job.leaseToken,
        emailProvider: provider,
      },
    });
    return { id: notification.id, address: readAccountEmail(user).email };
  });
}

export async function finishNotificationEmail(
  job: NotificationJob,
  result: SendResult | null
) {
  return prisma.$transaction(async (tx) => {
    const ref = await tx.notification.findUnique({
      where: { id: job.payload.notificationId },
      select: { userId: true },
    });
    if (!ref) return false;
    await tx.$executeRaw`SELECT 1 FROM "User" WHERE id = ${ref.userId} FOR UPDATE`;
    if (
      !(await lockJobLeaseInTx(tx, job, "DISPATCH_NOTIFICATION", {
        notificationId: job.payload.notificationId,
      }))
    )
      return false;
    const active = await tx.user.findFirst({
      where: {
        id: ref.userId,
        status: "ACTIVE",
        deletedAt: null,
        deletionRequestedAt: null,
      },
      select: { id: true },
    });
    if (!active) return false;
    const completed = result && (result.dispatched || result.provider === "MOCK");
    return (
      (
        await tx.notification.updateMany({
          where: {
            id: job.payload.notificationId,
            emailLeaseToken: job.leaseToken,
            emailDispatchState: "DISPATCHING",
          },
          data: {
            emailDispatchState: result
              ? completed
                ? "ACCEPTED"
                : "CANCELLED"
              : "AMBIGUOUS",
            emailLeaseToken: null,
            ...(result ? { emailProvider: result.provider } : {}),
            ...(completed ? { emailedAt: result.sentAt } : {}),
          },
        })
      ).count === 1
    );
  });
}
