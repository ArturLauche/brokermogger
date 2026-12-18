/**
 * Verification of the per-profile consent hash chains.
 *
 * Mirror of the audit chain check for ConsentRecord: every profile's chain is
 * walked in write order and each row must match either the current (v2) or the
 * historical (v1) payload formula and link to its predecessor. The daily
 * VERIFY_AUDIT_CHAIN job runs this scan and records a security event on the
 * first inconsistency; integration tests call it directly.
 */
import type { Prisma } from "@prisma/client";
import { ConsentChainVerifier, type VerifiableConsentRow } from "@/lib/consent/hash";
import { prisma } from "@/lib/db/client";

const ROWS_PER_PAGE = 250;

const CHAIN_ROW_SELECT = {
  id: true,
  profileId: true,
  actorUserId: true,
  purpose: true,
  method: true,
  status: true,
  statementText: true,
  statementHash: true,
  householdConsentId: true,
  removalRequestId: true,
  evidence: true,
  prevHash: true,
  hash: true,
  createdAt: true,
} as const;

type ChainRow = Prisma.ConsentRecordGetPayload<{ select: typeof CHAIN_ROW_SELECT }>;

export interface ConsentChainScanResult {
  checkedProfiles: number;
  checkedCount: number;
  isValid: boolean;
  problemProfileId: string | null;
  problemRowId: string | null;
  problemKind: "hash_mismatch" | "broken_link" | null;
}

export async function scanConsentChains(): Promise<ConsentChainScanResult> {
  const profiles = await prisma.consentRecord.findMany({
    select: { profileId: true },
    distinct: ["profileId"],
    orderBy: { profileId: "asc" },
  });

  let checkedCount = 0;
  for (const [profileIndex, { profileId }] of profiles.entries()) {
    // Anchor on the retained prefix boundary: retention deletes the oldest
    // rows of a chain, so the first retained row may point at a deleted
    // predecessor. A predecessor that still exists was skipped from the
    // middle, which is tampering and must stay a broken link.
    const first = await prisma.consentRecord.findFirst({
      where: { profileId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { prevHash: true },
    });
    if (!first) continue;
    const anchor = first.prevHash;
    const predecessorPresent = anchor
      ? await prisma.consentRecord.findFirst({
          where: { hash: anchor },
          select: { id: true },
        })
      : null;
    const verifier = new ConsentChainVerifier(predecessorPresent ? null : anchor);
    let cursor: { createdAt: Date; id: string } | null = null;
    for (;;) {
      const rows: ChainRow[] = await prisma.consentRecord.findMany({
        where: {
          profileId,
          ...(cursor
            ? {
                OR: [
                  { createdAt: { gt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { gt: cursor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: ROWS_PER_PAGE,
        select: CHAIN_ROW_SELECT,
      });
      if (rows.length === 0) break;
      const verifiable: VerifiableConsentRow[] = rows.map((row) => ({
        ...row,
        evidence: row.evidence ?? {},
      }));
      if (!verifier.consume(verifiable)) {
        return {
          checkedProfiles: profileIndex,
          checkedCount: checkedCount + verifier.checkedCount,
          isValid: false,
          problemProfileId: profileId,
          problemRowId: verifier.problemRowId,
          problemKind: verifier.problemKind,
        };
      }
      checkedCount += verifier.checkedCount;
      if (rows.length < ROWS_PER_PAGE) break;
      const last: ChainRow = rows[rows.length - 1]!;
      cursor = { createdAt: last.createdAt, id: last.id };
    }
  }

  return {
    checkedProfiles: profiles.length,
    checkedCount,
    isValid: true,
    problemProfileId: null,
    problemRowId: null,
    problemKind: null,
  };
}
