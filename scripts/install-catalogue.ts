#!/usr/bin/env tsx
/**
 * Install the reviewed production catalogue on a migrated database.
 *
 *   npm run db:install-catalogue             # dry run: status + plan, no writes
 *   npm run db:install-catalogue -- --apply  # apply the plan
 *
 * The install reuses the production-safe seed writers only: jurisdictions,
 * legal rules, request templates, system settings and the sourced real-broker
 * entries. Demo brokers (isDemoData=true) and demo users are never installed.
 *
 * Exit codes mirror scripts/upgrade-catalogue.ts:
 *   0 success or already current
 *   1 operational error
 *   2 conflict or skipped entries (for example an archived broker slug)
 */
import "dotenv/config";
import { parseArgs } from "node:util";

import {
  applyCatalogueInstall,
  planCatalogueInstall,
  resolveCatalogueTarget,
} from "@/lib/catalogue/install";
import { createPrismaClient } from "@/lib/db/createPrismaClient";
import { ensureCatalogueInstallAudit } from "@/lib/db/repositories/catalogueInstallAudit";
import { systemActor } from "@/lib/permissions/actor";

const usage = `Inspect the catalogue install state: npm run db:install-catalogue
Apply the reviewed catalogue: npm run db:install-catalogue -- --apply`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      apply: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to install the catalogue.");
  }

  // Prisma 7 requires an explicit driver adapter; reuse the app factory so the
  // CLI connects exactly like runtime (schema parameter, pool and timeouts).
  const prisma = createPrismaClient({
    connectionString,
    // Compose supplies only the DB URL; the worker image sets NODE_ENV.
    requireExplicitSsl:
      process.env.NODE_ENV === "production" || process.env.APP_ENV === "production",
    log: ["error"],
  });
  try {
    const target = await resolveCatalogueTarget(prisma, connectionString);
    if (!values.apply) {
      const plan = await planCatalogueInstall(prisma, target);
      console.log(JSON.stringify(plan, null, 2));
      return;
    }
    const result = await applyCatalogueInstall(prisma, target);
    // Mirror the admin-UI wrapper: a changed install leaves exactly one audit
    // event; a no-op run leaves none when the fingerprint is already audited,
    // and writes a recovered event when an earlier run lost its audit write.
    await ensureCatalogueInstallAudit(
      prisma,
      systemActor(`install-catalogue:${result.target}`),
      result,
      "cli"
    );
    console.log(JSON.stringify(result, null, 2));
    if (result.status === "conflict") {
      process.exitCode = 2;
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : "Catalogue install failed. Check the arguments and database configuration, then run a new dry run to verify the current state."
  );
  console.error(usage);
  process.exitCode = 1;
});
