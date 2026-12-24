/** Public legal configuration; writes are fenced by current role and parent revision. */
import {
  Prisma,
  type LegalBasis,
  type LegalRule,
  type LegalRuleVersion,
} from "@prisma/client";
import { z } from "zod";
import {
  appliesToLegalRuleSchedule,
  selectEffectiveLegalRuleVersions,
} from "@/lib/catalogue/legalRuleSchedule";
import { LEGAL_REVIEW_INTERVAL_DAYS, reviewCutoff } from "@/lib/catalogue/reviewAge";
import { prisma, type PrismaTransaction } from "@/lib/db/client";
import { AppError, NotFoundError, ValidationError } from "@/lib/core/errors";
import type { ActorContext } from "@/lib/permissions/actor";
import { requirePermission } from "@/lib/permissions/policy";
import { pageInputSchema, createdBeforeCursor, cursorPage } from "@/lib/pagination";
import { entityIdSchema } from "@/lib/validation/ids";
import { parseWithSchema } from "@/lib/validation/form";
import {
  legalSourceFromVersion,
  prepareLegalSource,
  validateLegalPublication,
} from "@/lib/jurisdiction/authoring";
import {
  createLegalRuleSchema,
  legalRuleMetadataSchema,
  legalRuleScopeSchema,
  legalRuleVersionScopeSchema,
  saveLegalDraftSchema,
  publishLegalRuleSchema,
} from "@/lib/admin/legalRuleCommands";

/**
 * D1 contract: basis + frameworkKey are required at the admin boundary with
 * no default, so an operator can never create a rule that is silently
 * reclassified. The schemas are extended here (the repository boundary)
 * rather than in lib/admin/legalRuleCommands.ts.
 */
const legalBasisFieldSchema = z.enum(["STATUTORY", "VOLUNTARY"]);
const frameworkKeyFieldSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(
    /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/,
    "Use lowercase letters, numbers, dots and hyphens."
  );
const createLegalRuleRecordSchema = createLegalRuleSchema.extend({
  basis: legalBasisFieldSchema,
  frameworkKey: frameworkKeyFieldSchema,
});
const updateLegalRuleMetadataRecordSchema = legalRuleMetadataSchema.extend({
  basis: legalBasisFieldSchema,
  frameworkKey: frameworkKeyFieldSchema,
});
import { nextRevisionDate } from "./revision";
import { lockAuthorizedAccount } from "./access";
import { assertCatalogueRevision, translateCatalogueConflict } from "./catalogueEditing";

const listSchema = pageInputSchema.extend({
  search: z.string().trim().max(100).default(""),
  status: z
    .enum(["all", "draft", "published", "inactive", "scheduled", "review"])
    .default("all"),
  jurisdictionId: entityIdSchema.or(z.literal("")).default(""),
});
/** Match the request policy, including retirements and expiry. Fetch only
 * schedule metadata for the displayed parents, never the entire legal catalogue. */
async function effectiveReferences(legalRuleIds: string[], now: Date) {
  if (!legalRuleIds.length) return new Map<string, { id: string; version: number }>();
  const schedule = await prisma.legalRuleVersion.findMany({
    where: {
      legalRuleId: { in: legalRuleIds },
      legalRule: { isActive: true, deletedAt: null, jurisdiction: { isActive: true } },
      effectiveFrom: { lte: now },
      status: { in: ["PUBLISHED", "ARCHIVED", "SUPERSEDED"] },
    },
    select: {
      id: true,
      legalRuleId: true,
      status: true,
      version: true,
      effectiveFrom: true,
      effectiveUntil: true,
      updatedAt: true,
    },
    orderBy: [{ legalRuleId: "asc" }, { effectiveFrom: "desc" }, { version: "desc" }],
  });
  return new Map(
    selectEffectiveLegalRuleVersions(schedule, now).map((row) => [
      row.legalRuleId,
      { id: row.id, version: row.version },
    ])
  );
}

export async function listLegalRuleAdministration(
  actor: ActorContext,
  raw: unknown = {}
) {
  requirePermission(actor, "admin:legalRule:read");
  const input = parseWithSchema(listSchema, raw);
  const now = new Date();
  const reviewWhere: Prisma.LegalRuleVersionWhereInput = {
    status: { in: ["DRAFT", "PUBLISHED"] },
    OR: [
      { requiresLegalReview: true },
      { lastReviewedAt: { lte: reviewCutoff(LEGAL_REVIEW_INTERVAL_DAYS, now) } },
      { lastReviewedAt: { gt: now } },
      { sourceUrl: "" },
      { sourceTitle: "" },
      { reviewedBy: "" },
    ],
  };
  const versionWhere: Prisma.LegalRuleVersionWhereInput | undefined =
    input.status === "draft"
      ? { status: "DRAFT" }
      : input.status === "review"
        ? reviewWhere
        : input.status === "published"
          ? { status: "PUBLISHED", effectiveFrom: { lte: now } }
          : input.status === "scheduled"
            ? { status: "PUBLISHED", effectiveFrom: { gt: now } }
            : undefined;
  const versionOrder: Prisma.LegalRuleVersionOrderByWithRelationInput[] =
    input.status === "review"
      ? [{ lastReviewedAt: "asc" }, { version: "asc" }]
      : input.status === "published" || input.status === "scheduled"
        ? [
            { effectiveFrom: input.status === "scheduled" ? "asc" : "desc" },
            { version: "desc" },
          ]
        : [{ version: "desc" }];
  const where: Prisma.LegalRuleWhereInput = {
    deletedAt: null,
    ...(input.search
      ? {
          OR: ["lawName", "shortName", "key"].map((key) => ({
            [key]: { contains: input.search, mode: "insensitive" },
          })),
        }
      : {}),
    ...(input.jurisdictionId ? { jurisdictionId: input.jurisdictionId } : {}),
    ...(input.status === "inactive" ? { isActive: false } : {}),
    ...(versionWhere ? { versions: { some: versionWhere } } : {}),
    ...(input.status === "published" || input.status === "scheduled"
      ? { isActive: true }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.legalRule.findMany({
      where: { AND: [where, createdBeforeCursor(input.cursor)] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit + 1,
      select: {
        id: true,
        key: true,
        lawName: true,
        shortName: true,
        createdAt: true,
        isActive: true,
        jurisdiction: { select: { name: true, code: true } },
        versions: {
          ...(versionWhere ? { where: versionWhere } : {}),
          orderBy: versionOrder,
          take: 1,
          select: {
            id: true,
            version: true,
            effectiveUntil: true,
            status: true,
            confidence: true,
            requiresLegalReview: true,
            lastReviewedAt: true,
            effectiveFrom: true,
            sourceUrl: true,
            sourceTitle: true,
            reviewedBy: true,
          },
        },
      },
    }),
    prisma.legalRule.count({ where }),
  ]);
  const page = cursorPage(rows, input.limit);
  const effective = await effectiveReferences(
    page.items.map((row) => row.id),
    now
  );
  return {
    ...page,
    asOf: now,
    total,
    items: page.items.map((row) => ({
      ...row,
      effective: effective.get(row.id) ?? null,
    })),
  };
}
export async function getLegalRuleAdministration(actor: ActorContext, raw: unknown) {
  const asOf = new Date();
  requirePermission(actor, "admin:legalRule:read");
  const input = parseWithSchema(
    pageInputSchema.extend({ legalRuleId: entityIdSchema }),
    raw
  );
  const legalRule = await prisma.legalRule.findFirst({
    where: { id: input.legalRuleId, deletedAt: null },
    include: { jurisdiction: { select: { name: true, code: true } } },
  });
  if (!legalRule) throw new NotFoundError("This legal rule does not exist.");
  const rows = await prisma.legalRuleVersion.findMany({
    where: { legalRuleId: legalRule.id, ...createdBeforeCursor(input.cursor) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: input.limit + 1,
    select: {
      id: true,
      version: true,
      status: true,
      createdAt: true,
      confidence: true,
      requiresLegalReview: true,
      lastReviewedAt: true,
      effectiveFrom: true,
      effectiveUntil: true,
      changeNotes: true,
    },
  });
  const effective =
    (await effectiveReferences([legalRule.id], asOf)).get(legalRule.id) ?? null;
  return { asOf, legalRule, versions: cursorPage(rows, input.limit), effective };
}
export async function getLegalVersionAdministration(actor: ActorContext, raw: unknown) {
  const asOf = new Date();
  requirePermission(actor, "admin:legalRule:read");
  const input = parseWithSchema(
    z.object({ legalRuleId: entityIdSchema, versionId: entityIdSchema }),
    raw
  );
  const version = await prisma.legalRuleVersion.findFirst({
    where: {
      id: input.versionId,
      legalRuleId: input.legalRuleId,
      legalRule: { deletedAt: null },
    },
    include: {
      legalRule: { include: { jurisdiction: { select: { name: true, code: true } } } },
    },
  });
  if (!version)
    throw new NotFoundError("This version does not belong to this legal rule.");
  const sameDatePublications =
    version.status === "DRAFT"
      ? await prisma.legalRuleVersion.findMany({
          where: {
            legalRuleId: version.legalRuleId,
            effectiveFrom: version.effectiveFrom,
            status: "PUBLISHED",
          },
          orderBy: { version: "desc" },
          select: { version: true },
        })
      : [];
  const effective =
    (await effectiveReferences([version.legalRuleId], asOf)).get(version.legalRuleId) ??
    null;
  return { ...version, sameDatePublications, effective, asOf };
}

async function lockRule(
  tx: PrismaTransaction,
  actor: ActorContext,
  scope: z.infer<typeof legalRuleScopeSchema>
) {
  await lockAuthorizedAccount(tx, actor, "admin:legalRule:manage");
  await tx.$executeRaw`SELECT 1 FROM "LegalRule" WHERE id = ${scope.legalRuleId} FOR UPDATE`;
  const row = await tx.legalRule.findFirst({
    where: { id: scope.legalRuleId, deletedAt: null },
  });
  if (!row) throw new NotFoundError("This legal rule does not exist.");
  assertCatalogueRevision(row.updatedAt, scope.expectedUpdatedAt);
  return row;
}
async function touchRule(
  tx: PrismaTransaction,
  actor: ActorContext,
  rule: LegalRule,
  data: {
    isActive?: boolean;
    lawName?: string;
    shortName?: string;
    description?: string;
    basis?: LegalBasis;
    frameworkKey?: string;
  } = {}
) {
  await tx.legalRule.update({
    where: { id: rule.id },
    data: {
      ...data,
      updatedById: actor.userId,
      updatedAt: nextRevisionDate(rule.updatedAt),
    },
  });
}
async function getVersion(tx: PrismaTransaction, legalRuleId: string, versionId: string) {
  const version = await tx.legalRuleVersion.findFirst({
    where: { id: versionId, legalRuleId },
  });
  if (!version)
    throw new NotFoundError("This version does not belong to this legal rule.");
  return version;
}
function requireDraft(version: LegalRuleVersion) {
  if (version.status !== "DRAFT")
    throw new AppError({
      code: "CONFLICT",
      message: "Published and retired versions cannot be edited. Start a new draft.",
    });
}

export async function createLegalRuleRecord(actor: ActorContext, raw: unknown) {
  requirePermission(actor, "admin:legalRule:manage");
  const command = parseWithSchema(createLegalRuleRecordSchema, raw);
  const prepared = prepareLegalSource(command);
  return translateCatalogueConflict(() =>
    prisma.$transaction(async (tx) => {
      await lockAuthorizedAccount(tx, actor, "admin:legalRule:manage");
      const key = "catalogue:legal:" + command.jurisdictionId + ":" + command.key;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
      if (
        !(await tx.jurisdiction.findFirst({
          where: { id: command.jurisdictionId, isActive: true },
          select: { id: true },
        }))
      )
        throw new NotFoundError("Choose an active jurisdiction.");
      const rule = await tx.legalRule.create({
        data: {
          jurisdictionId: command.jurisdictionId,
          key: command.key,
          lawName: command.lawName,
          shortName: command.shortName,
          description: command.description,
          isActive: false,
          basis: command.basis,
          frameworkKey: command.frameworkKey,
          createdById: actor.userId,
          updatedById: actor.userId,
        },
      });
      const version = await tx.legalRuleVersion.create({
        data: {
          legalRuleId: rule.id,
          version: 1,
          status: "DRAFT",
          ...prepared.content,
          createdById: actor.userId,
        },
        select: { id: true },
      });
      return { legalRuleId: rule.id, versionId: version.id };
    })
  );
}
export async function updateLegalRuleMetadata(actor: ActorContext, raw: unknown) {
  requirePermission(actor, "admin:legalRule:manage");
  const command = parseWithSchema(updateLegalRuleMetadataRecordSchema, raw);
  return prisma.$transaction(async (tx) => {
    const rule = await lockRule(tx, actor, command);
    await touchRule(tx, actor, rule, {
      lawName: command.lawName,
      shortName: command.shortName,
      description: command.description,
      // Audited correction path for the reviewed basis metadata; the parent
      // trigger protects only (jurisdictionId, key).
      basis: command.basis,
      frameworkKey: command.frameworkKey,
    });
    return { legalRuleId: rule.id };
  });
}
export async function startLegalRuleDraft(actor: ActorContext, raw: unknown) {
  requirePermission(actor, "admin:legalRule:manage");
  const command = parseWithSchema(legalRuleVersionScopeSchema, raw);
  return prisma.$transaction(async (tx) => {
    const rule = await lockRule(tx, actor, command);
    const source = await getVersion(tx, rule.id, command.versionId);
    const latest = await tx.legalRuleVersion.findFirst({
      where: { legalRuleId: rule.id },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const {
      id: _id,
      legalRuleId: _ruleId,
      version: _version,
      status: _status,
      createdAt: _created,
      updatedAt: _updated,
      createdById: _author,
      ...content
    } = source;
    const version = await tx.legalRuleVersion.create({
      data: {
        ...content,
        legalRuleId: rule.id,
        version: (latest?.version ?? 0) + 1,
        status: "DRAFT",
        deadlineRule: content.deadlineRule ?? Prisma.JsonNull,
        verificationRequirements: content.verificationRequirements ?? Prisma.JsonNull,
        templateClauses: content.templateClauses ?? Prisma.JsonNull,
        additionalSources: content.additionalSources ?? Prisma.JsonNull,
        changeNotes: "",
        createdById: actor.userId,
      },
      select: { id: true },
    });
    await touchRule(tx, actor, rule);
    return { legalRuleId: rule.id, versionId: version.id };
  });
}
export async function saveLegalRuleDraft(actor: ActorContext, raw: unknown) {
  requirePermission(actor, "admin:legalRule:manage");
  const command = parseWithSchema(saveLegalDraftSchema, raw);
  const prepared = prepareLegalSource(command);
  return prisma.$transaction(async (tx) => {
    const rule = await lockRule(tx, actor, command);
    const version = await getVersion(tx, rule.id, command.versionId);
    requireDraft(version);
    await tx.legalRuleVersion.update({
      where: { id: version.id },
      data: prepared.content,
    });
    await touchRule(tx, actor, rule);
    return { legalRuleId: rule.id, versionId: version.id };
  });
}
export async function publishLegalRuleVersion(actor: ActorContext, raw: unknown) {
  requirePermission(actor, "admin:legalRule:manage");
  const command = parseWithSchema(publishLegalRuleSchema, raw);
  return prisma.$transaction(async (tx) => {
    const rule = await lockRule(tx, actor, command);
    const version = await getVersion(tx, rule.id, command.versionId);
    requireDraft(version);
    const prepared = validateLegalPublication(legalSourceFromVersion(version));
    if (prepared.checksum !== command.checksum)
      throw new AppError({
        code: "CONFLICT",
        message:
          "This saved source changed. Reload and review its preview before publishing.",
      });
    if (
      !(await tx.jurisdiction.findFirst({
        where: { id: rule.jurisdictionId, isActive: true },
        select: { id: true },
      }))
    )
      throw new ValidationError(
        "This jurisdiction is inactive. It cannot publish new rules."
      );
    const now = new Date();
    const publications = await tx.legalRuleVersion.findMany({
      where: {
        legalRuleId: rule.id,
        status: { in: ["PUBLISHED", "SUPERSEDED", "ARCHIVED"] },
        OR: [{ effectiveFrom: { lte: now } }, { effectiveFrom: version.effectiveFrom }],
      },
      orderBy: [{ effectiveFrom: "desc" }, { version: "desc" }],
      select: { status: true, effectiveFrom: true, updatedAt: true, version: true },
    });
    const current = publications.find((row) => appliesToLegalRuleSchedule(row, now));
    if (current && version.effectiveFrom < current.effectiveFrom)
      throw new ValidationError("This version would precede the current publication.", {
        fieldErrors: {
          effectiveFrom:
            "Use an effective start on or after the current version, or leave this version as a historical draft.",
        },
      });
    const sameDate = publications.filter(
      (row) => row.effectiveFrom.getTime() === version.effectiveFrom.getTime()
    );
    if (
      sameDate.some(
        (row) =>
          row.version > version.version &&
          appliesToLegalRuleSchedule(row, version.effectiveFrom)
      )
    )
      throw new ValidationError(
        "A higher-numbered version already takes precedence at this effective time. Start a new draft to replace it."
      );
    if (
      sameDate.some((row) => row.status === "PUBLISHED") &&
      command.replaceSameDate !== "yes"
    )
      throw new ValidationError("Confirm replacement at this effective time.", {
        fieldErrors: {
          replaceSameDate: "Confirm that this draft replaces the listed publications.",
        },
      });
    await tx.legalRuleVersion.update({
      where: { id: version.id },
      data: { status: "PUBLISHED" },
    });
    // A scheduled publication replaces only its exact effective time.
    const effectiveFrom =
      version.effectiveFrom <= now
        ? { lte: version.effectiveFrom }
        : version.effectiveFrom;
    await tx.legalRuleVersion.updateMany({
      where: {
        legalRuleId: rule.id,
        id: { not: version.id },
        status: "PUBLISHED",
        ...(rule.isActive ? { effectiveFrom } : {}),
      },
      data: { status: rule.isActive ? "SUPERSEDED" : "ARCHIVED", updatedAt: now },
    });
    await touchRule(tx, actor, rule, { isActive: true });
    return { legalRuleId: rule.id, versionId: version.id };
  });
}
export async function deactivateLegalRuleRecord(actor: ActorContext, raw: unknown) {
  requirePermission(actor, "admin:legalRule:manage");
  const command = parseWithSchema(legalRuleScopeSchema, raw);
  return prisma.$transaction(async (tx) => {
    const rule = await lockRule(tx, actor, command);
    await touchRule(tx, actor, rule, { isActive: false });
    return { legalRuleId: rule.id };
  });
}
