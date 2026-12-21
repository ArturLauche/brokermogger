import { writeAuditEntry } from "@/lib/audit/record";
import type {
  CatalogueInstallApplyResult,
  CatalogueInstallClient,
} from "@/lib/catalogue/install";
import type { ActorContext } from "@/lib/permissions/actor";
import { appendAuditLogInTransaction } from "./auditAppend";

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
  }

  await writeAuditEntry(
    {
      actor,
      action: "admin.catalogue_installed",
      resourceType: "instance",
      metadata: result.changed ? metadata : { ...metadata, recovered: true },
    },
    (input, hash) =>
      client.$transaction((tx) => appendAuditLogInTransaction(tx, input, hash))
  );
  return "written";
}
