/** Authorized catalogue and operations reads. Private job payloads are never listed. */
import {
  CANCELLABLE_STATUSES,
  RETRYABLE_STATUSES,
  type JobReview,
} from "@/lib/admin/jobCommands";
import { nextRevisionDate } from "./revision";
import { lockAuthorizedAccount } from "./access";
import { z } from "zod";
import type { ActorContext } from "@/lib/permissions/actor";
import { can, requirePermission } from "@/lib/permissions/policy";
import { entityIdSchema } from "@/lib/validation/ids";
import { parseWithSchema } from "@/lib/validation/form";
import { JobStatus, JobType, type Prisma } from "@prisma/client";
import { pageInputSchema, createdBeforeCursor, cursorPage } from "@/lib/pagination";

import { prisma } from "@/lib/db/client";
import { AppError, NotFoundError } from "@/lib/core/errors";
import { recordAuditOrThrow } from "@/lib/audit/service";
import { appendAuditLogInTransaction } from "./audit";

export async function countAdminOverview(actor: ActorContext) {
  requirePermission(actor, "admin:console:access");
  const canReadJobs = can(actor, "admin:job:read").allowed;
  const canReadManualReviews = can(actor, "admin:manualReview:read").allowed;
  const [unverifiedBrokers, rulesWithDrafts, failedJobs, pendingManualReviews] =
    await Promise.all([
      prisma.broker.count({
        where: {
          deletedAt: null,
          verificationStatus: { in: ["UNVERIFIED", "SOURCE_FOUND"] },
        },
      }),
      prisma.legalRule.count({
        where: { deletedAt: null, versions: { some: { status: "DRAFT" } } },
      }),
      canReadJobs
        ? prisma.backgroundJob.count({ where: { status: "FAILED" } })
        : Promise.resolve(null),
      canReadManualReviews
        ? prisma.removalRequest.count({
            where: { status: "MANUAL_REVIEW_REQUIRED", deletedAt: null },
          })
        : Promise.resolve(null),
    ]);

  return { unverifiedBrokers, rulesWithDrafts, failedJobs, pendingManualReviews };
}

const jobListSchema = pageInputSchema.extend({
  status: z.union([z.literal("all"), z.enum(JobStatus)]).default("all"),
  type: z.union([z.literal("all"), z.enum(JobType)]).default("all"),
  search: z.string().trim().max(100).default(""),
});
export async function listAdminJobs(actor: ActorContext, raw: unknown = {}) {
  requirePermission(actor, "admin:job:read");
  const input = parseWithSchema(jobListSchema, raw);
  const where: Prisma.BackgroundJobWhereInput = {
    ...(input.status !== "all" ? { status: input.status } : {}),
    ...(input.type !== "all" ? { type: input.type } : {}),
    ...(input.search
      ? {
          OR: [
            { id: { contains: input.search, mode: "insensitive" } },
            { relatedRequestId: { contains: input.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.backgroundJob.findMany({
      where: { AND: [where, createdBeforeCursor(input.cursor)] },
      select: {
        id: true,
        createdAt: true,
        type: true,
        status: true,
        runAt: true,
        updatedAt: true,
        lockedAt: true,
        attemptCount: true,
        maxAttempts: true,
        lastError: true,
        relatedRequestId: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit + 1,
    }),
    prisma.backgroundJob.count({ where }),
  ]);
  return { ...cursorPage(rows, input.limit), total };
}

const auditListSchema = pageInputSchema.extend({
  search: z.string().trim().max(100).default(""),
  outcome: z.enum(["all", "SUCCESS", "ERROR", "DENIED"]).default("all"),
});
function beforeAuditSequence(cursor: string | undefined): Prisma.AuditLogWhereInput {
  if (!cursor) return {};
  let sequence: string;
  try {
    sequence = z
      .string()
      .regex(/^[1-9]\d{0,18}$/)
      .parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")).sequence);
  } catch {
    throw new AppError({
      code: "VALIDATION_FAILED",
      message: "This audit page link is invalid. Open the first page and try again.",
    });
  }
  if (BigInt(sequence) > 9223372036854775807n)
    throw new AppError({
      code: "VALIDATION_FAILED",
      message: "This audit page link is invalid.",
    });
  return { sequence: { lt: BigInt(sequence) } };
}
export async function listAdminAudit(actor: ActorContext, raw: unknown = {}) {
  requirePermission(actor, "admin:audit:read");
  const input = parseWithSchema(auditListSchema, raw);
  const where: Prisma.AuditLogWhereInput = {
    ...(input.outcome !== "all" ? { outcome: input.outcome } : {}),
    ...(input.search
      ? {
          OR: [
            { action: { contains: input.search, mode: "insensitive" } },
            { resourceType: { contains: input.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({
      where: { AND: [where, beforeAuditSequence(input.cursor)] },
      select: {
        id: true,
        sequence: true,
        createdAt: true,
        action: true,
        resourceType: true,
        resourceId: true,
        outcome: true,
      },
      orderBy: { sequence: "desc" },
      take: input.limit + 1,
    }),
    prisma.auditLog.count({ where }),
  ]);
  const items = rows.slice(0, input.limit);
  const last = items.at(-1);
  return {
    items,
    total,
    nextCursor:
      rows.length > input.limit && last
        ? Buffer.from(JSON.stringify({ sequence: last.sequence.toString() })).toString(
            "base64url"
          )
        : null,
  };
}

export async function createBreakGlassGrant(actor: ActorContext, raw: unknown) {
  requirePermission(actor, "admin:user:list");
  const command = parseWithSchema(
    z.object({
      targetUserId: entityIdSchema,
      justification: z.string().trim().min(20).max(2000),
      durationHours: z.number().int().min(1).max(24),
    }),
    raw
  );
  return prisma.$transaction(async (tx) => {
    await lockAuthorizedAccount(tx, actor, "admin:user:list");
    if (
      !(await tx.user.findFirst({
        where: { id: command.targetUserId, deletedAt: null },
        select: { id: true },
      }))
    )
      throw new AppError({
        code: "NOT_FOUND",
        message: "This account is not available for emergency access.",
      });
    const grant = await tx.adminAction.create({
      data: {
        adminUserId: actor.userId,
        type: "BREAK_GLASS_GRANT",
        targetUserId: command.targetUserId,
        justification: command.justification,
        grantExpiresAt: new Date(Date.now() + command.durationHours * 3_600_000),
      },
    });
    await recordAuditOrThrow(
      {
        actor,
        action: "admin.break_glass_granted",
        resourceType: "user",
        resourceId: command.targetUserId,
        targetUserId: command.targetUserId,
      },
      (entry, hash) => appendAuditLogInTransaction(tx, entry, hash)
    );
    return grant;
  });
}

export async function findActiveGrantForAdmin(actor: ActorContext) {
  requirePermission(actor, "admin:user:list");
  return prisma.adminAction.findFirst({
    where: {
      adminUserId: actor.userId,
      type: "BREAK_GLASS_GRANT",
      revokedAt: null,
      grantExpiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function listActiveBreakGlassGrants(actor: ActorContext) {
  requirePermission(actor, "admin:audit:read");
  return prisma.adminAction.findMany({
    where: {
      type: "BREAK_GLASS_GRANT",
      revokedAt: null,
      grantExpiresAt: { gt: new Date() },
    },
    select: { id: true, targetUserId: true, grantExpiresAt: true, adminUserId: true },
    orderBy: { createdAt: "desc" },
  });
}

export async function revokeAdminAction(actor: ActorContext, id: string) {
  requirePermission(actor, "admin:user:list");
  const cleanId = parseWithSchema(entityIdSchema, id);
  return prisma.$transaction(async (tx) => {
    await lockAuthorizedAccount(tx, actor, "admin:user:list");
    const existing = await tx.adminAction.findFirst({
      where: { id: cleanId, type: "BREAK_GLASS_GRANT", revokedAt: null },
    });
    if (!existing)
      throw new NotFoundError(
        "This emergency access grant does not exist or is already revoked."
      );
    const updated = await tx.adminAction.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });
    await recordAuditOrThrow(
      {
        actor,
        action: "admin.break_glass_revoked",
        resourceType: "user",
        resourceId: existing.targetUserId ?? existing.id,
        targetUserId: existing.targetUserId,
        metadata: { grantId: existing.id },
      },
      (entry, hash) => appendAuditLogInTransaction(tx, entry, hash)
    );
    return updated;
  });
}

function reviewedJobWhere(
  id: string,
  review: JobReview,
  allowed: readonly JobStatus[]
): Prisma.BackgroundJobWhereInput {
  return {
    id,
    status: { equals: review.status, in: [...allowed] },
    attemptCount: review.attemptCount,
    runAt: review.runAt,
    // Renewing the same lease updates updatedAt. Starting another attempt changes lockedAt.
    ...(review.status === "RUNNING"
      ? { lockedAt: review.lockedAt }
      : { updatedAt: review.updatedAt }),
  };
}

export async function retryJobRow(actor: ActorContext, jobId: string, review: JobReview) {
  requirePermission(actor, "admin:job:manage");
  const cleanJobId = parseWithSchema(entityIdSchema, jobId);
  return prisma.$transaction(async (tx) => {
    if (!actor.isSystem) await lockAuthorizedAccount(tx, actor, "admin:job:manage");
    const result = await tx.backgroundJob.updateMany({
      where: reviewedJobWhere(cleanJobId, review, RETRYABLE_STATUSES),
      data: {
        status: "RETRYABLE",
        updatedAt: nextRevisionDate(review.updatedAt),
        runAt: new Date(),
        attemptCount: 0,
        lastError: null,
        completedAt: null,
        cancelledAt: null,
        lockedAt: null,
        lockedBy: null,
        lockExpiresAt: null,
        leaseToken: null,
      },
    });
    if (result.count !== 1)
      throw new AppError({
        code: "CONFLICT",
        message: "This job changed or is no longer retryable. Review its current status.",
      });
    await recordAuditOrThrow(
      {
        actor,
        action: "admin.job_retried",
        resourceType: "background_job",
        resourceId: cleanJobId,
      },
      (entry, hash) => appendAuditLogInTransaction(tx, entry, hash)
    );
    return result;
  });
}

export async function cancelJobRow(
  actor: ActorContext,
  jobId: string,
  review: JobReview
) {
  requirePermission(actor, "admin:job:manage");
  const cleanJobId = parseWithSchema(entityIdSchema, jobId);
  return prisma.$transaction(async (tx) => {
    if (!actor.isSystem) await lockAuthorizedAccount(tx, actor, "admin:job:manage");
    const result = await tx.backgroundJob.updateMany({
      where: reviewedJobWhere(cleanJobId, review, CANCELLABLE_STATUSES),
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        leaseToken: null,
        lockedAt: null,
        lockedBy: null,
        lockExpiresAt: null,
        lastError:
          "Cancelled by instance admin. A provider operation already started may still complete.",
      },
    });
    if (result.count !== 1)
      throw new AppError({
        code: "CONFLICT",
        message:
          "This job changed or can no longer be cancelled. Review its current status.",
      });
    await recordAuditOrThrow(
      {
        actor,
        action: "admin.job_cancelled",
        resourceType: "background_job",
        resourceId: cleanJobId,
      },
      (entry, hash) => appendAuditLogInTransaction(tx, entry, hash)
    );
    return result;
  });
}

export type { Prisma };
