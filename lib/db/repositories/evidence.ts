/**
 * Ownership-scoped evidence files.
 */
import type { EvidenceKind, Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/client";
import { AppError, NotFoundError } from "@/lib/core/errors";
import type { ActorContext } from "@/lib/permissions/actor";
import { isCrossAccountAccess, requirePermission } from "@/lib/permissions/policy";
import { recordAuditOrThrow } from "@/lib/audit/service";
import { ownedEvidenceLinks } from "./evidenceScope";
import { verificationReplyWhere } from "./responseScope";
import { invalidateAccountExportsInTx } from "./accountExports";
import { lockActiveAccount } from "./access";
import { evidenceListSchema } from "@/lib/evidence/queries";
import { parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";
import { createdBeforeCursor, cursorPage } from "@/lib/pagination";

export async function listOwnedEvidence(
  actor: ActorContext,
  profileId: string | null,
  raw: unknown = {}
) {
  requirePermission(actor, "evidence:read", { ownerUserId: actor.userId });
  const input = parseWithSchema(evidenceListSchema, raw);
  const ownedProfile =
    !profileId ||
    Boolean(
      await prisma.userProfile.findFirst({
        where: {
          id: parseWithSchema(entityIdSchema, profileId),
          ownerUserId: actor.userId,
          deletedAt: null,
        },
        select: { id: true },
      })
    );
  const now = new Date();
  const where: Prisma.EvidenceFileWhereInput = {
    userId: actor.userId,
    user: { status: "ACTIVE", deletionRequestedAt: null },
    deletedAt: null,
    storageState: "READY",
    kind: input.kind === "all" ? { not: "ACCOUNT_EXPORT" } : input.kind,
    ...(input.requestId ? { removalRequestId: input.requestId } : {}),
    ...(!ownedProfile ? { id: { in: [] } } : {}),
    AND: [
      ownedEvidenceLinks(actor.userId, profileId),
      ...(input.expiry === "available"
        ? [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }]
        : input.expiry === "expired"
          ? [{ expiresAt: { lte: now } }]
          : []),
      ...(input.search
        ? [
            {
              OR: [
                {
                  filenameMasked: {
                    contains: input.search,
                    mode: "insensitive" as const,
                  },
                },
                {
                  removalRequest: {
                    broker: {
                      legalName: { contains: input.search, mode: "insensitive" as const },
                    },
                  },
                },
              ],
            },
          ]
        : []),
    ],
  };
  const [rows, total] = await Promise.all([
    prisma.evidenceFile.findMany({
      where: { AND: [where, createdBeforeCursor(input.cursor)] },
      select: {
        id: true,
        createdAt: true,
        kind: true,
        expiresAt: true,
        byteSize: true,
        filenameMasked: true,
        removalRequest: {
          select: {
            id: true,
            externalReference: true,
            broker: { select: { legalName: true } },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit + 1,
    }),
    prisma.evidenceFile.count({ where }),
  ]);
  return { ...cursorPage(rows, input.limit), total };
}

async function readFileWithOwner(evidenceId: string) {
  const result = await prisma.evidenceFile.findFirst({
    where: {
      id: evidenceId,
      deletedAt: null,
      user: { status: "ACTIVE", deletionRequestedAt: null, deletedAt: null },
    },
    include: {
      profile: { select: { ownerUserId: true } },
      removalRequest: {
        select: {
          userId: true,
          profileId: true,
          profile: { select: { ownerUserId: true } },
        },
      },
    },
  });
  if (!result) throw new NotFoundError("This file does not exist.");
  const { profile, removalRequest, ...file } = result;
  if (
    (profile && profile.ownerUserId !== file.userId) ||
    (removalRequest &&
      (removalRequest.userId !== file.userId ||
        removalRequest.profile.ownerUserId !== file.userId ||
        (file.profileId && file.profileId !== removalRequest.profileId)))
  ) {
    throw new NotFoundError("This file does not exist.");
  }
  return file;
}

export async function getOwnedEvidence(actor: ActorContext, evidenceId: string) {
  const file = await readFileWithOwner(evidenceId);
  requirePermission(actor, "evidence:read", { ownerUserId: file.userId });
  if (isCrossAccountAccess(actor, { ownerUserId: file.userId })) {
    await recordAuditOrThrow({
      actor,
      action: "admin.user_data_viewed",
      resourceType: "evidence_file",
      resourceId: file.id,
      targetUserId: file.userId,
    });
    return { ...file, filenameEnc: null, metadata: {} };
  }
  return file;
}

export async function getOwnedEvidenceForDownload(
  actor: ActorContext,
  evidenceId: string,
  options: { allowAccountExport?: boolean } = {}
) {
  const file = await readFileWithOwner(evidenceId);
  requirePermission(actor, "evidence:download", { ownerUserId: file.userId });
  if (file.kind === "ACCOUNT_EXPORT" && !options.allowAccountExport) {
    throw new NotFoundError("This file does not exist.");
  }
  if (
    file.storageState !== "READY" ||
    file.purgedAt ||
    (file.expiresAt && file.expiresAt <= new Date())
  ) {
    throw new NotFoundError("This file is expired or no longer available.");
  }
  return file;
}

export async function scheduleOwnedEvidencePurge(actor: ActorContext, id: string) {
  const ref = await prisma.evidenceFile.findFirst({
    where: {
      id,
      deletedAt: null,
      user: { status: "ACTIVE", deletionRequestedAt: null, deletedAt: null },
    },
    select: { userId: true },
  });
  if (!ref) throw new NotFoundError("This file does not exist.");
  requirePermission(actor, "evidence:delete", { ownerUserId: ref.userId });
  return prisma.$transaction(async (tx) => {
    await lockActiveAccount(tx, ref.userId);
    const file = await tx.evidenceFile.findUniqueOrThrow({ where: { id } });
    if (file.deletedAt !== null || file.storageState === "PURGED") {
      return file;
    }
    if (file.kind !== "ACCOUNT_EXPORT")
      await invalidateAccountExportsInTx(tx, file.userId);
    return tx.evidenceFile.update({
      where: { id },
      data: {
        storageState: "PURGE_PENDING",
        deletedAt: new Date(),
        purgeRequestedAt: new Date(),
      },
    });
  });
}

export async function hasPendingVerification(actor: ActorContext, requestId: string) {
  const request = await prisma.removalRequest.findFirst({
    where: { id: requestId, deletedAt: null },
    select: { userId: true },
  });
  if (!request) throw new NotFoundError("This request does not exist.");
  requirePermission(actor, "evidence:upload", { ownerUserId: request.userId });
  return Boolean(
    await prisma.removalRequest.findFirst({
      where: {
        id: requestId,
        status: "BROKER_REQUESTED_VERIFICATION",
        responses: {
          some: verificationReplyWhere(request.userId),
        },
      },
      select: { id: true },
    })
  );
}

export interface PrivateFileIntent {
  id: string;
  userId: string;
  profileId: string | null;
  removalRequestId: string | null;
  kind: EvidenceKind;
  storageKey: string;
  storageBackend: string;
  contentType: string;
  byteSize: number;
  checksumSha256: string;
  encryptionKeyId: string;
  filenameEnc: string;
  filenameMasked: string;
  expiresAt: Date | null;
  identityConsentRecordId: string | null;
  /**
   * Daily fair-use upload limit for user-initiated uploads. Only passed by the
   * user upload path; system-generated reports and exports never carry it.
   */
  dailyUploadLimit?: number;
}

export async function createPrivateFileIntent(
  actor: ActorContext,
  input: PrivateFileIntent
) {
  requirePermission(actor, "evidence:upload", { ownerUserId: input.userId });
  // dailyUploadLimit is an enforcement input, never a column: keep it out of
  // the create data spread below.
  const { dailyUploadLimit, ...fileIntent } = input;
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM "User" WHERE "id" = ${input.userId} FOR UPDATE`;
    const owner = await tx.user.findFirst({
      where: {
        id: input.userId,
        status: "ACTIVE",
        deletionRequestedAt: null,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!owner)
      throw new AppError({ code: "FORBIDDEN", message: "This account is not active." });
    if (dailyUploadLimit !== undefined && !actor.isSystem) {
      // The account row is locked FOR UPDATE above, so concurrent uploads
      // serialize here and cannot race past the limit. Fixed UTC day window,
      // matching the rate-limit window convention.
      const dayStart = new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000);
      const uploadsToday = await tx.evidenceFile.count({
        where: {
          userId: input.userId,
          // Only user-initiated uploads count: system-generated reports and
          // exports are stored with createdById null.
          createdById: input.userId,
          createdAt: { gte: dayStart },
          deletedAt: null,
        },
      });
      if (uploadsToday >= dailyUploadLimit) {
        throw new AppError({
          code: "QUOTA_EXCEEDED",
          message: `The daily limit of ${dailyUploadLimit} evidence uploads was reached. Try again tomorrow, or remove a file you no longer need.`,
          details: { limit: dailyUploadLimit },
        });
      }
    }
    if (
      input.profileId &&
      !(await tx.userProfile.findFirst({
        where: { id: input.profileId, ownerUserId: input.userId, deletedAt: null },
        select: { id: true },
      }))
    ) {
      throw new NotFoundError("This profile does not exist.");
    }
    if (
      input.removalRequestId &&
      !(await tx.removalRequest.findFirst({
        where: {
          id: input.removalRequestId,
          userId: input.userId,
          ...(input.profileId ? { profileId: input.profileId } : {}),
          deletedAt: null,
        },
        select: { id: true },
      }))
    ) {
      throw new NotFoundError("This request does not exist.");
    }
    if (input.kind === "IDENTITY_DOCUMENT") {
      const verification =
        input.removalRequestId &&
        (await tx.removalRequest.findFirst({
          where: {
            id: input.removalRequestId,
            userId: input.userId,
            deletedAt: null,
            status: "BROKER_REQUESTED_VERIFICATION",
            responses: {
              some: verificationReplyWhere(input.userId),
            },
          },
          select: { profileId: true },
        }));
      const consent =
        input.identityConsentRecordId &&
        (await tx.consentRecord.findFirst({
          where: {
            id: input.identityConsentRecordId,
            actorUserId: input.userId,
            removalRequestId: input.removalRequestId,
            purpose: "IDENTITY_VERIFICATION",
            revokedAt: null,
          },
          select: { id: true },
        }));
      if (!verification || !consent)
        throw new AppError({
          code: "CONSENT_INVALID",
          message:
            "A current broker verification request and your explicit storage consent are required.",
        });
    }
    return tx.evidenceFile.create({
      data: {
        ...fileIntent,
        encryption: "APPLICATION_AES_GCM",
        storageState: "UPLOADING",
        isTemporary: input.expiresAt !== null,
        createdById: actor.isSystem ? null : actor.userId,
      },
    });
  });
}

export async function markPrivateFileReady(id: string) {
  const updated = await prisma.evidenceFile.updateMany({
    where: {
      id,
      storageState: "UPLOADING",
      deletedAt: null,
      user: { status: "ACTIVE", deletionRequestedAt: null },
    },
    data: { storageState: "READY" },
  });
  if (updated.count !== 1)
    throw new AppError({
      code: "CONFLICT",
      message: "This upload was cancelled while being stored.",
    });
  return prisma.evidenceFile.findUniqueOrThrow({ where: { id } });
}

export async function markPrivateFilePurgePending(id: string) {
  return prisma.evidenceFile.updateMany({
    where: { id, storageState: { not: "PURGED" } },
    data: {
      storageState: "PURGE_PENDING",
      purgeRequestedAt: new Date(),
      deletedAt: new Date(),
    },
  });
}

function unfinishedFilePurgesWhere(): Prisma.EvidenceFileWhereInput {
  return {
    OR: [
      { storageState: "PURGE_PENDING" },
      {
        storageState: "UPLOADING",
        updatedAt: { lt: new Date(Date.now() - 60 * 60 * 1000) },
      },
    ],
  };
}

export async function countUnfinishedFilePurges() {
  return prisma.evidenceFile.count({ where: unfinishedFilePurgesWhere() });
}

export async function listUnfinishedFilePurges(take = 100, userId?: string) {
  return prisma.evidenceFile.findMany({
    where: { ...unfinishedFilePurgesWhere(), ...(userId ? { userId } : {}) },
    take,
    orderBy: { updatedAt: "asc" },
  });
}

/** Recheck access after the object read and before handing bytes to the caller. */
export async function markEvidenceAccessed(
  actor: ActorContext,
  id: string,
  ownerUserId: string
) {
  requirePermission(actor, "evidence:download", { ownerUserId });
  return prisma.$transaction(async (tx) => {
    await lockActiveAccount(tx, ownerUserId);
    const updated = await tx.evidenceFile.updateMany({
      where: {
        id,
        userId: ownerUserId,
        deletedAt: null,
        storageState: "READY",
        purgedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      data: { accessCount: { increment: 1 }, lastAccessedAt: new Date() },
    });
    if (updated.count !== 1) throw new NotFoundError("This file is no longer available.");
  });
}

function evidenceRetentionWhere(cutoff: Date): Prisma.EvidenceFileWhereInput {
  const closedPastCutoff = [
    { closedAt: { lte: cutoff } },
    { closedAt: null, updatedAt: { lte: cutoff } },
  ];
  return {
    deletedAt: null,
    isTemporary: false,
    OR: [
      { removalRequestId: null, createdAt: { lt: cutoff } },
      { removalRequest: { status: "CLOSED", OR: closedPastCutoff } },
      { removalRequest: { deletedAt: { not: null }, OR: closedPastCutoff } },
    ],
  };
}

export async function listRetentionDueEvidence(cutoff: Date, take = 50) {
  return prisma.evidenceFile.findMany({
    where: evidenceRetentionWhere(cutoff),
    take,
  });
}

export async function countRetentionDueEvidence(cutoff: Date): Promise<number> {
  return prisma.evidenceFile.count({ where: evidenceRetentionWhere(cutoff) });
}

function temporaryEvidenceWhere(): Prisma.EvidenceFileWhereInput {
  return {
    isTemporary: true,
    deletedAt: null,
    expiresAt: { lte: new Date() },
  };
}

export async function listExpiredTemporaryEvidence(take = 50) {
  return prisma.evidenceFile.findMany({
    where: temporaryEvidenceWhere(),
    take,
  });
}

export async function countExpiredTemporaryEvidence(): Promise<number> {
  return prisma.evidenceFile.count({ where: temporaryEvidenceWhere() });
}

export async function markEvidencePurged(id: string) {
  return prisma.evidenceFile.update({
    where: { id },
    data: {
      deletedAt: new Date(),
      purgedAt: new Date(),
      storageState: "PURGED",
      filenameEnc: null,
      filenameMasked: null,
      metadata: {},
    },
  });
}

export type { EvidenceKind };
