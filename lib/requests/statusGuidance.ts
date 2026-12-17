import type { DeadlineBasis, RequestStatus } from "@prisma/client";
import { WAITING_STATUSES } from "./stateMachine";

/**
 * Guidance sentence for a request status, kept at request level.
 *
 * A status alone never proves what happened: the same waiting status is
 * reached by a real provider dispatch, a simulated capture and a practice
 * manual submission, and a recorded receipt date or a classified reply
 * says nothing about provider acceptance. So unless the page has exact
 * evidence (a fictional demo broker, a simulated recorded dispatch, or a
 * submission you recorded), the sentence stays neutral and points at the
 * timeline instead of claiming sending, receipt, or removal. Wording
 * about submissions is request-wide because the count is request-wide —
 * a later follow-up may use a different channel than an earlier message.
 */
export interface StatusGuidanceInput {
  status: RequestStatus;
  /** Fictional demo broker: every submission is practice only, no real contact. */
  isDemoBroker: boolean;
  deadlineBasis: DeadlineBasis | null;
  /** Manual submissions recorded for this request (any snapshot/channel). */
  manualSubmissionCount: number;
  sentAt: boolean;
  followUpCount: number;
  replyToReview?: boolean;
}

const SENT_FAMILY: readonly RequestStatus[] = [
  "SENT",
  "DELIVERED",
  "WAITING_FOR_BROKER",
  "FOLLOW_UP_SENT",
  "NO_RESPONSE",
  "COMPLETED",
  "PARTIALLY_COMPLETED",
  "REJECTED",
  "ESCALATION_RECOMMENDED",
];

type DraftFamilyStatus =
  "DRAFT" | "PREPARED" | "AWAITING_USER_APPROVAL" | "MANUAL_REVIEW_REQUIRED" | "APPROVED";

const WAITING_NEUTRAL =
  "Waiting for a reply. See the timeline for recorded submissions or delivery reports.";

export function requestStatusGuidance(input: StatusGuidanceInput): string {
  const { status } = input;
  const recordedManualSubmission = !input.isDemoBroker && input.manualSubmissionCount > 0;
  const simulatedRecordedDispatch =
    !recordedManualSubmission && input.deadlineBasis === "SIMULATED_DISPATCH";
  const hasEarlierSend =
    input.sentAt || input.manualSubmissionCount > 0 || input.followUpCount > 0;

  if (input.isDemoBroker && SENT_FAMILY.includes(status)) {
    return "Practice request with a fictional broker: this status only tracks your practice run. Nothing was sent to a real broker, so no real reply is expected.";
  }

  if (simulatedRecordedDispatch && SENT_FAMILY.includes(status)) {
    return "The recorded dispatch for this request was simulated (captured locally or in a test mailbox), so no real broker reply is expected from that dispatch. See the timeline for recorded submissions or delivery reports.";
  }

  if (input.replyToReview && WAITING_STATUSES.includes(status)) {
    return "A reply is on file. Check what it says before following up. Recording it alone keeps the request status unchanged.";
  }

  if (SENT_FAMILY.includes(status)) {
    switch (status) {
      case "WAITING_FOR_BROKER":
        return recordedManualSubmission
          ? "Waiting for a reply. You recorded a submission for this request — see the timeline for the recorded dates and any delivery reports. A recorded submission alone does not confirm receipt or removal."
          : WAITING_NEUTRAL;
      case "SENT":
        return recordedManualSubmission
          ? "A submission by you is recorded for this request. See the timeline for the recorded dates and any delivery reports; that alone does not confirm receipt or removal."
          : "A dispatch is recorded for this request. See the timeline for recorded submissions or delivery reports; a dispatch record alone does not confirm receipt or removal.";
      case "DELIVERED":
        return "A delivery was reported for this request. That does not confirm the broker read the message or removed any data. See the timeline for the delivery report.";
      case "FOLLOW_UP_SENT":
        return "A follow-up is recorded as sent for this request. Wait for a reply to the original request or the follow-up, and see the timeline for recorded submissions or delivery reports.";
      case "NO_RESPONSE":
        return "The response target passed without a confirmed outcome. Check for a reply or a corrected receipt date before taking another step.";
      case "COMPLETED":
        return "A completed outcome is recorded. That does not guarantee all data was removed — brokers may keep data they are allowed by law to keep.";
      case "PARTIALLY_COMPLETED":
        return "Only part of the request is recorded as done. Check what remains before deciding whether to take another step.";
      case "REJECTED":
        return "A refusal is recorded. Check the reply for the reason and review your escalation options before closing the request.";
      case "ESCALATION_RECOMMENDED":
        return "No satisfactory reply is recorded. You can prepare a summary to take to the relevant authority yourself. Nothing has been filed for you.";
      default:
        return "See the timeline for recorded submissions or delivery reports.";
    }
  }

  if (status === "CLOSED") {
    return "This request is closed, and queued sends and follow-ups were cancelled. But if sending had already started when it was closed, the message may still be delivered, and an accepted email cannot be recalled. If the outcome matters, check the timeline and provider records below.";
  }

  if (status === "BROKER_REQUESTED_VERIFICATION") {
    return "The broker says it needs verification before it can continue. Decide yourself what, if anything, to provide — see the verification step on this page.";
  }
  if (status === "NEEDS_USER_ACTION") {
    return "You need to do something before this request can continue. Follow the next step shown on this page.";
  }
  if (status === "FOLLOW_UP_SCHEDULED") {
    return "A follow-up draft is being prepared. You will check and approve it before it is sent.";
  }
  if (status === "FAILED") {
    return withEarlierSendClause(
      "Preparing or sending this message failed. Check the timeline for the reason, then fix the details and prepare a fresh draft, or close the request.",
      input,
      hasEarlierSend,
      simulatedRecordedDispatch
    );
  }

  const draftLead: Record<DraftFamilyStatus, string> = {
    DRAFT:
      "This draft/message is still being prepared and has not been sent. Finish the draft, then review and approve the exact text.",
    PREPARED:
      "This message text has been prepared and has not been sent yet. Review and approval are still needed before it can be sent.",
    AWAITING_USER_APPROVAL:
      "Waiting for you: check this exact message and approve it, or go back to editing the draft. This message has not been sent yet.",
    MANUAL_REVIEW_REQUIRED:
      "A safety check is needed before this message can be approved. Check the flagged points on the review page. This message has not been sent yet.",
    APPROVED:
      "This exact message is approved by you. Approval alone does not prove this message was sent — check the timeline below for what is recorded for it.",
  };
  return withEarlierSendClause(
    draftLead[status as DraftFamilyStatus],
    input,
    hasEarlierSend,
    simulatedRecordedDispatch
  );
}

function withEarlierSendClause(
  lead: string,
  input: StatusGuidanceInput,
  hasEarlierSend: boolean,
  simulatedRecordedDispatch: boolean
): string {
  if (!hasEarlierSend) return lead;
  if (input.isDemoBroker) {
    return `${lead} An earlier practice message was recorded for this request — see the timeline below.`;
  }
  if (simulatedRecordedDispatch) {
    return `${lead} An earlier simulated dispatch was recorded for this request — see the timeline below.`;
  }
  return `${lead} An earlier message for this request may already have been sent — see the timeline below.`;
}

/** Confirmation shown after recording a manual submission. */
export function manualSubmissionRecordedText(isDemoBroker: boolean): string {
  return isDemoBroker
    ? "Practice submission recorded. Nothing was sent to a real broker."
    : "Submission recorded. The dates you entered are not confirmation of receipt or removal — wait for a reply, or record one when it arrives.";
}

/** Describe only actions that the caller has actually made available. */
export function requestNextStep({
  status,
  followUpCount,
  uncertain,
  held,
  manual,
  review,
  followUp,
  awaitingReceipt,
}: {
  status: RequestStatus;
  followUpCount: number;
  uncertain: boolean;
  held: boolean;
  manual: boolean;
  review: boolean;
  followUp: boolean;
  awaitingReceipt: boolean;
}): string {
  if (uncertain) return "Check the delivery outcome";
  if (status === "CLOSED" || status === "COMPLETED") return "No follow-up needed";
  if (held) return "Sending stopped";
  if (manual) return "Ready for you to submit";
  if (review) return followUpCount ? "Review your follow-up draft" : "Review your draft";
  switch (status) {
    case "DRAFT":
      return "Finish your draft";
    case "APPROVED":
      return "Check the sending status";
    case "BROKER_REQUESTED_VERIFICATION":
      return "Review the verification request";
    case "ESCALATION_RECOMMENDED":
    case "REJECTED":
      return "Review the outcome";
    case "PARTIALLY_COMPLETED":
      return "Check what remains";
    case "NO_RESPONSE":
      return followUp ? "Ready to follow up" : "Check the response target";
    case "SENT":
    case "DELIVERED":
    case "WAITING_FOR_BROKER":
    case "FOLLOW_UP_SENT":
      return awaitingReceipt ? "Waiting for receipt or reply" : "Waiting for a reply";
    default:
      return "Check the message";
  }
}
