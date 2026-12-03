/**
 * Batch deletes used only by the retention sweep. Personal data is not logged.
 */
import { Prisma } from "@prisma/client";
import { prisma, withAppendOnlyDeletes } from "@/lib/db/client";

function unmatchedDeliveryWhere(cutoff: Date) {
  return {
    ownerUserId: null,
    outboundEmailId: null,
    eventType: { not: "email.received" },
    receivedAt: { lt: cutoff },
    OR: [{ payloadEnc: { not: null } }, { processedAt: null }],
  };
}

export async function countExpiredUnmatchedDelivery(cutoff: Date) {
  return prisma.emailWebhookEvent.count({ where: unmatchedDeliveryWhere(cutoff) });
}

export async function expireUnmatchedDelivery(cutoff: Date, take: number) {
  const rows = await prisma.emailWebhookEvent.findMany({
    where: unmatchedDeliveryWhere(cutoff),
    select: { id: true },
    take,
  });
  if (!rows.length) return 0;
  // Recheck the predicate in case a receipt acquired ownership while we selected the batch.
  return (
    await prisma.emailWebhookEvent.updateMany({
      where: { ...unmatchedDeliveryWhere(cutoff), id: { in: rows.map((row) => row.id) } },
      data: {
        processedAt: new Date(),
        processingError: "unmatched_delivery_expired",
        payloadEnc: null,
        payloadJson: {},
      },
    })
  ).count;
}

export async function deleteJobLogsOlderThan(
  cutoff: Date,
  take: number
): Promise<number> {
  const rows = await prisma.backgroundJobLog.findMany({
    where: { createdAt: { lt: cutoff } },
    select: { id: true },
    take,
  });
  if (rows.length === 0) return 0;
  const result = await prisma.backgroundJobLog.deleteMany({
    where: { id: { in: rows.map((row) => row.id) } },
  });
  return result.count;
}

export async function countJobLogsOlderThan(cutoff: Date): Promise<number> {
  return prisma.backgroundJobLog.count({ where: { createdAt: { lt: cutoff } } });
}

export async function deleteNotificationsOlderThan(
  cutoff: Date,
  take: number
): Promise<number> {
  const rows = await prisma.notification.findMany({
    where: { createdAt: { lt: cutoff } },
    select: { id: true },
    take,
  });
  if (rows.length === 0) return 0;
  const result = await prisma.notification.deleteMany({
    where: { id: { in: rows.map((row) => row.id) } },
  });
  return result.count;
}

export async function countNotificationsOlderThan(cutoff: Date): Promise<number> {
  return prisma.notification.count({ where: { createdAt: { lt: cutoff } } });
}

export async function deleteOutboundEmailsOlderThan(
  cutoff: Date,
  take: number
): Promise<number> {
  const rows = await prisma.outboundEmail.findMany({
    where: { createdAt: { lt: cutoff } },
    select: { id: true },
    take,
  });
  if (rows.length === 0) return 0;
  const result = await prisma.outboundEmail.deleteMany({
    where: { id: { in: rows.map((row) => row.id) } },
  });
  return result.count;
}

export async function countOutboundEmailsOlderThan(cutoff: Date): Promise<number> {
  return prisma.outboundEmail.count({ where: { createdAt: { lt: cutoff } } });
}

export async function deleteProcessedWebhookEventsOlderThan(
  cutoff: Date,
  take: number
): Promise<number> {
  const rows = await prisma.emailWebhookEvent.findMany({
    where: { processedAt: { not: null, lt: cutoff } },
    select: { id: true },
    take,
  });
  if (rows.length === 0) return 0;
  const result = await prisma.emailWebhookEvent.deleteMany({
    where: { id: { in: rows.map((row) => row.id) } },
  });
  return result.count;
}

export async function countProcessedWebhookEventsOlderThan(
  cutoff: Date
): Promise<number> {
  return prisma.emailWebhookEvent.count({
    where: { processedAt: { not: null, lt: cutoff } },
  });
}

export async function deleteAuditLogsOlderThan(
  cutoff: Date,
  take: number
): Promise<number> {
  return withAppendOnlyDeletes(async (tx) => {
    const firstRetained = await tx.auditLog.findFirst({
      where: { createdAt: { gte: cutoff } },
      orderBy: { sequence: "asc" },
      select: { sequence: true },
    });
    const rows = await tx.auditLog.findMany({
      where: {
        createdAt: { lt: cutoff },
        ...(firstRetained ? { sequence: { lt: firstRetained.sequence } } : {}),
      },
      select: { id: true },
      orderBy: { sequence: "asc" },
      take,
    });
    if (rows.length === 0) return 0;
    const result = await tx.auditLog.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    return result.count;
  });
}

export async function countAuditLogsOlderThan(cutoff: Date): Promise<number> {
  const firstRetained = await prisma.auditLog.findFirst({
    where: { createdAt: { gte: cutoff } },
    orderBy: { sequence: "asc" },
    select: { sequence: true },
  });
  return prisma.auditLog.count({
    where: {
      createdAt: { lt: cutoff },
      ...(firstRetained ? { sequence: { lt: firstRetained.sequence } } : {}),
    },
  });
}

export async function countAuditVerificationsOlderThan(cutoff: Date) {
  return prisma.auditChainVerification.count({ where: { completedAt: { lt: cutoff } } });
}
export async function deleteAuditVerificationsOlderThan(cutoff: Date, take: number) {
  const rows = await prisma.auditChainVerification.findMany({
    where: { completedAt: { lt: cutoff } },
    select: { id: true },
    take,
  });
  return (
    await prisma.auditChainVerification.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    })
  ).count;
}

export async function deleteConsentRecordsOlderThan(
  cutoff: Date,
  take: number
): Promise<number> {
  // Paginate across candidate profiles and lock one profile per transaction so
  // profiles with protected oldest records never starve later profiles or hold
  // locks across 100 profiles inside one default-timeout transaction.
  let remaining = take;
  let deletedTotal = 0;
  let profileCursor: string | undefined;

  while (remaining > 0) {
    const candidateProfiles = await prisma.$queryRaw<{ profileId: string }[]>`
      SELECT oldest."profileId"
      FROM (
        SELECT DISTINCT ON ("profileId") id, "profileId"
        FROM "ConsentRecord"
        WHERE "createdAt" < ${cutoff}
          ${profileCursor === undefined ? Prisma.empty : Prisma.sql`AND "profileId" > ${profileCursor}`}
        ORDER BY "profileId", "createdAt", id
      ) AS oldest
      WHERE NOT EXISTS (
        SELECT 1 FROM "RemovalRequest" r
        WHERE r."approvalConsentRecordId" = oldest.id AND r."deletedAt" IS NULL
      ) AND NOT EXISTS (
        SELECT 1 FROM "EvidenceFile" e
        WHERE e."identityConsentRecordId" = oldest.id AND e."storageState" <> 'PURGED'
      )
      ORDER BY oldest."profileId"
      LIMIT ${take}
    `;
    if (candidateProfiles.length === 0) break;

    for (const { profileId } of candidateProfiles) {
      if (remaining <= 0) break;
      const deleted = await withAppendOnlyDeletes(async (tx) => {
        await tx.$executeRaw`SELECT 1 FROM "UserProfile" WHERE id = ${profileId} FOR UPDATE`;
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(hashtext(${`brokermogger_consent_${profileId}`}))
        `;
        const ordered = await tx.consentRecord.findMany({
          where: { profileId, createdAt: { lt: cutoff } },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true },
          take: remaining,
        });
        if (ordered.length === 0) return 0;
        const candidateIds = ordered.map((row) => row.id);

        const activeRequestRefs = await tx.removalRequest.findMany({
          where: {
            deletedAt: null,
            approvalConsentRecordId: { in: candidateIds },
          },
          select: { approvalConsentRecordId: true },
        });
        const activeEvidenceRefs = await tx.evidenceFile.findMany({
          where: {
            storageState: { not: "PURGED" },
            identityConsentRecordId: { in: candidateIds },
          },
          select: { identityConsentRecordId: true },
        });
        const protectedIds = new Set<string>();
        for (const r of activeRequestRefs) {
          if (r.approvalConsentRecordId) protectedIds.add(r.approvalConsentRecordId);
        }
        for (const e of activeEvidenceRefs) {
          if (e.identityConsentRecordId) protectedIds.add(e.identityConsentRecordId);
        }

        const prefixIds: string[] = [];
        for (const row of ordered) {
          if (protectedIds.has(row.id)) break;
          prefixIds.push(row.id);
        }
        if (prefixIds.length === 0) return 0;

        const result = await tx.consentRecord.deleteMany({
          where: { id: { in: prefixIds } },
        });
        return result.count;
      });
      deletedTotal += deleted;
      remaining -= deleted;
    }

    if (candidateProfiles.length < take) break;
    profileCursor = candidateProfiles[candidateProfiles.length - 1]!.profileId;
  }

  return deletedTotal;
}

export async function countConsentRecordsOlderThan(cutoff: Date): Promise<number> {
  return prisma.consentRecord.count({ where: { createdAt: { lt: cutoff } } });
}

/**
 * Removes snapshot bodies, lifecycle events and stored broker replies for
 * closed requests that have reached the retention window. Snapshots and
 * events are append-only; this must run inside the hatch.
 */
export async function deleteRequestHistoryForRetention(
  requestIds: readonly string[],
  cutoff: Date
): Promise<{ snapshots: number; events: number; responses: number; requests: number }> {
  if (requestIds.length === 0) {
    return { snapshots: 0, events: 0, responses: 0, requests: 0 };
  }
  return withAppendOnlyDeletes(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "RemovalRequest"
      WHERE id IN (${Prisma.join(requestIds)})
        AND status = 'CLOSED' AND "deletedAt" IS NULL
        AND COALESCE("closedAt", "updatedAt") <= ${cutoff}
      ORDER BY id
      FOR UPDATE
    `;
    const ids = locked.map(({ id }) => id);
    if (ids.length === 0) {
      return { snapshots: 0, events: 0, responses: 0, requests: 0 };
    }
    const snapshots = await tx.requestSnapshot.deleteMany({
      where: { removalRequestId: { in: ids } },
    });
    const events = await tx.removalRequestEvent.deleteMany({
      where: { removalRequestId: { in: ids } },
    });
    const responses = await tx.brokerResponse.deleteMany({
      where: { removalRequestId: { in: ids } },
    });
    const requests = await tx.removalRequest.updateMany({
      where: { id: { in: ids }, deletedAt: null },
      data: {
        deletedAt: new Date(),
        currentSnapshotId: null,
        approvedSnapshotId: null,
        approvedEnvelopeHash: null,
        approvalConsentRecordId: null,
      },
    });
    return {
      snapshots: snapshots.count,
      events: events.count,
      responses: responses.count,
      requests: requests.count,
    };
  });
}
