/**
 * Audit service.
 *
 * Every security relevant action in the product writes exactly one `AuditLog`
 * row through `recordAudit()`. Three invariants are enforced here:
 *
 *  1. Only actions from `lib/audit/actions.ts` and resource types from the same
 *     module can be written. The types make an invented string a compile error.
 *  2. The rows form a tamper evident hash chain. `prevHash` is read and `hash`
 *     is written inside one transaction that holds an advisory lock, so
 *     concurrent writers cannot fork the chain.
 *  3. Metadata is scrubbed before it is stored. Sensitive keys are dropped and
 *     values that look like an email address, phone number or token are dropped
 *     as well, so an accidental identifier never reaches the audit trail.
 *
 * Best-effort events use `recordAudit()`, which logs failures and returns null.
 * Mandatory proofs use `recordAuditOrThrow()` with a transaction-bound appender
 * so the operation cannot commit without its evidence (for example consent
 * and authentication admission).
 */
import { chainHash } from "@/lib/security/crypto";
import { auditCanonicalPayload } from "./hash";
export { auditCanonicalPayload } from "./hash";
import {
  appendAuditLog,
  findAuditLogByHash,
  listAuditChainWindow,
  type AuditChainRow,
  type AuditLogAppender,
} from "@/lib/db/repositories/audit";
import { createLogger } from "@/lib/observability/logger";
import type { AuditAction, AuditResourceType } from "./actions";
import {
  writeAuditEntry,
  type AuditActor,
  type AuditEntry,
  type RecordAuditInput,
} from "./record";

// Keep the runtime service's public API stable for request and worker callers.
export {
  anonymousAuditActor,
  scrubAuditMetadata,
  type AnonymousAuditActor,
  type AuditActor,
  type AuditEntry,
  type RecordAuditInput,
  type ScrubResult,
} from "./record";

const log = createLogger("audit");

/**
 * Writes one audit row. Returns null when the write failed, which is logged as
 * an error. Callers that must not continue without an audit entry use
 * `recordAuditOrThrow()`.
 */
export async function recordAudit(input: RecordAuditInput): Promise<AuditEntry | null> {
  try {
    return await recordAuditOrThrow(input);
  } catch (error) {
    log.error(
      { action: input.action, resourceType: input.resourceType, err: error },
      "Failed to write audit entry"
    );
    return null;
  }
}

export async function recordAuditOrThrow(
  input: RecordAuditInput,
  append: AuditLogAppender = appendAuditLog
): Promise<AuditEntry> {
  const entry = await writeAuditEntry(input, append);
  log.debug(
    {
      action: input.action,
      resourceType: input.resourceType,
      outcome: input.outcome ?? "SUCCESS",
      sequence: Number(entry.sequence),
    },
    "Audit entry written"
  );

  return entry;
}

/** Convenience wrapper for the `security.*` actions. */
export async function recordSecurityEvent(input: {
  actor: AuditActor;
  action: Extract<AuditAction, `security.${string}`>;
  resourceType?: AuditResourceType;
  resourceId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<AuditEntry | null> {
  return recordAudit({
    actor: input.actor,
    action: input.action,
    resourceType: input.resourceType ?? "instance",
    resourceId: input.resourceId ?? null,
    outcome: "DENIED",
    reason: input.reason ?? null,
    metadata: input.metadata ?? {},
  });
}

export interface AuditChainProblem {
  auditLogId: string;
  sequence: number;
  problem: "hash_mismatch" | "broken_link";
  expectedHash: string;
  storedHash: string;
}

export interface AuditChainVerification {
  checked: number;
  valid: boolean;
  firstProblem: AuditChainProblem | null;
}

function recomputeHash(previousHash: string | null, row: AuditChainRow): string {
  return chainHash(
    previousHash,
    auditCanonicalPayload({
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      actorUserId: row.actorUserId,
      targetUserId: row.targetUserId,
      outcome: row.outcome,
      createdAt: row.createdAt,
      metadata: row.metadata,
    })
  );
}

/**
 * Recomputes the chain and returns the first inconsistency. Used by the admin
 * console and by the integration tests. Without a limit the whole table is
 * verified; with a limit only the newest `limit` rows are checked, anchored on
 * the hash of the row before the window.
 */
export async function verifyAuditChain(limit?: number): Promise<AuditChainVerification> {
  const { rows, previousHash } = await listAuditChainWindow(limit);

  let expectedPrevHash = previousHash;
  const first = rows[0];
  if (first?.prevHash && expectedPrevHash === null) {
    const predecessor = await findAuditLogByHash(first.prevHash);
    if (!predecessor) {
      expectedPrevHash = first.prevHash;
    }
  }

  for (const [index, row] of rows.entries()) {
    if (row.prevHash !== expectedPrevHash) {
      return {
        checked: index + 1,
        valid: false,
        firstProblem: {
          auditLogId: row.id,
          sequence: Number(row.sequence),
          problem: "broken_link",
          expectedHash: expectedPrevHash ?? "genesis",
          storedHash: row.prevHash ?? "genesis",
        },
      };
    }

    const expectedHash = recomputeHash(expectedPrevHash, row);
    if (expectedHash !== row.hash) {
      return {
        checked: index + 1,
        valid: false,
        firstProblem: {
          auditLogId: row.id,
          sequence: Number(row.sequence),
          problem: "hash_mismatch",
          expectedHash,
          storedHash: row.hash,
        },
      };
    }

    expectedPrevHash = row.hash;
  }

  return { checked: rows.length, valid: true, firstProblem: null };
}
