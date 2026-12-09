import type { DeadlineBasis, RequestStatus } from "@prisma/client";

/**
 * Evidence-aware guidance sentence for a request status.
 *
 * Some statuses are reached by simulation or practice as well as by real
 * submission (a captured mock email and a practice manual submission both
 * land in WAITING_FOR_BROKER), so the status alone must never be read as
 * proof that a real broker was contacted. The caller passes only facts the
 * request page already has: whether the broker is a fictional practice
 * entry, how the response deadline was based, and whether real submission
 * evidence (a recorded manual submission, a recorded receipt, or a
 * confirmed reply) exists. Real evidence wins over a later simulation:
 * a simulated basis never masks an earlier real submission.
 */
export interface StatusGuidanceInput {
  status: RequestStatus;
  /** Fictional demo broker: every submission is practice only. */
  isDemoBroker: boolean;
  deadlineBasis: DeadlineBasis | null;
  /** A manual submission recorded on a non-demo broker counts as real evidence. */
  manualSubmissionCount: number;
  hasConfirmedResponse: boolean;
  sentAt: boolean;
  followUpCount: number;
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

export function requestStatusGuidance(input: StatusGuidanceInput): string {
  const { status } = input;
  const hasRealEvidence =
    !input.isDemoBroker &&
    (input.manualSubmissionCount > 0 ||
      input.deadlineBasis === "RECORDED_RECEIPT" ||
      input.hasConfirmedResponse);
  const isSimulatedOnly =
    !hasRealEvidence &&
    (input.isDemoBroker || input.deadlineBasis === "SIMULATED_DISPATCH");
  const hasEarlierSend =
    input.sentAt || input.manualSubmissionCount > 0 || input.followUpCount > 0;

  if (isSimulatedOnly && SENT_FAMILY.includes(status)) {
    return input.isDemoBroker
      ? "Practice request with a fictional broker: this status only tracks your practice run. Nothing was sent to a real broker, so no real reply is expected."
      : "Simulated email only: this status tracks a practice run captured locally or in a test mailbox. Nothing was sent to a real broker, so no real reply is expected. Record a reply only to practise the workflow.";
  }

  if (SENT_FAMILY.includes(status)) {
    if (!hasRealEvidence) {
      return "This status is recorded, but the evidence on file is not shown here. Check the timeline below for what is actually recorded — a waiting status alone is not proof that a real broker was contacted, received anything, or removed any data.";
    }
    switch (status) {
      case "WAITING_FOR_BROKER":
        return input.manualSubmissionCount > 0
          ? "You recorded submitting this message yourself. That is not confirmation that the broker received it or removed any data — wait for a reply, or record one when it arrives."
          : "The email provider accepted this message. That does not prove the broker received or read it — wait for a reply.";
      case "SENT":
        return input.manualSubmissionCount > 0
          ? "A submission of this message is recorded as sent. That is not proof the broker received or read it — check the timeline for the evidence on file."
          : "The email provider accepted this message. That does not prove the broker received or read it — check the timeline for the evidence on file.";
      case "DELIVERED":
        return "Delivery was reported by the provider. That does not confirm the broker read the message or removed any data — wait for a reply.";
      case "FOLLOW_UP_SENT":
        return "A follow-up message is recorded as sent. Wait for a reply to the original request or the follow-up.";
      case "NO_RESPONSE":
        return "The expected reply date has passed and no reply is recorded yet. You can prepare a follow-up or an escalation summary, or close the request.";
      case "COMPLETED":
        return "A completed outcome is recorded. That does not guarantee all data was removed — brokers may keep data they are allowed by law to keep.";
      case "PARTIALLY_COMPLETED":
        return "Only part of the request is recorded as done. Check what remains, then follow up, prepare an escalation summary, or close the request.";
      case "REJECTED":
        return "The broker refused the request, or a refusal was recorded. You can prepare a follow-up or an escalation summary, or close the request.";
      case "ESCALATION_RECOMMENDED":
        return "No satisfactory reply is recorded. You can prepare a summary to take to the relevant authority yourself. Nothing has been filed for you.";
      default:
        return "See the timeline below for what is recorded for this request.";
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
      isSimulatedOnly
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
    isSimulatedOnly
  );
}

function withEarlierSendClause(
  lead: string,
  input: StatusGuidanceInput,
  hasEarlierSend: boolean,
  isSimulatedOnly: boolean
): string {
  if (!hasEarlierSend) return lead;
  if (input.isDemoBroker) {
    return `${lead} An earlier practice message was recorded for this request — see the timeline below.`;
  }
  if (isSimulatedOnly) {
    return `${lead} An earlier simulated message was recorded for this request — see the timeline below.`;
  }
  return `${lead} An earlier message for this request may already have been sent — see the timeline below.`;
}

/** Confirmation shown after recording a manual submission. */
export function manualSubmissionRecordedText(isDemoBroker: boolean): string {
  return isDemoBroker
    ? "Practice submission recorded. Nothing was sent to a real broker."
    : "Submission recorded. The dates you entered are not confirmation of receipt or removal — wait for a reply, or record one when it arrives.";
}
