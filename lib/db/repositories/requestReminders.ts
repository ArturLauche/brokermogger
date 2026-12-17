import { randomUUID } from "node:crypto";
import { RequestStatus } from "@prisma/client";
import { z } from "zod";
import { CANCELLABLE_STATUSES } from "@/lib/admin/jobCommands";
import { env } from "@/lib/config/env";
import { AppError } from "@/lib/core/errors";
import { prisma, type PrismaTransaction } from "@/lib/db/client";
import { calendarDateSchema, startOfCalendarDay } from "@/lib/format/calendar";
import { dateInTimeZone } from "@/lib/format/datetime";
import { parseJobPayload } from "@/lib/jobs/payloads";
import type { ActorContext } from "@/lib/permissions/actor";
import { requirePermission } from "@/lib/permissions/policy";
import {
  isRecheckReminderApplicable,
  personalReminderKey,
  reminderNoticeKey,
} from "@/lib/requests/reminders";
import { parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";
import { supersededRequestWorkWhere } from "./requestCancellation";
import { nextRevisionDate } from "./revision";
import { assertLatestOutcomeInTx, assertNoPendingOutcomeInTx } from "./followUpGuard";
import { dismissNotificationsInTx } from "./notifications";
import { assertCurrentProfileConsent, loadRequestForDecision } from "./requestDecision";
import { appendRequestEventInTx } from "./requests";

const reminderInput = z
  .object({
    requestId: entityIdSchema,
    snapshotId: entityIdSchema,
    expectedStatus: z.enum(RequestStatus),
    expectedOutcomeId: entityIdSchema.nullable().default(null),
    expectedVersion: z
      .string()
      .regex(/^(active|failed|ended):[0-9a-f-]{36}$/)
      .nullable(),
    remindOn: calendarDateSchema.nullable(),
  })
  .strict();

function changed(): never {
  throw new AppError({
    code: "CONFLICT",
    message:
      "This reminder or request changed. Reload the request before making another change.",
  });
}

/** Read only under the caller's ownership check. No lease or delivery data leaves the repository. */
export async function readPersonalReminderInTx(
  tx: PrismaTransaction,
  request: { id: string; userId: string }
) {
  const job = await tx.backgroundJob.findUnique({
    where: { idempotencyKey: personalReminderKey(request.id) },
    select: {
      type: true,
      relatedUserId: true,
      relatedRequestId: true,
      payloadJson: true,
      status: true,
    },
  });
  if (!job) return null;
  if (
    job.type !== "RECHECK_REMINDER" ||
    job.relatedUserId !== request.userId ||
    job.relatedRequestId !== request.id
  )
    changed();
  const { removalRequestId, personal } = parseJobPayload(
    "RECHECK_REMINDER",
    job.payloadJson
  );
  if (!personal || removalRequestId !== request.id) changed();
  const active = CANCELLABLE_STATUSES.includes(job.status);
  const phase = active ? "active" : job.status === "FAILED" ? "failed" : "ended";
  return {
    ...personal,
    active,
    status: job.status,
    version: `${phase}:${personal.occurrenceId}`,
  };
}

/**
 * The unique job is the schedule. A move replaces the occurrence and clears
 * the lease atomically. Even an old tab opened before cancellation cannot
 * silently re-enable a reminder. No field on the response clock is written.
 */
export async function setPersonalReminder(actor: ActorContext, raw: unknown) {
  const input = parseWithSchema(reminderInput, raw);
  return prisma.$transaction(async (tx) => {
    const request = await loadRequestForDecision(
      tx,
      actor,
      input.requestId,
      "request:update"
    );
    requirePermission(actor, "notification:preferences", { ownerUserId: request.userId });
    const idempotencyKey = personalReminderKey(request.id);
    const [existing] = await tx.$queryRaw<
      { updatedAt: Date }[]
    >`SELECT "updatedAt" FROM "BackgroundJob" WHERE "idempotencyKey" = ${idempotencyKey} FOR UPDATE`;
    const current = await readPersonalReminderInTx(tx, request);
    if (
      request.currentSnapshotId !== input.snapshotId ||
      (current?.version ?? null) !== input.expectedVersion
    )
      changed();

    const reset = {
      lockedAt: null,
      lockedBy: null,
      lockExpiresAt: null,
      leaseToken: null,
      lastError: null,
    };
    if (input.remindOn) {
      assertCurrentProfileConsent(request.profile);
      await assertNoPendingOutcomeInTx(tx, request);
      await assertLatestOutcomeInTx(tx, request, input.expectedOutcomeId);
      if (
        !request.sentAt ||
        request.status !== input.expectedStatus ||
        !isRecheckReminderApplicable(request.status)
      )
        changed();
      const timeZone = request.user.timezone;
      if (input.remindOn <= dateInTimeZone(new Date(), timeZone)) {
        const message = "Choose a future date in your account time zone.";
        throw new AppError({
          code: "VALIDATION_FAILED",
          message,
          details: { fieldErrors: { remindOn: message } },
        });
      }
      if (
        current?.active &&
        current.day === input.remindOn &&
        current.timeZone === timeZone
      )
        return;
      const runAt = startOfCalendarDay(input.remindOn, timeZone);
      const payloadJson = parseJobPayload("RECHECK_REMINDER", {
        removalRequestId: request.id,
        personal: {
          occurrenceId: randomUUID(),
          snapshotId: request.currentSnapshotId,
          day: input.remindOn,
          timeZone,
          dueAt: runAt.toISOString(),
        },
      });
      const schedule = { payloadJson, runAt, maxAttempts: env.JOB_MAX_ATTEMPTS };
      // An upgraded request can have a legacy recheck paired with the automatic
      // draft job. Supersede that reminder only, never the draft or its target.
      await tx.backgroundJob.updateMany({
        where: {
          type: "RECHECK_REMINDER",
          relatedRequestId: request.id,
          relatedUserId: request.userId,
          idempotencyKey: { not: idempotencyKey },
          ...supersededRequestWorkWhere,
        },
        data: { ...reset, status: "CANCELLED", cancelledAt: new Date() },
      });
      await tx.backgroundJob.upsert({
        where: { idempotencyKey },
        update: {
          ...reset,
          ...schedule,
          updatedAt: nextRevisionDate(existing?.updatedAt),
          status: "PENDING",
          attemptCount: 0,
          cancelledAt: null,
          completedAt: null,
        },
        create: {
          ...schedule,
          idempotencyKey,
          type: "RECHECK_REMINDER",
          relatedRequestId: request.id,
          relatedUserId: request.userId,
        },
      });
    } else {
      if (!current?.active && current?.status !== "FAILED") changed();
      await tx.backgroundJob.update({
        where: { idempotencyKey },
        data: {
          ...reset,
          status: "CANCELLED",
          cancelledAt: new Date(),
          updatedAt: nextRevisionDate(existing?.updatedAt),
        },
      });
    }
    if (current)
      await dismissNotificationsInTx(tx, {
        userId: request.userId,
        removalRequestId: request.id,
        dedupeKey: reminderNoticeKey(request.id, current.occurrenceId),
      });
    await appendRequestEventInTx(tx, {
      removalRequestId: request.id,
      type: "NOTE",
      fromStatus: request.status,
      toStatus: request.status,
      actorType: "USER",
      actorUserId: actor.userId,
      message: !input.remindOn
        ? "Personal reminder cancelled."
        : current?.active
          ? "Personal reminder moved."
          : "One-time personal reminder set.",
    });
  });
}
