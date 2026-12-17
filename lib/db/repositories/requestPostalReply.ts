import { allowsGermanyPostalRight, germanyPostalRight } from "@/lib/brokers/requirements";
import { env } from "@/lib/config/env";
import { AppError } from "@/lib/core/errors";
import type { PrismaTransaction } from "@/lib/db/client";
import { missingPostalReply, type PostalReply } from "@/lib/requests/postalReply";
import { sendingIdentityInTx } from "./inboundMailboxes";

type PostalRequest = {
  broker: Parameters<typeof allowsGermanyPostalRight>[0];
  jurisdiction: { code: string };
  channel: Parameters<typeof allowsGermanyPostalRight>[2]["channel"];
  requestType: Parameters<typeof allowsGermanyPostalRight>[2]["requestType"];
  includedIdentifierIds: string[];
  userId: string;
};

/** Recheck the route and alias under the account, profile and broker locks. */
export async function assertPostalReplyInTx(
  tx: PrismaTransaction,
  request: PostalRequest,
  reply: PostalReply | undefined
) {
  const right = germanyPostalRight(request.broker);
  if (!right && !reply) return;
  if (
    !right ||
    !allowsGermanyPostalRight(request.broker, right, {
      jurisdictionCode: request.jurisdiction.code,
      requestType: request.requestType,
      channel: request.channel,
    })
  )
    throw new AppError({
      code: "BROKER_NOT_SENDABLE",
      message:
        "This broker needs a verified Germany postal method for the selected request.",
    });
  if (!reply) missingPostalReply();
  const ids = new Set([
    reply.matchingIdentifierId,
    ...(reply.replyIdentifierId ? [reply.replyIdentifierId] : []),
  ]);
  if (
    request.includedIdentifierIds.length !== ids.size ||
    !request.includedIdentifierIds.every((id) => ids.has(id)) ||
    (right.matchingDetail === "postalAddress" && reply.type !== "POSTAL_ADDRESS")
  )
    throw new AppError({
      code: "CONFLICT",
      message: "The selected letter details changed. Review a new draft.",
    });
  if (
    !reply.replyIdentifierId &&
    (reply.type !== "EMAIL" ||
      !env.RESEND_RECEIVING_DOMAIN ||
      (await sendingIdentityInTx(tx, request.userId)).replyTo !== reply.value)
  )
    throw new AppError({
      code: "CONFLICT",
      message: "The selected private receiving address is unavailable.",
    });
}
