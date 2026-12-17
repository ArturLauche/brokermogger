/** Shared by the browser selector and server. Keep validation and secrets out of the form bundle. */
export const PRIVATE_POSTAL_REPLY = "private-alias";

export function postalReplyChoice(reply: { replyIdentifierId: string | null }) {
  return reply.replyIdentifierId ?? PRIVATE_POSTAL_REPLY;
}
