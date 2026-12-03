import { expect, vi } from "vitest";
import { type Prisma, type PrismaClient } from "@prisma/client";

import { TEST_DATABASE_URL } from "../setup/integration-env";
import {
  createPrismaClient,
  parseDatabaseConnectionSettings,
} from "@/lib/db/createPrismaClient";

/**
 * Prisma client for integration tests. Always bound to TEST_DATABASE_URL by
 * `tests/setup/integration-env.ts`, through the same adapter factory the app uses so
 * `?schema=`, pool size and connection timeouts behave identically.
 */
export const testPrisma: PrismaClient = createPrismaClient({
  connectionString: TEST_DATABASE_URL,
  log: process.env.TEST_LOG_QUERIES === "true" ? ["query", "warn", "error"] : ["error"],
});

const PROTECTED_TABLES = [
  "AuditLog",
  "RemovalRequestEvent",
  "RequestSnapshot",
  "ConsentRecord",
];

/**
 * Truncates every application table. Append-only tables are protected by
 * database triggers, so the retention escape hatch is opened for the
 * truncating transaction only.
 */
export async function resetDatabase(): Promise<void> {
  const { schema } = parseDatabaseConnectionSettings(TEST_DATABASE_URL);
  const tables = await testPrisma.$queryRaw<{ qualifiedName: string }[]>`
    SELECT format('%I.%I', schemaname, tablename) AS "qualifiedName"
    FROM pg_tables
    WHERE schemaname = ${schema} AND tablename <> '_prisma_migrations'
  `;

  if (tables.length === 0) {
    return;
  }

  const quoted = tables.map((table) => table.qualifiedName).join(", ");

  await testPrisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      `SELECT set_config('brokermogger.allow_append_only_delete', 'on', true)`
    );
    await tx.$executeRawUnsafe(`TRUNCATE TABLE ${quoted} RESTART IDENTITY CASCADE`);
  });
}

export { PROTECTED_TABLES };

/** Wait until the other connection reaches the lock held by this fixture. */
export async function waitForBlockedTransaction(tx: Prisma.TransactionClient) {
  await vi.waitFor(
    async () => {
      const [row] = await tx.$queryRaw<{ blocked: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))
      ) AS blocked
    `;
      expect(row?.blocked).toBe(true);
    },
    { timeout: 3000 }
  );
}
