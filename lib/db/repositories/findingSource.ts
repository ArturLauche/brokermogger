import { availableProof, ownedEvidenceLinks } from "./evidenceScope";
import type { Prisma } from "@prisma/client";
import { decryptField, encryptField } from "@/lib/security/crypto";
import { findingOutcome, type FindingOutcome } from "@/lib/responses/findings";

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
