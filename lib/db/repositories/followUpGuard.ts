import type { BrokerResponseClassification } from "@prisma/client";
import { AppError } from "@/lib/core/errors";
import type { PrismaTransaction } from "@/lib/db/client";
import { RESPONSE_STATUS } from "@/lib/responses/labels";

const outcomes = Object.keys(RESPONSE_STATUS) as BrokerResponseClassification[];

/**
 * Classification can be confirmed without changing delivery status. Only a
 * confirmed outcome pauses correspondence. An acknowledgement, an automatic
 * suggestion or a partial outcome the owner has already applied does not.
 */
export const pendingOutcome = {
  deletedAt: null,
  confirmedAt: { not: null },
  appliedStatus: null,
  classification: { in: outcomes },
};

export function pendingOutcomeInTx(
  tx: PrismaTransaction,
  request: { id: string; userId: string }
) {
  return tx.brokerResponse.findFirst({
    where: {
      userId: request.userId,
      removalRequestId: request.id,
      ...pendingOutcome,
    },
    orderBy: [{ confirmedAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
}

export async function assertFollowUpCurrentInTx(
  tx: PrismaTransaction,
  request: { id: string; userId: string }
) {
  if (await pendingOutcomeInTx(tx, request))
    throw new AppError({
      code: "CONFLICT",
      message:
        "Review the confirmed reply and apply or correct its outcome before following up.",
      details: { reason: "pending_reply" },
    });
}
