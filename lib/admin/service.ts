/**
 * Admin console helpers.
 */

import type { JobReview } from "./jobCommands";
import { recordAudit } from "@/lib/audit/service";
import {
  getAuditVerificationStatus,
  requestAuditVerification,
} from "@/lib/db/repositories/auditVerification";
import { readOperationalMetrics } from "@/lib/db/repositories/metrics";
import {
  countAdminOverview,
  createBreakGlassGrant,
  listActiveBreakGlassGrants,
  listAdminAudit,
  listAdminJobs,
  retryJobRow,
  cancelJobRow,
  revokeAdminAction,
} from "@/lib/db/repositories/admin";
import type { ActorContext } from "@/lib/permissions/actor";
import { requirePermission } from "@/lib/permissions/policy";

export async function openAdminConsole(actor: ActorContext) {
  requirePermission(actor, "admin:console:access");
  await recordAudit({
    actor,
    action: "admin.console_accessed",
    resourceType: "instance",
  });
  return countAdminOverview(actor);
}

export async function getAdminJobs(actor: ActorContext, raw: unknown = {}) {
  requirePermission(actor, "admin:job:read");
  return listAdminJobs(actor, raw);
}

export async function retryAdminJob(
  actor: ActorContext,
  jobId: string,
  review: JobReview
) {
  requirePermission(actor, "admin:job:manage");
  await retryJobRow(actor, jobId, review);
}

export async function cancelAdminJob(
  actor: ActorContext,
  jobId: string,
  review: JobReview
) {
  requirePermission(actor, "admin:job:manage");
  await cancelJobRow(actor, jobId, review);
}

export async function getAdminAudit(actor: ActorContext, raw: unknown = {}) {
  requirePermission(actor, "admin:audit:read");
  return listAdminAudit(actor, raw);
}

export async function getAdminAuditVerification(actor: ActorContext) {
  requirePermission(actor, "admin:audit:read");
  return getAuditVerificationStatus(actor);
}

export async function requestAdminAuditVerification(
  actor: ActorContext,
  raw: unknown = {}
) {
  return requestAuditVerification(actor, raw, { recordAudit: true });
}

export async function getAdminOperationalMetrics(actor: ActorContext) {
  requirePermission(actor, "admin:job:read");
  return readOperationalMetrics();
}

export async function grantBreakGlass(
  actor: ActorContext,
  input: { targetUserId: string; justification: string; durationHours: number }
) {
  requirePermission(actor, "admin:user:list");
  return createBreakGlassGrant(actor, input);
}

export async function revokeBreakGlass(actor: ActorContext, grantId: string) {
  requirePermission(actor, "admin:user:list");
  await revokeAdminAction(actor, grantId);
}

export async function listBreakGlass(actor: ActorContext) {
  requirePermission(actor, "admin:audit:read");
  return listActiveBreakGlassGrants(actor);
}
