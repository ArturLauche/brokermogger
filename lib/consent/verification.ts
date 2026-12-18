/**
 * Daily consent chain verification, piggybacked on the VERIFY_AUDIT_CHAIN job
 * so tamper evidence for the records that authorize outbound sending is checked
 * on the same schedule as the audit chain itself.
 */
import { recordSecurityEvent } from "@/lib/audit/service";
import { scanConsentChains } from "@/lib/db/repositories/consentVerification";
import type { ClaimedJob } from "@/lib/jobs/types";
import { systemActor } from "@/lib/permissions/actor";

export async function verifyConsentChainsForJob(job: ClaimedJob<"VERIFY_AUDIT_CHAIN">) {
  const result = await scanConsentChains();
  if (result.isValid) {
    return {
      message: `Checked ${result.checkedCount} consent records across ${result.checkedProfiles} profiles; no inconsistency found.`,
      metadata: {
        checkedCount: result.checkedCount,
        checkedProfiles: result.checkedProfiles,
        valid: true,
      },
    };
  }
  await recordSecurityEvent({
    actor: systemActor(job.id),
    action: "security.consent_chain_mismatch",
    resourceType: "consent_record",
    resourceId: result.problemRowId,
    reason: "A consent record failed its hash chain verification.",
    metadata: {
      problemKind: result.problemKind,
      problemProfileId: result.problemProfileId,
      checkedCount: result.checkedCount,
    },
  });
  return {
    message: `Consent chain inconsistency at record ${result.problemRowId ?? "unknown"}: ${result.problemKind ?? "unknown"}.`,
    metadata: {
      checkedCount: result.checkedCount,
      valid: false,
      problemKind: result.problemKind,
    },
  };
}
