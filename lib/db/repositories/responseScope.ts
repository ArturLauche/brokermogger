import type { Prisma } from "@prisma/client";

/** An imported reply must agree with the request and its profile, or be unmatched. */
export function ownedReplyWhere(userId: string): Prisma.BrokerResponseWhereInput {
  return {
    userId,
    deletedAt: null,
    OR: [
      { removalRequestId: null },
      {
        removalRequest: {
          userId,
          deletedAt: null,
          profile: { ownerUserId: userId, deletedAt: null },
        },
      },
    ],
  };
}

export function verificationReplyWhere(userId: string): Prisma.BrokerResponseWhereInput {
  return {
    userId,
    classification: "VERIFICATION_REQUESTED",
    confirmedAt: { not: null },
    deletedAt: null,
  };
}
