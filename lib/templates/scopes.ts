import type { RequestChannel, RequestType, RequestTemplate } from "@prisma/client";

export function templateChannels(channel: RequestChannel): RequestChannel[] {
  return channel === "EMAIL" ? [channel] : [channel, "EMAIL"];
}

/** Local wording first. Manual routes can reuse a plain email letter, never vice versa.
 * This is also the lock order shared by publication, import and message decisions. */
export function templateScopes(jurisdictionId: string | null, channel: RequestChannel) {
  const locations = jurisdictionId ? [jurisdictionId, null] : [null];
  const channels = templateChannels(channel);
  return locations.flatMap((location) =>
    channels.map((method) => ({ jurisdictionId: location, channel: method }))
  );
}

export function templateScopeKey(
  requestType: RequestType,
  channel: RequestChannel,
  jurisdictionId: string | null
) {
  return `catalogue:template-scope:${requestType}:${channel}:${jurisdictionId ?? "generic"}`;
}

/**
 * Older installations used a parent edit as the override signal. Keep the
 * installed choice until an operator publishes. From then on, draft and metadata
 * writes can change the revision and editor without changing letter selection.
 */
export function hasOperatorPublication(
  template: Pick<RequestTemplate, "updatedById" | "hasOperatorPublication">
) {
  return template.hasOperatorPublication ?? template.updatedById !== null;
}
