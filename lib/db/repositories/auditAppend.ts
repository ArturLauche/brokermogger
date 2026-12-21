/** Transaction-bound audit append. Never acquires an application database client. */
import type { ActorType, AuditOutcome, Prisma, UserRole } from "@prisma/client";

/** Advisory lock key shared by every writer of the audit chain. */
const CHAIN_LOCK_NAME = "brokermogger_audit_chain";

export interface AuditLogInsert {
  actorType: ActorType;
  actorUserId: string | null;
  actorRole: UserRole | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  targetUserId: string | null;
  outcome: AuditOutcome;
  reason: string | null;
  ipHash: string | null;
  userAgentHash: string | null;
  requestId: string | null;
  metadata: Record<string, unknown>;
  /** Set by the caller so that the stored row and the hashed payload agree. */
  createdAt: Date;
}

export interface AppendedAuditLog {
  id: string;
  sequence: bigint;
  prevHash: string | null;
  hash: string;
  createdAt: Date;
}

/** Narrow write port: domain services never receive a database transaction. */
export type AuditLogAppender = (
  input: AuditLogInsert,
  computeHash: (previousHash: string | null) => string
) => Promise<AppendedAuditLog>;

/** Keep mandatory proof and the operation it describes in the same commit. */
export async function appendAuditLogInTransaction(
  tx: Prisma.TransactionClient,
  input: AuditLogInsert,
  computeHash: (previousHash: string | null) => string
): Promise<AppendedAuditLog> {
  await tx.$executeRawUnsafe(
    `SELECT pg_advisory_xact_lock(hashtext($1))`,
    CHAIN_LOCK_NAME
  );

  const previous = await tx.auditLog.findFirst({
    orderBy: { sequence: "desc" },
    select: { hash: true },
  });

  const prevHash = previous?.hash ?? null;
  const hash = computeHash(prevHash);

  const created = await tx.auditLog.create({
    data: {
      actorType: input.actorType,
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      targetUserId: input.targetUserId,
      outcome: input.outcome,
      reason: input.reason,
      ipHash: input.ipHash,
      userAgentHash: input.userAgentHash,
      requestId: input.requestId,
      metadata: input.metadata as Prisma.InputJsonObject,
      prevHash,
      hash,
      createdAt: input.createdAt,
    },
    select: {
      id: true,
      sequence: true,
      prevHash: true,
      hash: true,
      createdAt: true,
    },
  });

  return created;
}
