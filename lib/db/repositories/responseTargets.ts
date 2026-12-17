import type { Prisma, RemovalRequest } from "@prisma/client";
import type { PrismaTransaction } from "@/lib/db/client";
import { NotFoundError } from "@/lib/core/errors";
import { responseTarget } from "@/lib/jurisdiction/deadlines";

export type SubmissionReference = Pick<
  RemovalRequest,
  "id" | "userId" | "deadlineSnapshotId" | "deadlineBasis" | "sentAt"
>;

export type SubmissionReader = Pick<
  PrismaTransaction,
  "requestSnapshot" | "outboundEmail"
>;

function isInitialLetter(variables: Prisma.JsonValue) {
  if (!variables || typeof variables !== "object" || Array.isArray(variables))
    return false;
  // Initial drafts before follow-up support have no number. An edit can give
  // the original letter a later version, so version 1 is not a reliable test.
  const number = variables.followUpNumber;
  return number === undefined || number === "0" || number === 0;
}

/** A new receipt needs the actual delivery record. A finding can also rely on
 * a verified, pinned response clock after the email ledger expires. In both
 * cases check the immutable initial letter, including on previously corrected clocks. */
export async function originalSubmission(
  db: SubmissionReader,
  request: SubmissionReference,
  purpose: "receipt" | "finding"
) {
  const { sentAt, deadlineSnapshotId, deadlineBasis } = request;
  if (!sentAt || deadlineBasis === "SIMULATED_DISPATCH") return null;
  const retainedClock =
    purpose === "finding" &&
    deadlineSnapshotId !== null &&
    deadlineBasis !== null &&
    deadlineBasis !== "LEGACY_ESTIMATE";
  const email = retainedClock
    ? null
    : await db.outboundEmail.findFirst({
        where: {
          removalRequestId: request.id,
          userId: request.userId,
          purpose: "BROKER_REQUEST",
          provider: "RESEND",
          dispatchState: "ACCEPTED",
          sentAt,
          snapshotId: deadlineSnapshotId ?? { not: null },
        },
        orderBy: { id: "asc" },
        select: { snapshotId: true },
      });
  const snapshotId = deadlineSnapshotId ?? email?.snapshotId;
  // A legacy manual request may have several submissions on the same day.
  // Read only snapshot metadata and require the exact original UTC date below.
  const candidates = await db.requestSnapshot.findMany({
    where: {
      removalRequestId: request.id,
      erasedAt: null,
      ...(snapshotId
        ? { id: snapshotId }
        : {
            manualSubmission: {
              removalRequestId: request.id,
              recordedByUserId: request.userId,
              submittedOn: sentAt,
            },
          }),
    },
    // Snapshot version is unique within a request, including imported ties.
    orderBy: { version: "asc" },
    select: {
      id: true,
      variables: true,
      manualSubmission: {
        select: { removalRequestId: true, recordedByUserId: true, submittedOn: true },
      },
    },
  });
  const initial = candidates.find(({ variables }) => isInitialLetter(variables));
  if (!initial) return null;
  const manual = initial.manualSubmission;
  if (manual) {
    if (
      manual.removalRequestId !== request.id ||
      manual.recordedByUserId !== request.userId ||
      manual.submittedOn.getTime() !== sentAt.getTime()
    )
      return null;
    return { snapshotId: initial.id, manualDay: manual.submittedOn, sentAt };
  }
  if (!retainedClock && email?.snapshotId !== initial.id) return null;
  return { snapshotId: initial.id, manualDay: null, sentAt };
}

/** Calculate from the submitted snapshot's immutable legal version, never today's catalogue. */
export async function calculateResponseTargetInTx(
  tx: PrismaTransaction,
  input: Omit<Parameters<typeof responseTarget>[0], "policy"> & {
    requestId: string;
    snapshotId: string;
  }
) {
  const snapshot = await tx.requestSnapshot.findFirst({
    where: { id: input.snapshotId, removalRequestId: input.requestId, erasedAt: null },
    select: { legalRuleVersionId: true },
  });
  if (!snapshot) throw new NotFoundError("The submitted message is unavailable.");
  const rule = snapshot.legalRuleVersionId
    ? await tx.legalRuleVersion.findUnique({
        where: { id: snapshot.legalRuleVersionId },
        select: { deadlineRule: true },
      })
    : null;
  return {
    ...responseTarget({ ...input, policy: rule?.deadlineRule }),
    deadlineSnapshotId: input.snapshotId,
  };
}
