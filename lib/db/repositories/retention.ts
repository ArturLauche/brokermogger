/**
 * Batch deletes used only by the retention sweep. Personal data is not logged.
 */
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
  return withAppendOnlyDeletes(async (tx) => {
    // Group by profile and delete only a contiguous oldest prefix of
    // unreferenced expired records under each profile lock so the per-profile
    // consent hash chain stays contiguous and open requests retain their proof.
    const candidateProfiles = await tx.consentRecord.findMany({
      where: { createdAt: { lt: cutoff } },
      distinct: ["profileId"],
      select: { profileId: true },
      orderBy: { profileId: "asc" },
      take,
    });
    if (candidateProfiles.length === 0) return 0;

    let remaining = take;
    let deletedTotal = 0;
    for (const { profileId } of candidateProfiles) {
      if (remaining <= 0) break;
      await tx.$executeRaw`SELECT 1 FROM "UserProfile" WHERE id = ${profileId} FOR UPDATE`;
      await tx.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtext(${`brokermogger_consent_${profileId}`}))
      `;
      const ordered = await tx.consentRecord.findMany({
        where: { profileId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, createdAt: true },
        take: remaining + 1,
      });
      if (ordered.length === 0) continue;
      const candidateIds = ordered
        .filter((row) => row.createdAt < cutoff)
        .slice(0, remaining)
        .map((row) => row.id);
      if (candidateIds.length === 0) continue;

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
        if (prefixIds.length >= remaining) break;
        if (row.createdAt >= cutoff || protectedIds.has(row.id)) break;
        prefixIds.push(row.id);
      }
      if (prefixIds.length === 0) continue;

      const result = await tx.consentRecord.deleteMany({
        where: { id: { in: prefixIds } },
      });
      deletedTotal += result.count;
      remaining -= result.count;
    }
    return deletedTotal;
  });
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
  requestIds: readonly string[]
): Promise<{ snapshots: number; events: number; responses: number; requests: number }> {
  if (requestIds.length === 0) {
    return { snapshots: 0, events: 0, responses: 0, requests: 0 };
  }
  const ids = [...requestIds];
  return withAppendOnlyDeletes(async (tx) => {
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
