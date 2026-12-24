/** Internal catalogue reads only. Never allocate a receiving alias or create a request here. */
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { brokerChoice, type BrokerChoiceContext } from "@/lib/brokers/choices";
import {
  germanyPostalRight,
  isCompanyNameIdentifier,
  POSTAL_MATCHING_PROVENANCE,
} from "@/lib/brokers/requirements";
import { preferredContact, selectRequestDelivery } from "@/lib/brokers/sendable";
import { env } from "@/lib/config/env";
import { assertCurrentProfileConsent } from "@/lib/consent/current";
import { AppError, NotFoundError } from "@/lib/core/errors";
import { prisma } from "@/lib/db/client";
import { pageInputSchema, readTimeCursor } from "@/lib/pagination";
import type { ActorContext } from "@/lib/permissions/actor";
import { requirePermission } from "@/lib/permissions/policy";
import { hasRequestIdentity } from "@/lib/requests/identity";
import { isReplyIdentifier } from "@/lib/requests/postalReply";
import { deliveryVariables, recipientDigest } from "@/lib/requests/rendering";
import { sha256Hex } from "@/lib/security/crypto";
import { parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";
import { currentProfileConsentSelect } from "./requestDecision";
import { BROKER_READINESS_SELECT } from "./brokerReadiness";
import {
  accessChoiceContext,
  brokerChoiceCandidates,
  getInitialBrokerContext,
  scanBrokerChoices,
} from "./catalog";

const selection = z
  .object({
    brokerId: entityIdSchema,
    route: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();
export type AccessSelection = z.infer<typeof selection>;

const accessSelect = {
  ...BROKER_READINESS_SELECT,
  legalName: true,
  tradingNames: true,
  dataCategories: true,
  category: true,
  seedSources: POSTAL_MATCHING_PROVENANCE,
} satisfies Prisma.BrokerSelect;
type Candidate = Prisma.BrokerGetPayload<{ select: typeof accessSelect }>;

async function accessProfile(actor: ActorContext, profileId: string) {
  requirePermission(actor, "request:create", { ownerUserId: actor.userId });
  const profile = await prisma.userProfile.findFirst({
    where: {
      id: parseWithSchema(entityIdSchema, profileId),
      ownerUserId: actor.userId,
      deletedAt: null,
      owner: { status: "ACTIVE", deletedAt: null, deletionRequestedAt: null },
    },
    select: {
      ...currentProfileConsentSelect,
      identifiers: { where: { deletedAt: null }, select: { type: true, label: true } },
    },
  });
  if (!profile) throw new NotFoundError("This profile is unavailable.");
  assertCurrentProfileConsent(profile);
  return profile;
}

export function accessRouteKey(
  profileId: string,
  jurisdictionId: string,
  brokerId: string,
  recipient: string,
  delivery: string
) {
  return sha256Hex(
    JSON.stringify([profileId, jurisdictionId, brokerId, recipient, delivery])
  );
}

function suggestion(
  row: Candidate,
  profile: Awaited<ReturnType<typeof accessProfile>>,
  context: BrokerChoiceContext,
  now: Date
) {
  const choice = brokerChoice(row, context, "recommended", now);
  const contact = preferredContact(row);
  if (!choice || !contact?.sourceUrl || !row.lastVerifiedAt || !contact.verifiedAt)
    return null;
  if (!hasRequestIdentity(profile)) return null;
  const right = germanyPostalRight(row);
  if (!right && !profile.identifiers.length) return null;
  const needsEmployer = Boolean(
    right &&
    right.matchingDetail === "companyName" &&
    !profile.identifiers.some(isCompanyNameIdentifier)
  );
  const needsReplyContact = Boolean(
    right &&
    !env.RESEND_RECEIVING_DOMAIN &&
    !profile.identifiers.some((item) => isReplyIdentifier(item, right))
  );

  const delivery = selectRequestDelivery(row);
  const recipient = recipientDigest({
    broker: row,
    jurisdictionId: context.jurisdictionId,
    requestType: "ACCESS",
  });
  const { deliveryDigest } = deliveryVariables(delivery);
  // A stale link must not silently switch profiles, contact methods or recipients.
  const route = accessRouteKey(
    profile.id,
    context.jurisdictionId,
    row.id,
    recipient,
    deliveryDigest
  );
  return {
    id: row.id,
    isDemoData: row.isDemoData,
    legalName: row.legalName,
    category: row.category,
    dataCategories: row.dataCategories,
    channel: delivery.channel,
    destination: contact.value,
    sourceUrl: contact.sourceUrl,
    reviewedAt: row.lastVerifiedAt,
    methodReviewedAt: contact.verifiedAt,
    choice,
    needsEmployer,
    needsReplyContact,
    route,
  };
}

export async function listAccessSuggestions(
  actor: ActorContext,
  profileId: string,
  raw: unknown = {}
) {
  const input = parseWithSchema(pageInputSchema.strict(), raw);
  const profile = await accessProfile(actor, profileId);
  const initial = await getInitialBrokerContext(profile, "current");
  // The resolver returns domain states instead of throwing (D1 contract).
  const resolved = initial.resolved;
  const jurisdiction = resolved.jurisdiction?.name ?? "Unsupported region";
  if (!resolved.jurisdiction) return { jurisdiction, items: [], nextCursor: null };
  if (!hasRequestIdentity(profile))
    return { jurisdiction, items: [], nextCursor: null, needsIdentity: true };
  const context = await accessChoiceContext(initial);
  if (!context) return { jurisdiction, items: [], nextCursor: null };
  const now = new Date();
  const candidates = brokerChoiceCandidates(context, "recommended", now);
  const page = await scanBrokerChoices({
    input,
    read(cursor, take) {
      const after = readTimeCursor(cursor);
      return prisma.broker.findMany({
        where: {
          ...candidates,
          ...(after
            ? {
                OR: [
                  { lastVerifiedAt: { lt: after.date } },
                  { lastVerifiedAt: after.date, id: { lt: after.id } },
                ],
              }
            : {}),
        },
        select: accessSelect,
        orderBy: [{ lastVerifiedAt: "desc" }, { id: "desc" }],
        take,
      });
    },
    date: (row) => row.lastVerifiedAt!,
    eligible: (row) => suggestion(row, profile, context, now),
  });
  return { jurisdiction, ...page };
}

export async function requireAccessSuggestion(
  actor: ActorContext,
  profileId: string,
  raw: unknown
) {
  const input = parseWithSchema(selection, raw);
  const profile = await accessProfile(actor, profileId);
  const initial = await getInitialBrokerContext(profile, "current");
  // Hard boundary (D1 spec section 2): an access link for a location without
  // currently effective rules cannot produce a route.
  if (
    !initial.resolved.jurisdiction ||
    initial.resolved.state === "valid-unsupported" ||
    initial.resolved.state === "no-active-rules" ||
    initial.resolved.state === "future-rules"
  ) {
    throw new AppError({
      code: "LEGAL_RULE_UNAVAILABLE",
      message:
        "No currently effective published legal rule covers this profile's location. Find available brokers again once the catalogue covers it.",
      details: { state: initial.resolved.state },
    });
  }
  const context = await accessChoiceContext(initial);
  const now = new Date();
  const row =
    context &&
    (await prisma.broker.findFirst({
      where: {
        id: input.brokerId,
        ...brokerChoiceCandidates(context, "recommended", now),
      },
      select: accessSelect,
    }));
  const item = row && context && suggestion(row, profile, context, now);
  if (!context || !item || item.route !== input.route)
    throw new AppError({
      code: "CONFLICT",
      message:
        "This access route or profile changed. Find available brokers again before preparing a draft.",
    });
  return { item, initial, context };
}
