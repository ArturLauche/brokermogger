import type { ConsentStatus, RequestSnapshot } from "@prisma/client";
import { AppError } from "@/lib/core/errors";
import type { PrismaTransaction } from "@/lib/db/client";
import {
  assertEnvelopeMatchesRequest,
  readApprovalEnvelope,
  currentSendingIdentity,
  snapshotIdentifierSelect,
} from "@/lib/requests/envelope";
import { matchesApprovedSnapshot } from "@/lib/requests/actionAvailability";
import { readSnapshotText } from "@/lib/requests/snapshot";
import { sendingIdentityInTx } from "./inboundMailboxes";
import { assertCurrentRecipient, assertCurrentTemplateInTx } from "./requestRoute";
import { assertCurrentLegalBasisInTx } from "./requestLegalEligibility";
import { assertPostalReplyInTx } from "./requestPostalReply";
import {
  assertCurrentProfileConsent,
  type loadRequestForDecision,
} from "./requestDecision";

type Decision = Awaited<ReturnType<typeof loadRequestForDecision>>;

/** The caller holds account, profile, request and broker locks. Only recording an
 * already submitted letter or reading its history can skip the live route. */
export async function readReviewedMessageInTx(
  tx: PrismaTransaction,
  request: Decision,
  snapshot: RequestSnapshot,
  purpose: "approval" | "dispatch" | "download" | "history"
) {
  const envelope = readApprovalEnvelope(snapshot);
  const text = readSnapshotText(snapshot);
  const identifiers = await tx.profileIdentifier.findMany({
    where: {
      profileId: request.profileId,
      id: { in: request.includedIdentifierIds },
      deletedAt: null,
    },
    select: snapshotIdentifierSelect,
  });
  assertEnvelopeMatchesRequest(
    envelope,
    request,
    identifiers,
    request.profile,
    envelope.postalReply
      ? currentSendingIdentity()
      : await sendingIdentityInTx(tx, request.userId)
  );
  const household = assertCurrentProfileConsent(request.profile);
  if (purpose !== "history") {
    await assertCurrentLegalBasisInTx(tx, request);
    assertCurrentRecipient(request, snapshot.variables);
    await assertPostalReplyInTx(tx, request, envelope.postalReply);
    await assertCurrentTemplateInTx(tx, request, {
      templateVersionId: envelope.templateVersionId,
      followUpNumber: envelope.followUpNumber,
      followUpKind: request.templateVersion?.template.requestType,
      approvedManual: purpose === "download",
    });
  } else if (envelope.postalReply) {
    await assertPostalReplyInTx(tx, request, envelope.postalReply);
  }
  return { envelope, text, household };
}

export async function readApprovedMessageInTx(
  tx: PrismaTransaction,
  request: Decision,
  snapshotId: string,
  purpose: "dispatch" | "download" | "history"
) {
  const snapshot = await tx.requestSnapshot.findFirst({
    where: { id: snapshotId, removalRequestId: request.id },
  });
  if (!snapshot || !matchesApprovedSnapshot(request, snapshot))
    throw new AppError({
      code: "CONFLICT",
      message: "This message requires fresh approval of its complete envelope.",
    });
  const { envelope, text, household } = await readReviewedMessageInTx(
    tx,
    request,
    snapshot,
    purpose
  );
  const proof = await findCurrentApprovalProofInTx(tx, {
    request,
    consentStatus: request.profile.consentStatus,
    householdConsentId: household?.id,
    envelopeHash: snapshot.envelopeHash,
    now: new Date(),
  });
  if (!proof)
    throw new AppError({
      code: "CONSENT_INVALID",
      message: "The approval proof is no longer valid. Review the message again.",
    });
  return { snapshot, envelope, text, proof };
}

/** Check the recorded approval without loading or decrypting the request envelope. */
export async function findCurrentApprovalProofInTx(
  tx: PrismaTransaction,
  input: {
    request: {
      id: string;
      userId: string;
      profileId: string;
      approvalConsentRecordId: string | null;
    };
    consentStatus: ConsentStatus;
    householdConsentId: string | undefined;
    envelopeHash: string | null;
    now: Date;
  }
) {
  const { request, consentStatus, householdConsentId, envelopeHash, now } = input;
  if (!request.approvalConsentRecordId || !envelopeHash) return null;
  return tx.consentRecord.findFirst({
    where: {
      id: request.approvalConsentRecordId,
      actorUserId: request.userId,
      removalRequestId: request.id,
      profileId: request.profileId,
      purpose: "REQUEST_SUBMISSION",
      revokedAt: null,
      status: consentStatus,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      ...(householdConsentId ? { householdConsentId } : {}),
      evidence: { path: ["envelopeHash"], equals: envelopeHash },
    },
  });
}
