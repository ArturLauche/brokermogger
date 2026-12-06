import type {
  DispatchState,
  RemovalRequest,
  RequestStatus,
  RequestType,
} from "@prisma/client";

import { canTransition } from "./stateMachine";

export const UNCERTAIN_DISPATCH_STATES: DispatchState[] = [
  "DISPATCHING",
  "AMBIGUOUS",
  "RECONCILIATION_REQUIRED",
];

export function isAwaitingDraftReview(status: RequestStatus) {
  return status === "AWAITING_USER_APPROVAL" || status === "MANUAL_REVIEW_REQUIRED";
}

type Approval = Pick<
  RemovalRequest,
  | "userId"
  | "currentSnapshotId"
  | "approvedSnapshotId"
  | "approvedByUserId"
  | "approvedEnvelopeHash"
  | "approvalConsentRecordId"
>;
type Snapshot = { id: string; envelopeHash: string | null };

export function matchesApprovedSnapshot(request: Approval, snapshot: Snapshot) {
  return Boolean(
    snapshot.envelopeHash &&
    request.currentSnapshotId === snapshot.id &&
    request.approvedSnapshotId === snapshot.id &&
    request.approvedEnvelopeHash === snapshot.envelopeHash &&
    request.approvalConsentRecordId &&
    request.approvedByUserId === request.userId
  );
}

export function hasCurrentManualApproval(
  request: Approval & Pick<RemovalRequest, "channel" | "status" | "approvedAt">,
  snapshot: Snapshot | undefined,
  currentSnapshotSubmitted: boolean
): boolean {
  return Boolean(
    request.channel !== "EMAIL" &&
    request.status === "NEEDS_USER_ACTION" &&
    request.approvedAt &&
    snapshot &&
    !currentSnapshotSubmitted &&
    matchesApprovedSnapshot(request, snapshot)
  );
}

type FollowUpRequest = Pick<RemovalRequest, "status" | "sentAt" | "followUpCount"> & {
  templateVersion: { template: { requestType: RequestType } } | null;
};

export function followUpBlocker(request: FollowUpRequest, limit: number) {
  if (request.templateVersion?.template.requestType === "FINAL_REMINDER") return "final";
  if (request.followUpCount >= limit) return "limit";
  if (!request.sentAt) return "submission";
  return null;
}

export function canOfferFollowUp(
  request: FollowUpRequest,
  limit: number,
  uncertainDispatch: boolean
) {
  return (
    !followUpBlocker(request, limit) &&
    !uncertainDispatch &&
    canTransition(request.status, "FOLLOW_UP_SCHEDULED", "USER")
  );
}
