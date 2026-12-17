import { availableProof, ownedEvidenceLinks } from "./evidenceScope";
import { hasDemoOrigin } from "@/lib/brokers/sendable";
import type { Prisma } from "@prisma/client";
import { decryptField, encryptField } from "@/lib/security/crypto";
import {
  originalSubmission,
  type SubmissionReader,
  type SubmissionReference,
} from "./responseTargets";
import {
  findingBlocker,
  findingOutcome,
  type FindingOutcome,
  type SubmittedRequest,
  type FindingSource,
} from "@/lib/responses/findings";

/** Use the same submission proof for the review screen and the locked write. */
export async function accessFindingBlocker(
  db: SubmissionReader,
  request: SubmittedRequest & SubmissionReference & { metadata: Prisma.JsonValue },
  response: FindingSource,
  hasSource: boolean
) {
  const check = await findingEligibility(db, request);
  return check(response, hasSource);
}

/** Resolve submission proof once per request, including summaries with several replies. */
export async function findingEligibility(
  db: SubmissionReader,
  request: SubmittedRequest & SubmissionReference & { metadata: Prisma.JsonValue }
): Promise<(response: FindingSource, hasSource: boolean) => string | null> {
  if (hasDemoOrigin(request.metadata))
    return () => "This request was prepared for practice. It cannot establish a finding.";
  const source = await originalSubmission(db, request, "finding");
  if (request.sentAt && !source && request.deadlineBasis !== "SIMULATED_DISPATCH")
    return () =>
      "The original submission cannot be verified. A practice or simulated request cannot establish a finding.";
  return (response, hasSource) =>
    findingBlocker(request, response, hasSource, source?.manualDay ?? null);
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
