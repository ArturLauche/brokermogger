/**
 * Instance-admin wrapper around the catalogue install engine.
 *
 * The engine (lib/catalogue/install.ts) takes a PrismaClient and stays outside
 * the request path; this repository supplies the shared client, enforces the
 * instance-admin permission, resolves the target label from the validated
 * environment and writes the audit event for the apply.
 *
 * The audit entry is written after the apply commits because the seed writers
 * own their transactions; an audit failure therefore cannot roll back the
 * catalogue write. `ensureCatalogueInstallAudit` closes that gap: a no-op run
 * whose content fingerprint has no audit event yet (the earlier run's audit
 * write was lost) writes a recovered event, while a repeat no-op run with an
 * existing event writes nothing, so repeated clicks stay idempotent end to end
 * and an installed catalogue never stays permanently unaudited.
 */
import { recordAuditOrThrow } from "@/lib/audit/service";
import {
  applyCatalogueInstall,
  resolveCatalogueTarget,
  type CatalogueInstallApplyResult,
  type CatalogueInstallClient,
} from "@/lib/catalogue/install";
import { env } from "@/lib/config/env";
import { prisma } from "@/lib/db/client";
import type { ActorContext } from "@/lib/permissions/actor";
import { requirePermission } from "@/lib/permissions/policy";

import { invalidateCatalogCache } from "./catalog";

export async function applyReviewedCatalogueInstall(
  actor: ActorContext
): Promise<CatalogueInstallApplyResult> {
  requirePermission(actor, "admin:settings:manage");

  const target = await resolveCatalogueTarget(prisma, env.DATABASE_URL);
  const result = await applyCatalogueInstall(prisma, target);

  if (result.changed) {
    // Jurisdictions and published rules are cached in-process for a short TTL.
    invalidateCatalogCache();
  }
  await ensureCatalogueInstallAudit(prisma, actor, result, "admin-ui");

  return result;
}

/**
 * Writes the audit event for a catalogue install apply, shared by the admin
 * UI wrapper and the install CLI so both leave the same evidence.
 *
 * A changed install always writes exactly one event. A no-op run writes
 * nothing when an event for the same content fingerprint already exists; when
 * none exists, the earlier run's audit write was lost (the audit is appended
 * after the apply commits), so the no-op run writes a recovered event marked
 * `recovered: true` instead of leaving the installed catalogue unaudited.
 *
 * The fingerprint is stored as a 16-character prefix: the audit metadata
 * scrubber drops opaque values of 40+ characters as potential tokens, and the
 * prefix is sufficient to recognise the same catalogue content.
 */
export async function ensureCatalogueInstallAudit(
  client: CatalogueInstallClient,
  actor: ActorContext,
  result: CatalogueInstallApplyResult,
  via: "admin-ui" | "cli"
): Promise<"written" | "already-audited"> {
  const metadata = {
    target: result.target,
    status: result.status,
    fingerprint: result.fingerprint.slice(0, 16),
    via,
    steps: result.steps.map(
      (step) =>
        `${step.step}: created ${step.created}, updated ${step.updated}, skipped ${step.skipped}, removed ${step.removed}`
    ),
    conflicts: result.conflicts,
  };

  if (!result.changed) {
    const existing = await client.auditLog.findFirst({
      where: {
        action: "admin.catalogue_installed",
        metadata: { path: ["fingerprint"], equals: metadata.fingerprint },
      },
      select: { id: true },
    });
    if (existing) return "already-audited";
    await recordAuditOrThrow({
      actor,
      action: "admin.catalogue_installed",
      resourceType: "instance",
      metadata: { ...metadata, recovered: true },
    });
    return "written";
  }

  await recordAuditOrThrow({
    actor,
    action: "admin.catalogue_installed",
    resourceType: "instance",
    metadata,
  });
  return "written";
}
