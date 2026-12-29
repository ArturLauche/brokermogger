import type { RequestStatus } from "@prisma/client";
import { WAITING_STATUSES } from "./stateMachine";
const RECHECK_REMINDER_STATUSES = new Set<RequestStatus>([
  ...WAITING_STATUSES,
  "NO_RESPONSE",
  "FOLLOW_UP_SCHEDULED",
  "ESCALATION_RECOMMENDED",
  "PARTIALLY_COMPLETED",
]);
export function isRecheckReminderApplicable(status: RequestStatus): boolean {
  return RECHECK_REMINDER_STATUSES.has(status);
}

export function personalReminderKey(requestId: string) {
  return `personal-recheck:${requestId}`;
}

export function reminderNoticeKey(requestId: string, occurrenceId: string) {
  return `personal-notice:${requestId}:${occurrenceId}`;
}

// Keep pre-upgrade keys until a receipt actually changes the target. Returning
// to the same date must never claim a previously dismissed or leased notice.
function targetKey(deadline: Date, revision: number) {
  return deadline.toISOString() + (revision === 0 ? "" : `:r${revision}`);
}

export function followUpLimitKey(requestId: string, count: number, revision: number) {
  return (
    `follow-up-limit:${requestId}:${count}` + (revision === 0 ? "" : `:r${revision}`)
  );
}

export function deadlineWarningKey(requestId: string, deadline: Date, revision: number) {
  return `deadline-warning:${requestId}:${targetKey(deadline, revision)}`;
}

export function deadlineHandledKey(
  requestId: string,
  count: number,
  deadline: Date,
  revision: number
) {
  return `deadline-handled:${requestId}:${count}:${targetKey(deadline, revision)}`;
}
