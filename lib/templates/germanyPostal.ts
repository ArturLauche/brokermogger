import type { Prisma } from "@prisma/client";
import type { GermanyPostalRight } from "@/lib/brokers/requirements";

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
    updatedById: null,
    versions: { none: { status: "PUBLISHED", createdById: { not: null } } },
  } satisfies Prisma.RequestTemplateWhereInput;
}
