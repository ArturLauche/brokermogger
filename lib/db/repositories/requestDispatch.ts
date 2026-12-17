import { lockJobLeaseInTx } from "./jobLease";
import { createNotificationInTx } from "./notifications";
import type { PrismaTransaction } from "@/lib/db/client";
import { prisma } from "@/lib/db/client";
import { confirmedRequestCoverage, requestCoverage } from "@/lib/brokers/coverage";
import { evaluateBrokerSendable, preferredContact } from "@/lib/brokers/sendable";
import { env } from "@/lib/config/env";
import { SETTINGS } from "@/lib/config/systemSettings";
import { AppError, type AppErrorCode } from "@/lib/core/errors";
import { assertAdminSendingEnabled, assertOutboundAllowed } from "@/lib/email/guards";
import type { EmailMessage, SendResult } from "@/lib/email/types";
import { validateOutboundMessage } from "@/lib/email/validate";
import { parseJobPayload } from "@/lib/jobs/payloads";
import type { JobLease } from "@/lib/jobs/types";
import type { ActorContext } from "@/lib/permissions/actor";
import { needsDeliveryReconciliation } from "@/lib/requests/dispatchPolicy";
import { sha256Hex } from "@/lib/security/crypto";
import { requeueUnmatchedDeliveryInTx } from "./deliveryEvents";
import { calculateResponseTargetInTx } from "./responseTargets";

import { readApprovedMessageInTx } from "./requestApprovedMessage";
import { loadRequestForDecision } from "./requestDecision";
import { applyRequestStatusInTx } from "./requests";

async function leaseInTx(tx: PrismaTransaction, job: JobLease, requestId: string) {
  const lease = await lockJobLeaseInTx(tx, job, "SEND_REQUEST", {
    removalRequestId: requestId,
  });
  return lease?.relatedRequestId === requestId
    ? parseJobPayload("SEND_REQUEST", lease.payloadJson)
    : null;
}

export interface DispatchCommand {
  requestId: string;
  snapshotId: string;
  attempt: number;
  job: JobLease;
}
export type DispatchPreparation =
  | { kind: "stopped"; message: string }
  | {
      kind: "ready";
      ledgerId: string;
      brokerId: string;
      message: EmailMessage;
      firstAttempt: boolean;
    };

const HOLD_REASONS: Partial<Record<AppErrorCode, string>> = {
  CONFLICT:
    "The approved message no longer matches the current profile or delivery settings. Regenerate it and review the complete message again.",
  CONSENT_REQUIRED:
    "Current profile consent is required. Complete the profile or renew household consent before preparing another message.",
  CONSENT_INVALID:
    "Profile or approval consent is no longer valid. Renew it, then regenerate and review the message.",
  BROKER_NOT_SENDABLE:
    "The approved broker contact is no longer eligible. Check the broker’s contact details before regenerating the message.",
  LEGAL_RULE_UNAVAILABLE:
    "The legal basis was withdrawn, expired or replaced. Prepare and review a fresh draft using the current rules.",
  EXTERNAL_SENDING_DISABLED:
    "The operator has switched off broker sending. Once sending is available, review a fresh draft before queuing it again.",
  MANUAL_REVIEW_REQUIRED: "The message needs a fresh review before it can be sent.",
  UNSAFE_INPUT:
    "The message did not pass outbound validation. Regenerate and review its text.",
  VALIDATION_FAILED:
    "The message did not pass outbound validation. Regenerate and review its text.",
};

/** A rejected live gate cannot leave an approval silently stranded in the queue. */
export async function holdBlockedDispatch(
  actor: ActorContext,
  input: DispatchCommand,
  code: AppErrorCode
) {
  const reason = HOLD_REASONS[code];
  if (!reason) return null;
  return prisma.$transaction(async (tx) => {
    const request = await loadRequestForDecision(
      tx,
      actor,
      input.requestId,
      "request:send"
    );
    const leased = await leaseInTx(tx, input.job, request.id);
    if (
      !leased ||
      leased.snapshotId !== input.snapshotId ||
      leased.attempt !== input.attempt ||
      request.status !== "APPROVED" ||
      request.currentSnapshotId !== input.snapshotId
    )
      return null;
    const uncertain = await tx.outboundEmail.count({
      where: {
        removalRequestId: request.id,
        dispatchState: { in: ["DISPATCHING", "AMBIGUOUS", "RECONCILIATION_REQUIRED"] },
      },
    });
    const message = uncertain
      ? `${reason} A previous provider attempt has an uncertain outcome. Check provider records before preparing another message; an accepted email cannot be recalled.`
      : `${reason} This queued attempt was stopped before contacting the provider.`;
    await applyRequestStatusInTx(tx, {
      requestId: request.id,
      from: "APPROVED",
      to: "NEEDS_USER_ACTION",
      actor: "SYSTEM",
      actorUserId: null,
      message,
      cancelPendingJobTypes: ["SEND_REQUEST"],
    });
    await tx.removalRequest.update({
      where: { id: request.id },
      data: {
        approvedSnapshotId: null,
        approvedEnvelopeHash: null,
        approvalConsentRecordId: null,
      },
    });
    await createNotificationInTx(tx, {
      userId: request.userId,
      profileId: request.profileId,
      removalRequestId: request.id,
      type: "APPROVAL_NEEDED",
      severity: "ACTION_REQUIRED",
      title: "Sending needs your attention",
      body: message,
      actionUrl: `/requests/${request.id}`,
      dedupeKey: `dispatch-held:${input.job.id}`,
    });
    return message;
  });
}

/** Marks the start of dispatch only after re-reading all live gates in one transaction. */
export async function beginApprovedDispatch(
  actor: ActorContext,
  input: DispatchCommand,
  reserveDispatch = true
): Promise<DispatchPreparation> {
  return prisma.$transaction(
    async (tx) => {
      const request = await loadRequestForDecision(
        tx,
        actor,
        input.requestId,
        "request:send"
      );
      const leased = await leaseInTx(tx, input.job, request.id);
      if (
        !leased ||
        leased.snapshotId !== input.snapshotId ||
        leased.attempt !== input.attempt
      )
        return { kind: "stopped", message: "The send job no longer holds its lease." };
      if (request.status !== "APPROVED")
        return {
          kind: "stopped",
          message: "This request is no longer queued for dispatch.",
        };
      const { snapshot, envelope, text, proof } = await readApprovedMessageInTx(
        tx,
        request,
        input.snapshotId,
        "dispatch"
      );
      const purpose = envelope.followUpNumber > 0 ? "BROKER_FOLLOW_UP" : "BROKER_REQUEST";
      const ledger = await tx.outboundEmail.findUnique({
        where: {
          removalRequestId_purpose_attempt: {
            removalRequestId: request.id,
            purpose,
            attempt: input.attempt,
          },
        },
      });
      if (
        !ledger ||
        ledger.snapshotId !== snapshot.id ||
        ledger.approvalEnvelopeHash !== snapshot.envelopeHash ||
        ledger.approvalConsentRecordId !== proof.id ||
        ledger.bodyHash !== sha256Hex(text.body) ||
        !ledger.idempotencyKey
      )
        throw new AppError({
          code: "CONFLICT",
          message: "The queued send does not match this approval.",
        });
      if (ledger.dispatchState === "ACCEPTED" || ledger.dispatchState === "CANCELLED")
        return { kind: "stopped", message: "This send attempt has already concluded." };
      if (
        ledger.dispatchState === "RECONCILIATION_REQUIRED" ||
        needsDeliveryReconciliation(ledger.dispatchStartedAt)
      ) {
        await tx.outboundEmail.update({
          where: { id: ledger.id },
          data: {
            dispatchState: "RECONCILIATION_REQUIRED",
            dispatchToken: null,
            lastError:
              "The safe provider replay window has ended. Confirm the provider outcome before taking further action.",
          },
        });
        await applyRequestStatusInTx(tx, {
          requestId: request.id,
          from: "APPROVED",
          to: "NEEDS_USER_ACTION",
          actor: "SYSTEM",
          actorUserId: null,
          message:
            "Delivery is uncertain and the provider’s idempotency window has ended. Automatic sending stopped. Check provider records; starting another message may duplicate a request.",
        });
        return {
          kind: "stopped",
          message: "Provider reconciliation is required; no automatic retry was sent.",
        };
      }
      const configuredProvider =
        env.EMAIL_PROVIDER === "mock"
          ? "MOCK"
          : env.EMAIL_PROVIDER === "sandbox"
            ? "SANDBOX"
            : "RESEND";
      if (ledger.provider !== configuredProvider)
        throw new AppError({
          code: "CONFLICT",
          message: "The email provider changed after approval. Prepare a fresh message.",
        });
      if (env.EMAIL_PROVIDER !== "mock") {
        const contact = preferredContact(request.broker);
        const decision = evaluateBrokerSendable({
          ...request.broker,
          contactMethods: contact?.isVerified ? [contact] : [],
          hasJurisdictionCoverage: confirmedRequestCoverage(
            requestCoverage(request.broker.jurisdictionCoverage, request.jurisdictionId),
            request.requestType
          ),
        });
        if (!decision.sendable)
          throw new AppError({
            code: "BROKER_NOT_SENDABLE",
            message: decision.reasons[0] ?? "This broker is not eligible for sending.",
          });
      }
      assertOutboundAllowed(purpose);
      // Sending switches deliberately bypass the general settings cache.
      const setting = await tx.systemSetting.findUnique({
        where: { key: SETTINGS.sendingEnabledByAdmin.key },
        select: { valueJson: true },
      });
      const settingValue = SETTINGS.sendingEnabledByAdmin.schema.safeParse(
        setting?.valueJson ?? false
      );
      assertAdminSendingEnabled(purpose, settingValue.success && settingValue.data);
      const message = validateOutboundMessage({
        to: { address: envelope.destination! },
        replyTo: envelope.replyTo,
        subject: text.subject,
        text: text.body,
        purpose,
        idempotencyKey: ledger.idempotencyKey,
        tags: { purpose: purpose.toLowerCase(), attempt: String(input.attempt) },
      });
      if (message.text !== text.body || message.subject !== text.subject)
        throw new AppError({
          code: "CONFLICT",
          message: "The message requires normalization. Regenerate it before approval.",
        });
      if (
        reserveDispatch &&
        ledger.dispatchState === "DISPATCHING" &&
        ledger.dispatchToken === input.job.leaseToken
      )
        return {
          kind: "stopped",
          message: "This worker has already started the provider operation.",
        };
      // Lock the ledger before sampling the lease again. Template validation
      // and the reservation itself can wait while this transaction prevents
      // the worker from renewing its job. Do not overwrite a changed attempt.
      if (reserveDispatch) {
        const [current] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "OutboundEmail"
          WHERE id = ${ledger.id} AND "dispatchState"::text = ${ledger.dispatchState}
            AND "dispatchToken" IS NOT DISTINCT FROM ${ledger.dispatchToken}
          FOR UPDATE
        `;
        if (!current)
          return { kind: "stopped", message: "This send attempt has changed." };
      }
      if (!(await leaseInTx(tx, input.job, request.id)))
        return { kind: "stopped", message: "The send job no longer holds its lease." };
      if (reserveDispatch)
        await tx.outboundEmail.update({
          where: { id: ledger.id },
          data: {
            dispatchState: "DISPATCHING",
            dispatchToken: input.job.leaseToken,
            dispatchStartedAt: ledger.dispatchStartedAt ?? new Date(),
            lastDispatchAt: new Date(),
            lastError: null,
          },
        });
      return {
        kind: "ready",
        ledgerId: ledger.id,
        brokerId: request.brokerId,
        message,
        firstAttempt: ledger.dispatchStartedAt === null,
      };
    },
    { timeout: 15_000 }
  );
}

/** A provider receipt and the status trail commit together, fenced by the current lease. */
export async function finishApprovedDispatch(
  input: DispatchCommand & { ledgerId: string; result: SendResult }
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    // Serialize with close/erase without relying on an actor captured before sending.
    const ref = await tx.removalRequest.findFirst({
      where: { id: input.requestId, deletedAt: null },
      select: { userId: true },
    });
    if (!ref) return false;
    await tx.$executeRaw`SELECT 1 FROM "User" WHERE id = ${ref.userId} FOR UPDATE`;
    await tx.$executeRaw`SELECT 1 FROM "RemovalRequest" WHERE id = ${input.requestId} FOR UPDATE`;
    if (!(await leaseInTx(tx, input.job, input.requestId))) return false;
    const request = await tx.removalRequest.findFirst({
      where: {
        id: input.requestId,
        deletedAt: null,
        user: { status: "ACTIVE", deletionRequestedAt: null },
      },
      include: { user: { select: { timezone: true } } },
    });
    if (!request) return false;
    const changed = await tx.outboundEmail.updateMany({
      where: {
        id: input.ledgerId,
        dispatchToken: input.job.leaseToken,
        dispatchState: "DISPATCHING",
      },
      data: {
        dispatchState: "ACCEPTED",
        dispatchToken: null,
        status: input.result.dispatched ? "SENT" : "SUPPRESSED",
        providerMessageId: input.result.providerMessageId,
        sentAt: input.result.sentAt,
        metadata: {
          dispatched: input.result.dispatched,
          capturedLocally: input.result.provider === "MOCK",
        },
      },
    });
    if (changed.count !== 1) return false;
    if (
      input.result.dispatched &&
      input.result.provider !== "MOCK" &&
      input.result.providerMessageId
    ) {
      await requeueUnmatchedDeliveryInTx(
        tx,
        request.userId,
        input.result.providerMessageId
      );
    }
    const simulated = input.result.provider === "MOCK";
    const sent = input.result.dispatched || simulated;
    if (
      request.status === "APPROVED" &&
      request.approvedSnapshotId === input.snapshotId
    ) {
      await applyRequestStatusInTx(tx, {
        requestId: request.id,
        from: "APPROVED",
        to: "SENT",
        actor: "SYSTEM",
        actorUserId: null,
        message: simulated
          ? "Approved message captured locally for simulation. Nothing left the instance."
          : "The email provider accepted the approved message.",
      });
      await tx.removalRequest.update({
        where: { id: request.id },
        data: {
          // Follow-ups are new messages, not a new initial response period.
          ...(sent ? { sentAt: request.sentAt ?? input.result.sentAt } : {}),
          ...(!request.sentAt && sent
            ? await calculateResponseTargetInTx(tx, {
                requestId: request.id,
                snapshotId: input.snapshotId,
                dispatchedAt: input.result.sentAt,
                simulated: input.result.provider !== "RESEND",
                timeZone: request.user.timezone,
              })
            : {}),
        },
      });
      await applyRequestStatusInTx(tx, {
        requestId: request.id,
        from: "SENT",
        to: sent ? "WAITING_FOR_BROKER" : "FAILED",
        actor: "SYSTEM",
        actorUserId: null,
        message: simulated
          ? "Simulated dispatch complete. A response can be recorded to exercise the workflow."
          : sent
            ? "Awaiting a broker reply. Acceptance does not guarantee delivery or removal."
            : "The provider suppressed delivery.",
      });
      await createNotificationInTx(tx, {
        userId: request.userId,
        profileId: request.profileId,
        removalRequestId: request.id,
        type: "REQUEST_SENT",
        title: simulated
          ? "Dispatch simulated"
          : sent
            ? "Request sent"
            : "Request not sent",
        body: simulated
          ? "Your approved request was captured locally. Nothing left the instance."
          : sent
            ? "The provider accepted your approved message. Delivery will be tracked separately."
            : "Check the request for the next step.",
        actionUrl: `/requests/${request.id}`,
        dedupeKey: `request-sent:${input.ledgerId}`,
      });
    }
    return true;
  });
}

export async function recordAmbiguousDispatch(
  input: DispatchCommand & { ledgerId: string }
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    if (!(await leaseInTx(tx, input.job, input.requestId))) return false;
    const changed = await tx.outboundEmail.updateMany({
      where: {
        id: input.ledgerId,
        dispatchToken: input.job.leaseToken,
        dispatchState: "DISPATCHING",
      },
      data: {
        dispatchState: "AMBIGUOUS",
        dispatchToken: null,
        lastError:
          "The provider outcome is uncertain. Only the same immutable message may be replayed within its safe idempotency window.",
      },
    });
    return changed.count === 1;
  });
}
