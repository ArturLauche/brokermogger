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
import { ensureCatalogueInstallAudit } from "./catalogueInstallAudit";
export { ensureCatalogueInstallAudit } from "./catalogueInstallAudit";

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
