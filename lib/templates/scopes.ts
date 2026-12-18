import type { RequestChannel, RequestType, RequestTemplate } from "@prisma/client";
import { isShippedLocalizedGenericKey } from "./locales";

export function templateChannels(channel: RequestChannel): RequestChannel[] {
  return channel === "EMAIL" ? [channel] : [channel, "EMAIL"];
}

export interface TemplateScope {
  jurisdictionId: string | null;
  channel: RequestChannel;
}

/** Local wording first. Manual routes can reuse a plain email letter, never vice versa.
 * This is also the lock order shared by publication, import and message decisions. */
export function templateScopes(
  jurisdictionId: string | null,
  channel: RequestChannel
): TemplateScope[] {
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

export interface PublishedTemplateVersionCandidate {
  id: string;
  version: number;
  locale: string;
  createdById: string | null;
}

export interface PublishedTemplateCandidate<
  V extends PublishedTemplateVersionCandidate = PublishedTemplateVersionCandidate,
> {
  id: string;
  key: string;
  jurisdictionId: string | null;
  channel: RequestChannel;
  createdById: string | null;
  updatedById: string | null;
  hasOperatorPublication: boolean | null;
  updatedAt: Date;
  versions: readonly V[];
}

/**
 * Select the effective published template preserving strict scope specificity
 * first (`templateScopes` order), then explicit locale preference
 * (`requestedLocale` -> `"en"` fallback).
 *
 * Unmodified shipped localized generic templates (`generic.<type>.<locale>`)
 * are only eligible when their locale was explicitly requested; they never
 * displace scoped templates, reviewed postal letters, or operator overrides
 * via an unrestricted locale fallback.
 */
export function selectPublishedTemplateCandidate<T extends PublishedTemplateCandidate>(
  candidates: readonly T[],
  scopes: readonly TemplateScope[],
  requestedLocale = "en"
): { template: T; version: T["versions"][number] } | null {
  const normalizedLocale = requestedLocale.trim().toLowerCase() || "en";
  const ranked: Array<{
    template: T;
    version: T["versions"][number];
    scopeRank: number;
    localeRank: number;
  }> = [];

  for (const template of candidates) {
    const scopeRank = scopes.findIndex(
      (scope) =>
        scope.jurisdictionId === template.jurisdictionId &&
        scope.channel === template.channel
    );
    if (scopeRank === -1 || template.versions.length === 0) continue;

    const versionsByDesc = [...template.versions].sort((a, b) => b.version - a.version);
    const isUnmodifiedShippedLocalizedGeneric =
      template.jurisdictionId === null &&
      template.channel === "EMAIL" &&
      template.createdById === null &&
      !hasOperatorPublication(template) &&
      isShippedLocalizedGenericKey(template.key) &&
      versionsByDesc.every((v) => v.createdById === null);

    const exactLocaleVersion = versionsByDesc.find(
      (v) => v.locale.toLowerCase() === normalizedLocale
    );
    if (exactLocaleVersion) {
      ranked.push({
        template,
        version: exactLocaleVersion,
        scopeRank,
        localeRank: 0,
      });
      continue;
    }

    if (normalizedLocale !== "en") {
      const englishFallback = versionsByDesc.find((v) => v.locale.toLowerCase() === "en");
      if (englishFallback) {
        ranked.push({
          template,
          version: englishFallback,
          scopeRank,
          localeRank: 1,
        });
        continue;
      }
    }

    // Scoped or operator-authored templates in another language (for example a
    // custom DE template authored in "de") remain selectable in their scope,
    // but unmodified shipped localized generic templates never leak as fallback.
    const isScopedOrOperatorAuthored =
      template.jurisdictionId !== null ||
      template.channel !== "EMAIL" ||
      template.createdById !== null ||
      hasOperatorPublication(template) ||
      versionsByDesc.some((v) => v.createdById !== null);

    if (!isUnmodifiedShippedLocalizedGeneric && isScopedOrOperatorAuthored) {
      ranked.push({
        template,
        version: versionsByDesc[0]!,
        scopeRank,
        localeRank: 2,
      });
    }
  }

  ranked.sort(
    (a, b) =>
      a.scopeRank - b.scopeRank ||
      a.localeRank - b.localeRank ||
      b.template.updatedAt.getTime() - a.template.updatedAt.getTime() ||
      b.template.id.localeCompare(a.template.id)
  );

  const winner = ranked[0];
  return winner ? { template: winner.template, version: winner.version } : null;
}
