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

/** The original target identifies the notice independently of a personal occurrence. */
export function deadlineWarningKey(requestId: string, deadline: Date) {
  return `deadline-warning:${requestId}:${deadline.toISOString()}`;
}

export function deadlineHandledKey(requestId: string, count: number, deadline: Date) {
  return `deadline-handled:${requestId}:${count}:${deadline.toISOString()}`;
}
