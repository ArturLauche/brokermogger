import { availableProof, ownedEvidenceLinks } from "./evidenceScope";
import { hasDemoOrigin } from "@/lib/brokers/sendable";
import type { Prisma } from "@prisma/client";
import { decryptField, encryptField } from "@/lib/security/crypto";
import type { PrismaTransaction } from "@/lib/db/client";
import { originalManualSubmission, type SubmissionReference } from "./responseTargets";
import {
  findingBlocker,
  findingOutcome,
  type FindingOutcome,
  type SubmittedRequest,
  type FindingSource,
} from "@/lib/responses/findings";

/** Use the same submission proof for the review screen and the locked write. */
export async function accessFindingBlocker(
  db: Pick<PrismaTransaction, "manualSubmission" | "outboundEmail">,
  request: SubmittedRequest & SubmissionReference & { metadata: Prisma.JsonValue },
  response: FindingSource,
  hasSource: boolean
) {
  const check = await findingEligibility(db, request);
  return check(response, hasSource);
}

/** Resolve submission proof once per request, including summaries with several replies. */
export async function findingEligibility(
  db: Pick<PrismaTransaction, "manualSubmission" | "outboundEmail">,
  request: SubmittedRequest & SubmissionReference & { metadata: Prisma.JsonValue }
): Promise<(response: FindingSource, hasSource: boolean) => string | null> {
  const manual = request.sentAt ? await originalManualSubmission(db, request) : null;
  // Before deadline snapshots were recorded a later manual submission can
  // coexist with an earlier email. Only use a manual day matching the first send.
  const manualDay =
    manual &&
    (request.deadlineSnapshotId ||
      manual.submittedOn.getTime() === request.sentAt?.getTime())
      ? manual.submittedOn
      : null;
  if (hasDemoOrigin(request.metadata))
    return () => "This request was prepared for practice. It cannot establish a finding.";
  // A legacy estimate or sent timestamp alone cannot distinguish a real email
  // from a simulation. Only the original dispatch counts, never a later reminder.
  if (
    request.sentAt &&
    !manualDay &&
    (!request.deadlineBasis || request.deadlineBasis === "LEGACY_ESTIMATE")
  ) {
    const original = await db.outboundEmail.findFirst({
      where: {
        removalRequestId: request.id,
        userId: request.userId,
        purpose: "BROKER_REQUEST",
        provider: "RESEND",
        dispatchState: "ACCEPTED",
        sentAt: request.sentAt,
        snapshotId: request.deadlineSnapshotId ?? { not: null },
      },
      select: { id: true },
    });
    if (!original)
      return () =>
        "The original submission cannot be verified. A practice or simulated request cannot establish a finding.";
  }
  return (response, hasSource) => findingBlocker(request, response, hasSource, manualDay);
}

/** Metadata selectors keep private letter contents out of summaries and exports. */
export const findingSelect = {
  id: true,
  revision: true,
  reviewRevision: true,
  createdAt: true,
  outcomeEnc: true,
} satisfies Prisma.AccessFindingSelect;
type Row = Prisma.AccessFindingGetPayload<{ select: typeof findingSelect }>;

function context(id: string) {
  return { table: "AccessFinding", column: "outcomeEnc", recordId: id };
}

export function sealOutcome(eventId: string, outcome: FindingOutcome) {
  return encryptField(outcome, context(eventId));
}

export function readFinding({ outcomeEnc, ...row }: Row) {
  return {
    ...row,
    outcome: findingOutcome.parse(decryptField(outcomeEnc, context(row.id))),
  };
}

/** File-only findings expire with the evidence, even before a purge worker runs. */
export function visibleFindingSource(
  userId: string,
  requestId?: string
): Prisma.AccessFindingWhereInput {
  return {
    OR: [
      { sourceFileId: null },
      {
        sourceFile: {
          ...ownedEvidenceLinks(userId),
          ...availableProof(userId),
          removalRequestId: requestId ?? { not: null },
        },
      },
    ],
  };
}
