import type { BrokerResponseClassification } from "@prisma/client";
import { AppError } from "@/lib/core/errors";
import type { PrismaTransaction } from "@/lib/db/client";
import { matchesJurisdiction } from "@/lib/jurisdiction/resolve";
import type { ProfileLocation } from "@/lib/jurisdiction/types";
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

/**
 * A partial reply can retire work without changing the status or snapshot.
 * Use its immutable review event so deleting the reply or correcting it to
 * an acknowledgement cannot make an earlier form current again.
 */
export async function lastOutcomeIdInTx(
  tx: Pick<PrismaTransaction, "removalRequestEvent">,
  request: { id: string; userId: string }
) {
  const event = await tx.removalRequestEvent.findFirst({
    where: {
      removalRequestId: request.id,
      actorType: "USER",
      actorUserId: request.userId,
      type: { in: ["NOTE", "CORRECTION", "RESPONSE_RECEIVED"] },
      OR: outcomes.map((classification) => ({
        payload: { path: ["classification"], equals: classification },
      })),
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  return event?.id ?? null;
}

export async function assertLatestOutcomeInTx(
  tx: PrismaTransaction,
  request: { id: string; userId: string },
  expectedOutcomeId: string | null
) {
  if ((await lastOutcomeIdInTx(tx, request)) !== expectedOutcomeId)
    throw new AppError({
      code: "CONFLICT",
      message:
        "A broker outcome was reviewed since this page opened. Reload the request before scheduling a reminder or preparing another letter.",
    });
}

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

export async function assertNoPendingOutcomeInTx(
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

type RequestLocation = { jurisdictionId: string; profile: ProfileLocation };

/** A new letter needs current eligibility. A move never changes the original
 * target, prevents recording a reply, or cancels an owner's personal reminder. */
export async function matchesFollowUpJurisdiction(
  db: Pick<PrismaTransaction, "jurisdiction">,
  request: RequestLocation
) {
  const matches = await followUpJurisdictionCheck(db, [request]);
  return matches(request);
}

/** Resolve a dashboard page in one query, including profiles in different countries. */
export async function followUpJurisdictionCheck(
  db: Pick<PrismaTransaction, "jurisdiction">,
  requests: readonly RequestLocation[]
) {
  const countries = new Set(
    requests
      .filter(({ profile }) => profile.residencyConfirmed)
      .map(({ profile }) => profile.countryCode.trim().toUpperCase())
  );
  const rows =
    countries.size === 0
      ? []
      : await db.jurisdiction.findMany({
          where: { isActive: true, countryCode: { in: [...countries] } },
          orderBy: { sortOrder: "asc" },
          select: {
            id: true,
            code: true,
            name: true,
            countryCode: true,
            region: true,
            isActive: true,
          },
        });
  return ({ profile, jurisdictionId }: RequestLocation) =>
    matchesJurisdiction(profile, rows, jurisdictionId);
}

export async function assertFollowUpCurrentInTx(
  tx: PrismaTransaction,
  request: RequestLocation & { id: string; userId: string }
) {
  await assertNoPendingOutcomeInTx(tx, request);
  if (!(await matchesFollowUpJurisdiction(tx, request)))
    throw new AppError({
      code: "LEGAL_RULE_UNAVAILABLE",
      message:
        "The current profile location no longer matches the original request. Check the profile and available routes before following up.",
    });
}
