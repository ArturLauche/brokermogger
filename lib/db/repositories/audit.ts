/**
 * Persistence for the append-only, hash chained `AuditLog` table.
 *
 * This repository is infrastructure, not user data: audit rows are written on
 * behalf of an actor but are never owned by one, so there is no ownership
 * scoping here. Reading audit data for the admin console goes through
 * `admin:audit:read` in the calling service. The hash itself is computed by
 * `lib/audit/record.ts`; this module only guarantees that the chain is
 * serialised (advisory lock) and that the previous row is read inside the same
 * transaction as the insert.
 */
import { type AuditOutcome, Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/client";
import {
  appendAuditLogInTransaction,
  type AppendedAuditLog,
  type AuditLogInsert,
} from "./auditAppend";
export {
  appendAuditLogInTransaction,
  type AppendedAuditLog,
  type AuditLogAppender,
  type AuditLogInsert,
} from "./auditAppend";

/** Row shape needed to recompute the chain. */
export interface AuditChainRow {
  id: string;
  sequence: bigint;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  targetUserId: string | null;
  outcome: AuditOutcome;
  metadata: Prisma.JsonValue;
  prevHash: string | null;
  hash: string;
  createdAt: Date;
}

export const CHAIN_SELECT = {
  id: true,
  sequence: true,
  actorUserId: true,
  action: true,
  resourceType: true,
  resourceId: true,
  targetUserId: true,
  outcome: true,
  metadata: true,
  prevHash: true,
  hash: true,
  createdAt: true,
} as const;

/**
 * Appends one row to the audit chain.
 *
 * The transaction takes a session-independent advisory lock so that two
 * concurrent writers cannot read the same predecessor and produce a fork.
 * `computeHash` receives the previous hash and returns the hash of the new row.
 */
export async function appendAuditLog(
  input: AuditLogInsert,
  computeHash: (previousHash: string | null) => string
): Promise<AppendedAuditLog> {
  return prisma.$transaction((tx) => appendAuditLogInTransaction(tx, input, computeHash));
}

export interface AuditChainWindow {
  /** Ascending by sequence, so the chain can be recomputed forward. */
  rows: AuditChainRow[];
  /**
   * Hash of the row immediately before the window, or null when the window
   * starts at the genesis row. Verification anchors on this value.
   */
  previousHash: string | null;
}

/**
 * Returns the newest `limit` rows in ascending order together with the hash of
 * the row that precedes them. Without a limit the whole chain is returned.
 */
export async function listAuditChainWindow(limit?: number): Promise<AuditChainWindow> {
  if (limit === undefined) {
    const rows = await prisma.auditLog.findMany({
      orderBy: { sequence: "asc" },
      select: CHAIN_SELECT,
    });
    return { rows, previousHash: null };
  }

  return prisma.$transaction(
    async (tx) => {
      const newestFirst = await tx.auditLog.findMany({
        orderBy: { sequence: "desc" },
        select: CHAIN_SELECT,
        take: limit,
      });

      const rows = newestFirst.reverse();
      const first = rows[0];
      if (!first) {
        return { rows, previousHash: null };
      }

      const predecessor = await tx.auditLog.findFirst({
        where: { sequence: { lt: first.sequence } },
        orderBy: { sequence: "desc" },
        select: { hash: true },
      });

      return { rows, previousHash: predecessor?.hash ?? null };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
  );
}

export async function findAuditLogByHash(hash: string): Promise<{ id: string } | null> {
  return prisma.auditLog.findFirst({
    where: { hash },
    select: { id: true },
  });
}

export async function countAuditLogs(): Promise<number> {
  return prisma.auditLog.count();
}
