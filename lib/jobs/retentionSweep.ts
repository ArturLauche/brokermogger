/**
 * Retention sweep: apply the instance windows from system settings.
 *
 * Evidence files are purged through the existing storage-aware handlers.
 * Append-only tables are deleted only through `withAppendOnlyDeletes`.
 * A dry run counts candidates without writing.
 */
import { recordAudit } from "@/lib/audit/service";
import { getSetting } from "@/lib/config/runtimeSettings";
import {
  countExpiredTemporaryEvidence,
  countRetentionDueEvidence,
  countUnfinishedFilePurges,
  listExpiredTemporaryEvidence,
  listRetentionDueEvidence,
  listUnfinishedFilePurges,
} from "@/lib/db/repositories/evidence";
import {
  countClosedRequestsDueForRetention,
  listClosedRequestsDueForRetention,
} from "@/lib/db/repositories/requests";
import { hasCurrentLease } from "@/lib/db/repositories/jobs";
import {
  countAuditLogsOlderThan,
  countAuditVerificationsOlderThan,
  deleteAuditVerificationsOlderThan,
  countExpiredUnmatchedDelivery,
  expireUnmatchedDelivery,
  countConsentRecordsOlderThan,
  countJobLogsOlderThan,
  countNotificationsOlderThan,
  countOutboundEmailsOlderThan,
  countProcessedWebhookEventsOlderThan,
  deleteAuditLogsOlderThan,
  deleteConsentRecordsOlderThan,
  deleteJobLogsOlderThan,
  deleteNotificationsOlderThan,
  deleteOutboundEmailsOlderThan,
  deleteProcessedWebhookEventsOlderThan,
  deleteRequestHistoryForRetention,
} from "@/lib/db/repositories/retention";
import { createLogger } from "@/lib/observability/logger";
import { systemActor } from "@/lib/permissions/actor";
import { countExpiredRateLimitBuckets, purgeExpiredBuckets } from "@/lib/rateLimit";
import { purgePrivateFile } from "@/lib/storage/privateFiles";
import { mapPool } from "@/lib/async/pool";

import { daysAgo, monthsAgo } from "./datetime";
import type { JobLease, JobResult } from "./types";

const log = createLogger("jobs.retention");
const BATCH = 100;
const MAX_BATCHES = 20;
const MAX_PER_RUN = BATCH * MAX_BATCHES;

export async function runRetentionSweep(
  input: { dryRun: boolean },
  job?: JobLease
): Promise<JobResult> {
  const leaseValid = async () => (!job ? true : hasCurrentLease(job));
  const now = new Date();
  const [
    evidenceMonths,
    closedRequestMonths,
    auditMonths,
    consentMonths,
    jobLogDays,
    emailMonths,
    notificationMonths,
  ] = await Promise.all([
    getSetting("retentionEvidenceMonths"),
    getSetting("retentionClosedRequestMonths"),
    getSetting("retentionAuditLogMonths"),
    getSetting("retentionConsentRecordMonths"),
    getSetting("retentionJobLogDays"),
    getSetting("retentionEmailLogMonths"),
    getSetting("retentionNotificationMonths"),
  ]);

  const evidenceCutoff = monthsAgo(now, evidenceMonths);
  const closedCutoff = monthsAgo(now, closedRequestMonths);
  const auditCutoff = monthsAgo(now, auditMonths);
  const consentCutoff = monthsAgo(now, consentMonths);
  const jobLogCutoff = daysAgo(now, jobLogDays);
  const emailCutoff = monthsAgo(now, emailMonths);
  const notificationCutoff = monthsAgo(now, notificationMonths);

  const counts = {
    evidence: 0,
    filePurgeFailures: 0,
    unfinishedFilePurgesRemaining: 0,
    temporaryIdentity: 0,
    closedRequests: 0,
    closedRequestSnapshots: 0,
    closedRequestEvents: 0,
    jobLogs: 0,
    notifications: 0,
    outboundEmail: 0,
    webhookEvents: 0,
    expiredUnmatchedDelivery: 0,
    auditLogs: 0,
    auditVerifications: 0,
    consentRecords: 0,
    rateLimitBuckets: 0,
  };

  if (input.dryRun) {
    counts.unfinishedFilePurgesRemaining = await countUnfinishedFilePurges();
    counts.expiredUnmatchedDelivery = await countExpiredUnmatchedDelivery(
      daysAgo(now, 1)
    );
    const [
      evidence,
      temporaryIdentity,
      closedRequests,
      jobLogs,
      notifications,
      outboundEmail,
      webhookEvents,
      auditLogs,
      auditVerifications,
      consentRecords,
      rateLimitBuckets,
    ] = await Promise.all([
      countRetentionDueEvidence(evidenceCutoff),
      countExpiredTemporaryEvidence(),
      countClosedRequestsDueForRetention(closedCutoff),
      countJobLogsOlderThan(jobLogCutoff),
      countNotificationsOlderThan(notificationCutoff),
      countOutboundEmailsOlderThan(emailCutoff),
      countProcessedWebhookEventsOlderThan(emailCutoff),
      countAuditLogsOlderThan(auditCutoff),
      countAuditVerificationsOlderThan(auditCutoff),
      countConsentRecordsOlderThan(consentCutoff),
      countExpiredRateLimitBuckets(now),
    ]);
    Object.assign(counts, {
      evidence,
      temporaryIdentity,
      closedRequests,
      jobLogs,
      notifications,
      outboundEmail,
      webhookEvents,
      auditLogs,
      auditVerifications,
      consentRecords,
      rateLimitBuckets,
    });
    log.info({ dryRun: true, ...counts }, "Retention dry run");
    return {
      message:
        "Retention dry run. The consent count includes all age-eligible records, including protected records.",
      metadata: counts,
    };
  }

  const purgeFilesSafely = async (
    files: Parameters<typeof purgePrivateFile>[0][]
  ): Promise<number> => {
    let succeeded = 0;
    await mapPool(files, 5, async (file) => {
      try {
        await purgePrivateFile(file);
        succeeded += 1;
      } catch (error) {
        counts.filePurgeFailures += 1;
        log.error(
          { fileId: file.id, err: error },
          "Storage purge failed during retention sweep; continuing other categories"
        );
      }
    });
    return succeeded;
  };

  if (await leaseValid()) {
    counts.expiredUnmatchedDelivery = await drainCount(
      (take) => expireUnmatchedDelivery(daysAgo(now, 1), take),
      leaseValid
    );
  }
  const unfinishedPurged = (await leaseValid())
    ? await drain(
        () => listUnfinishedFilePurges(BATCH),
        async (files) => purgeFilesSafely(files),
        leaseValid
      )
    : 0;
  const retentionEvidencePurged = (await leaseValid())
    ? await purgeEvidenceBatch(evidenceCutoff, purgeFilesSafely, leaseValid)
    : 0;
  counts.evidence = unfinishedPurged + retentionEvidencePurged;
  counts.temporaryIdentity = (await leaseValid())
    ? await purgeTemporaryIdentity(purgeFilesSafely, leaseValid)
    : 0;
  counts.closedRequests = (await leaseValid())
    ? await drain(
        () => listClosedRequestsDueForRetention(closedCutoff, BATCH),
        async (rows) => {
          const ids = rows.map((row) => row.id);
          const history = await deleteRequestHistoryForRetention(ids, closedCutoff);
          counts.closedRequestSnapshots += history.snapshots;
          counts.closedRequestEvents += history.events;
          return history.requests;
        },
        leaseValid
      )
    : 0;
  counts.jobLogs = (await leaseValid())
    ? await drainCount((take) => deleteJobLogsOlderThan(jobLogCutoff, take), leaseValid)
    : 0;
  counts.notifications = (await leaseValid())
    ? await drainCount(
        (take) => deleteNotificationsOlderThan(notificationCutoff, take),
        leaseValid
      )
    : 0;
  counts.outboundEmail = (await leaseValid())
    ? await drainCount(
        (take) => deleteOutboundEmailsOlderThan(emailCutoff, take),
        leaseValid
      )
    : 0;
  counts.webhookEvents = (await leaseValid())
    ? await drainCount(
        (take) => deleteProcessedWebhookEventsOlderThan(emailCutoff, take),
        leaseValid
      )
    : 0;
  counts.auditLogs = (await leaseValid())
    ? await drainCount((take) => deleteAuditLogsOlderThan(auditCutoff, take), leaseValid)
    : 0;
  counts.auditVerifications = (await leaseValid())
    ? await drainCount(
        (take) => deleteAuditVerificationsOlderThan(auditCutoff, take),
        leaseValid
      )
    : 0;
  counts.consentRecords = (await leaseValid())
    ? await drainCount(
        (take) => deleteConsentRecordsOlderThan(consentCutoff, take),
        leaseValid
      )
    : 0;
  counts.rateLimitBuckets = (await leaseValid()) ? await purgeExpiredBuckets(now) : 0;
  if (!(await leaseValid())) {
    return {
      message: "Retention sweep paused after lease loss.",
      metadata: counts,
    };
  }
  counts.unfinishedFilePurgesRemaining = await countUnfinishedFilePurges();

  await recordAudit({
    actor: systemActor("retention-sweep"),
    action: "system.retention_sweep",
    outcome: counts.filePurgeFailures > 0 ? "ERROR" : "SUCCESS",
    resourceType: "instance",
    metadata: counts,
  });

  if (counts.filePurgeFailures > 0) {
    return {
      message: "Retention sweep partially completed. Some file deletions failed.",
      metadata: counts,
      retryAfterSeconds: 60,
    };
  }

  const saturatedCategory =
    counts.expiredUnmatchedDelivery >= MAX_PER_RUN ||
    unfinishedPurged >= MAX_PER_RUN ||
    retentionEvidencePurged >= MAX_PER_RUN ||
    counts.temporaryIdentity >= MAX_PER_RUN ||
    counts.closedRequests >= MAX_PER_RUN ||
    counts.jobLogs >= MAX_PER_RUN ||
    counts.notifications >= MAX_PER_RUN ||
    counts.outboundEmail >= MAX_PER_RUN ||
    counts.webhookEvents >= MAX_PER_RUN ||
    counts.auditLogs >= MAX_PER_RUN ||
    counts.auditVerifications >= MAX_PER_RUN ||
    counts.consentRecords >= MAX_PER_RUN;
  const needsContinuation = counts.unfinishedFilePurgesRemaining > 0 || saturatedCategory;

  const message =
    counts.unfinishedFilePurgesRemaining > 0
      ? "Retention pass finished; unfinished file purges remain queued."
      : saturatedCategory
        ? "Retention pass reached batch budget; continuing backlog."
        : "Retention sweep complete.";
  log.info(counts, message);
  return {
    message,
    metadata: counts,
    ...(needsContinuation ? { repeatAfterSeconds: 1 } : {}),
  };
}

async function purgeEvidenceBatch(
  cutoff: Date,
  purgeFiles: (files: Parameters<typeof purgePrivateFile>[0][]) => Promise<number>,
  leaseValid: () => Promise<boolean>
): Promise<number> {
  let purged = 0;
  for (let i = 0; i < MAX_BATCHES; i += 1) {
    if (!(await leaseValid())) break;
    const files = await listRetentionDueEvidence(cutoff, BATCH);
    if (files.length === 0) break;
    const succeeded = await purgeFiles(files);
    purged += succeeded;
    if (succeeded === 0) break;
  }
  return purged;
}

async function purgeTemporaryIdentity(
  purgeFiles: (files: Parameters<typeof purgePrivateFile>[0][]) => Promise<number>,
  leaseValid: () => Promise<boolean>
): Promise<number> {
  let purged = 0;
  for (let i = 0; i < MAX_BATCHES; i += 1) {
    if (!(await leaseValid())) break;
    const files = await listExpiredTemporaryEvidence(BATCH);
    if (files.length === 0) break;
    const succeeded = await purgeFiles(files);
    purged += succeeded;
    if (succeeded === 0) break;
  }
  return purged;
}

async function drain<T>(
  load: () => Promise<T[]>,
  apply: (rows: T[]) => Promise<number>,
  leaseValid: () => Promise<boolean>
): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i += 1) {
    if (!(await leaseValid())) break;
    const rows = await load();
    if (rows.length === 0) break;
    const handled = await apply(rows);
    total += handled;
    if (handled === 0) break;
  }
  return total;
}

async function drainCount(
  apply: (take: number) => Promise<number>,
  leaseValid: () => Promise<boolean>
): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i += 1) {
    if (!(await leaseValid())) break;
    const removed = await apply(BATCH);
    total += removed;
    if (removed < BATCH) break;
  }
  return total;
}
