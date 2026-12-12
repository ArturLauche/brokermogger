import type { IdentifierType } from "@prisma/client";
import { z } from "zod";
import {
  type GermanyPostalRight,
  isCompanyNameIdentifier,
  PRIVATE_POSTAL_REPLY,
} from "@/lib/brokers/requirements";
import { env } from "@/lib/config/env";
import { AppError } from "@/lib/core/errors";
import { decryptField } from "@/lib/security/crypto";
import { entityIdSchema } from "@/lib/validation/ids";

/** Sealed with the letter. For an alias, replyIdentifierId is null. */
export const postalReplySchema = z.object({
  matchingIdentifierId: entityIdSchema,
  replyIdentifierId: entityIdSchema.nullable(),
  type: z.enum(["EMAIL", "POSTAL_ADDRESS"]),
  value: z.string().min(1).max(254),
});
export type PostalReply = z.infer<typeof postalReplySchema>;
export const POSTAL_REPLY_PURPOSE =
  "Please use the matching details only to locate the record for this request. Please use the separate reply contact only to respond to this request.";

/** Applies the same purpose limitation to operator letters and reminders. */
export function withPostalReplyPurpose(bodyTemplate: string) {
  return bodyTemplate.includes(POSTAL_REPLY_PURPOSE)
    ? bodyTemplate
    : `${bodyTemplate}\n\n${POSTAL_REPLY_PURPOSE}`;
}

type Identifier = {
  id: string;
  type: IdentifierType;
  label: string | null;
  valueEnc: string;
};

export function isReplyIdentifier(
  identifier: Pick<Identifier, "type">,
  right: GermanyPostalRight
) {
  return (
    identifier.type === "POSTAL_ADDRESS" ||
    (right.matchingDetail === "companyName" && identifier.type === "EMAIL")
  );
}

export function selectPostalDetails<T extends Identifier>(
  right: GermanyPostalRight,
  identifiers: readonly T[],
  matchingIds: readonly string[],
  replyId: string | undefined
) {
  const access = right.matchingDetail === "companyName";
  const matching = identifiers.find((identifier) => identifier.id === matchingIds[0]);
  if (
    matchingIds.length !== 1 ||
    !matching ||
    !(access ? isCompanyNameIdentifier(matching) : matching.type === "POSTAL_ADDRESS")
  ) {
    const message = access
      ? "Select one employer name for the person named in this request."
      : "Select one current postal address to match the record.";
    throw new AppError({
      code: "VALIDATION_FAILED",
      message,
      details: { fieldErrors: { identifierIds: message } },
    });
  }

  if (replyId === PRIVATE_POSTAL_REPLY && access && env.RESEND_RECEIVING_DOMAIN)
    return { matching, reply: null };
  const reply = identifiers.find((identifier) => identifier.id === replyId);
  if (!reply || !isReplyIdentifier(reply, right)) {
    const message = access
      ? "Choose one available reply contact for this letter."
      : "Choose one current postal address for the reply.";
    throw new AppError({
      code: "VALIDATION_FAILED",
      message,
      details: { fieldErrors: { replyContactId: message } },
    });
  }
  return { matching, reply };
}

export function identifierValue(identifier: Identifier) {
  return decryptField(identifier.valueEnc, {
    table: "ProfileIdentifier",
    column: "valueEnc",
    recordId: identifier.id,
  });
}

export function assertSamePostalReply(previous: PostalReply, current: PostalReply) {
  if (previous.value !== current.value || previous.type !== current.type)
    throw new AppError({
      code: "CONFLICT",
      message:
        "The selected letter reply contact changed. Start a new request to choose a current contact.",
    });
}

export function postalReplyChoice(reply: PostalReply) {
  return reply.replyIdentifierId ?? PRIVATE_POSTAL_REPLY;
}

export function missingPostalReply(): never {
  throw new AppError({
    code: "CONFLICT",
    message:
      "This older letter has no recorded reply choice. Start a new request to choose one.",
  });
}
