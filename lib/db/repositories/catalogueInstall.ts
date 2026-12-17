/**
 * Instance-admin wrapper around the catalogue install engine.
 *
 * The engine (lib/catalogue/install.ts) takes a PrismaClient and stays outside
 * the request path; this repository supplies the shared client, enforces the
 * instance-admin permission, resolves the target label from the validated
 * environment and writes the audit event when the apply changed something.
 * A no-op run (already current) writes no audit event, so repeated clicks are
 * idempotent end to end.
 *
 * The audit entry is written after the apply commits because the seed writers
 * own their transactions; an audit failure therefore cannot roll back the
 * catalogue write, but the install is idempotent and converges on a re-run.
 */
import { recordAuditOrThrow } from "@/lib/audit/service";
import {
  applyCatalogueInstall,
  resolveCatalogueTarget,
  type CatalogueInstallApplyResult,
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
    await recordAuditOrThrow({
      actor,
      action: "admin.catalogue_installed",
      resourceType: "instance",
      metadata: {
        target: result.target,
        status: result.status,
        steps: result.steps.map(
          (step) =>
            `${step.step}: created ${step.created}, updated ${step.updated}, skipped ${step.skipped}, removed ${step.removed}`
        ),
        conflicts: result.conflicts,
      },
    });
  }

  return result;
}
