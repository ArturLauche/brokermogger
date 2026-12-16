import type { ConsentStatus, RequestSnapshot } from "@prisma/client";
import { AppError, isAppError } from "@/lib/core/errors";
import { prisma, type PrismaTransaction } from "@/lib/db/client";
import {
  assertEnvelopeMatchesRequest,
  readApprovalEnvelope,
  matchingPreviews,
  snapshotIdentifierSelect,
} from "@/lib/requests/envelope";
import {
  isAwaitingDraftReview,
  matchesApprovedSnapshot,
} from "@/lib/requests/actionAvailability";
import { canonicalJson } from "@/lib/security/crypto";
import { assertReviewedInputsCurrent, hasRequestIdentity } from "@/lib/requests/identity";
import { readSnapshotText } from "@/lib/requests/snapshot";
import type { ActorContext } from "@/lib/permissions/actor";
import { sendingIdentityInTx } from "./inboundMailboxes";
import { assertCurrentRecipient, assertCurrentTemplateInTx } from "./requestRoute";
import { assertCurrentLegalBasisInTx } from "./requestLegalEligibility";
import { assertPostalReplyInTx } from "./requestPostalReply";
import { assertCurrentProfileConsent, loadRequestForDecision } from "./requestDecision";

import { assertFollowUpCurrentInTx } from "./followUpGuard";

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
    select: { ...snapshotIdentifierSelect, maskedPreview: true },
  });
  // Recording a completed manual step never uses today's mailbox. The sealed
  // reply address stays part of the approval, even after the alias is retired.
  const history = purpose === "history" && request.channel !== "EMAIL";
  assertEnvelopeMatchesRequest(
    envelope,
    request,
    identifiers,
    request.profile,
    history || envelope.postalReply
      ? { fromAddress: envelope.fromAddress, replyTo: envelope.replyTo }
      : await sendingIdentityInTx(tx, request.userId)
  );
  assertReviewedInputsCurrent(snapshot.variables, request.profile, identifiers, purpose);
  // An older pending follow-up may still show the initial request's masks.
  // Never grant new approval against those fields or mutate an existing seal.
  if (
    !history &&
    (!hasRequestIdentity(request.profile) ||
      !request.profile.legalNameEnc ||
      !request.profile.contactEmailEnc ||
      (purpose === "approval" &&
        request.followUpCount > 0 &&
        canonicalJson(request.includedIdentifiers) !==
          canonicalJson(
            matchingPreviews(
              request.includedIdentifierIds,
              identifiers,
              envelope.postalReply
            )
          )))
  )
    throw new AppError({
      code: "CONFLICT",
      message: "The matching details changed. Regenerate the draft and review it again.",
    });
  const household = assertCurrentProfileConsent(request.profile);
  if (!history) {
    if (request.followUpCount > 0) await assertFollowUpCurrentInTx(tx, request);
    await assertCurrentLegalBasisInTx(tx, request);
    assertCurrentRecipient(request, snapshot.variables);
    await assertPostalReplyInTx(tx, request, envelope.postalReply);
    await assertCurrentTemplateInTx(tx, request, {
      templateVersionId: envelope.templateVersionId,
      followUpNumber: envelope.followUpNumber,
      followUpKind: request.templateVersion?.template.requestType,
      approvedManual: purpose === "download",
    });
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

/** Preflight the exact version displayed on the review or posting screen.
 * This is only a read. Approval, export and dispatch repeat their own checks. */
export async function messageUseBlocker(
  actor: ActorContext,
  requestId: string,
  snapshotId: string,
  purpose: "approval" | "download" | "record"
) {
  try {
    await prisma.$transaction(async (tx) => {
      const request = await loadRequestForDecision(
        tx,
        actor,
        requestId,
        purpose === "approval" ? "request:approve" : "request:recordOutcome"
      );
      if (request.currentSnapshotId !== snapshotId)
        throw new AppError({
          code: "CONFLICT",
          message: "This message has been replaced.",
        });
      if (purpose !== "approval") {
        if (
          request.status !== "NEEDS_USER_ACTION" ||
          request.channel === "EMAIL" ||
          (await tx.manualSubmission.findUnique({
            where: { snapshotId },
            select: { id: true },
          }))
        )
          throw new AppError({
            code: "CONFLICT",
            message: "This message is no longer waiting for manual submission.",
          });
        await readApprovedMessageInTx(
          tx,
          request,
          snapshotId,
          purpose === "record" ? "history" : "download"
        );
        return;
      }
      const snapshot = await tx.requestSnapshot.findFirst({
        where: { id: snapshotId, removalRequestId: request.id },
      });
      if (!snapshot || !isAwaitingDraftReview(request.status))
        throw new AppError({
          code: "CONFLICT",
          message: "This draft is no longer awaiting approval.",
        });
      const { envelope } = await readReviewedMessageInTx(tx, request, snapshot, purpose);
      if (!envelope.destination)
        throw new AppError({
          code: "BROKER_NOT_SENDABLE",
          message: "No broker destination is available.",
        });
    });
    return null;
  } catch (error) {
    if (!isAppError(error)) throw error;
    if (error.code === "CONFLICT" && error.details?.reason === "pending_reply")
      return "PENDING_REPLY" as const;
    switch (error.code) {
      case "CONSENT_INVALID":
      case "CONSENT_REQUIRED":
      case "LEGAL_RULE_UNAVAILABLE":
      case "BROKER_NOT_SENDABLE":
      case "CONFLICT":
        return error.code;
      default:
        throw error;
    }
  }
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
