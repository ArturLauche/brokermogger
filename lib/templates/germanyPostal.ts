import type { Prisma } from "@prisma/client";
import type { GermanyPostalRight } from "@/lib/brokers/requirements";
import { extractPlaceholders } from "./variables";

import { templateScopes } from "./scopes";

/** Pick the same effective published letter for preview, directory and preparation. */
export async function planGermanyPostalLetter(
  db: Pick<Prisma.TransactionClient, "requestTemplate">,
  jurisdictionId: string,
  right: GermanyPostalRight
) {
  const scopes = templateScopes(jurisdictionId, "POSTAL");
  const candidates = await db.requestTemplate.findMany({
    where: {
      OR: [
        { key: right.templateKey },
        {
          requestType: right.requestType,
          OR: [...scopes],
          isActive: true,
          deletedAt: null,
        },
      ],
    },
    include: {
      versions: { where: { status: "PUBLISHED" }, orderBy: { version: "desc" }, take: 1 },
    },
  });
  const occupied = candidates.find(({ key }) => key === right.templateKey);
  const scoped = (row: (typeof candidates)[number]) =>
    row === occupied &&
    row.createdById === null &&
    row.jurisdictionId === jurisdictionId &&
    row.channel === "POSTAL";
  const published = candidates.flatMap((template) => {
    const version = template.versions[0];
    if (
      !template.isActive ||
      template.deletedAt ||
      template.requestType !== right.requestType ||
      !version
    )
      return [];
    if (
      right.fallbackKeys.some((key) => key === template.key) &&
      template.createdById === null &&
      version.createdById === null
    )
      return [];
    const scope = scopes.findIndex(
      ({ jurisdictionId, channel }) =>
        jurisdictionId === template.jurisdictionId && channel === template.channel
    );
    if (scope === -1) return [];
    return [{ template, version, priority: scoped(template) ? scopes.length : scope }];
  });
  published.sort(
    (a, b) =>
      a.priority - b.priority ||
      b.version.updatedAt.getTime() - a.version.updatedAt.getTime() ||
      b.template.id.localeCompare(a.template.id)
  );
  const selected = published[0];
  if (selected) {
    const used = extractPlaceholders(selected.version.bodyTemplate);
    if (used.includes("reply.address") && used.includes("identifiers.list"))
      return {
        kind: "effective",
        template: selected.template,
        version: selected.version,
      } as const;
    return {
      kind: "blocked",
      key: selected.template.key,
      reason:
        "The effective published letter must include matching details and the selected reply contact.",
    } as const;
  }
  if (occupied)
    return {
      kind: "blocked",
      key: occupied.key,
      reason: "The template key is occupied and no compatible letter is published.",
    } as const;
  return { kind: "missing" } as const;
}

export function germanyPostalRightTemplateScope(right: GermanyPostalRight) {
  return {
    key: right.templateKey,
    requestType: right.requestType,
    channel: "POSTAL",
    jurisdiction: { code: "DE" },
    createdById: null,
  } satisfies Prisma.RequestTemplateWhereInput;
}

/** A stock fallback can yield to a scoped letter. Published operator edits take precedence. */
export function unmodifiedPostalFallback(keys: readonly string[]) {
  return {
    key: { in: [...keys] },
    createdById: null,
    // Mirror hasOperatorPublication for the reviewed-import query.
    OR: [
      // This condition is negated by the importer. Exclude null explicitly
      // so SQL three-valued logic cannot drop a legacy override.
      { hasOperatorPublication: { equals: false, not: null } },
      { hasOperatorPublication: null, updatedById: null },
    ],
    versions: { none: { status: "PUBLISHED", createdById: { not: null } } },
  } satisfies Prisma.RequestTemplateWhereInput;
}
