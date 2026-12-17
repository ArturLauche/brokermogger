import type { Prisma } from "@prisma/client";
import type { PrismaTransaction } from "@/lib/db/client";

type EvidenceUse = "reply" | "submission";

type RequestRef = { id: string; userId: string; profileId: string };

/** Allow genuinely unattached files. Never follow imported references into a different account. */
export function ownedEvidenceLinks(
  userId: string,
  profileId?: string | null
): Prisma.EvidenceFileWhereInput {
  return {
    userId,
    AND: [
      {
        OR: [
          { profileId: null },
          { profile: { ownerUserId: userId, ...(profileId ? { id: profileId } : {}) } },
        ],
      },
      {
        OR: [
          { removalRequestId: null },
          {
            removalRequest: {
              userId,
              profile: { ownerUserId: userId },
              ...(profileId ? { profileId } : {}),
            },
          },
        ],
      },
    ],
  };
}

/** A file that can support an outcome must still be readable and safe to use as evidence. */
export function availableProof(userId: string): Prisma.EvidenceFileWhereInput {
  return {
    userId,
    kind: { notIn: ["IDENTITY_DOCUMENT", "ACCOUNT_EXPORT"] },
    storageState: "READY",
    deletedAt: null,
    purgedAt: null,
    OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
  };
}

/** Older files may lack profileId. Only a manual submission also accepts a profile-only receipt. */
export function requestProofWhere(
  request: RequestRef,
  use: EvidenceUse = "reply"
): Prisma.EvidenceFileWhereInput {
  const links: Prisma.EvidenceFileWhereInput[] = [
    {
      removalRequestId: request.id,
      OR: [{ profileId: request.profileId }, { profileId: null }],
    },
  ];
  if (use === "submission")
    links.push({ removalRequestId: null, profileId: request.profileId });
  return { ...availableProof(request.userId), AND: [{ OR: links }] };
}

/** Run under the existing account/request locks. Serialize with expiry, detachment and erasure. */
export async function lockRequestProof(
  tx: PrismaTransaction,
  request: RequestRef,
  id: string,
  use: EvidenceUse = "reply"
) {
  await tx.$executeRaw`SELECT id FROM "EvidenceFile" WHERE id = ${id} AND "userId" = ${request.userId} FOR SHARE`;
  return tx.evidenceFile.findFirst({
    where: { id, ...requestProofWhere(request, use) },
    select: { id: true },
  });
}
