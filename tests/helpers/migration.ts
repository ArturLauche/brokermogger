import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createPrismaClient } from "@/lib/db/createPrismaClient";
import { testPrisma } from "./db";

import type { PrismaClient } from "@prisma/client";

/** Apply every earlier migration in an isolated schema before inserting real legacy rows.
 * The callback applies the candidate, then can exercise safe deployment re-entry.
 */
export async function rehearseMigration(
  migration: string,
  testUpgrade: (client: PrismaClient, deploy: () => void, name: string) => Promise<void>
) {
  const name = `bm_upgrade_${randomUUID().replaceAll("-", "")}`;
  const url = new URL(process.env.TEST_DATABASE_URL!);
  url.searchParams.set("schema", name);
  const directory = mkdtempSync(join(tmpdir(), "bm-upgrade-"));
  // Schema, pool and timeouts come from the shared adapter factory, which
  // applies `?schema=` to both generated SQL and connection `search_path`.
  const client = createPrismaClient({ connectionString: url.toString() });
  const migrate = () =>
    execFileSync(
      process.execPath,
      [
        resolve("node_modules/prisma/build/index.js"),
        "migrate",
        "deploy",
        "--schema",
        join(directory, "schema.prisma"),
      ],
      {
        cwd: directory,
        env: { ...process.env, DATABASE_URL: url.toString() },
        stdio: "pipe",
        timeout: 60000,
      }
    );
  try {
    cpSync("prisma/schema.prisma", join(directory, "schema.prisma"));
    mkdirSync(join(directory, "migrations"));
    // Prisma 7 requires a config file with `datasource.url`; keep it standalone
    // (no `prisma/config` import) so it resolves inside a bare temp directory.
    writeFileSync(
      join(directory, "prisma.config.ts"),
      'export default { schema: "schema.prisma", migrations: { path: "migrations" }, datasource: { url: process.env.DATABASE_URL } };\n'
    );
    for (const entry of readdirSync("prisma/migrations"))
      if (entry === "migration_lock.toml" || entry < migration)
        cpSync(join("prisma/migrations", entry), join(directory, "migrations", entry), {
          recursive: true,
        });
    migrate();
    let copied = false;
    await testUpgrade(
      client,
      () => {
        if (!copied) {
          cpSync(
            join("prisma/migrations", migration),
            join(directory, "migrations", migration),
            { recursive: true }
          );
          copied = true;
        }
        migrate();
      },
      name
    );
  } finally {
    await client.$disconnect();
    await testPrisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${name}" CASCADE`);
    rmSync(directory, { recursive: true, force: true });
  }
}
