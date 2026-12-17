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

import { recordAuditOrThrow } from "@/lib/audit/service";
import {
  applyCatalogueInstall,
  planCatalogueInstall,
  resolveCatalogueTarget,
} from "@/lib/catalogue/install";
import { createPrismaClient } from "@/lib/db/createPrismaClient";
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
  const prisma = createPrismaClient({ connectionString, log: ["error"] });
  try {
    const target = await resolveCatalogueTarget(prisma, connectionString);
    if (!values.apply) {
      const plan = await planCatalogueInstall(prisma, target);
      console.log(JSON.stringify(plan, null, 2));
      return;
    }
    const result = await applyCatalogueInstall(prisma, target);
    // Mirror the admin-UI wrapper: a changed install is a privileged catalogue
    // write and leaves exactly one audit event; a no-op run leaves none.
    if (result.changed) {
      await recordAuditOrThrow({
        actor: systemActor(`install-catalogue:${result.target}`),
        action: "admin.catalogue_installed",
        resourceType: "instance",
        metadata: {
          target: result.target,
          status: result.status,
          via: "cli",
          steps: result.steps.map(
            (step) =>
              `${step.step}: created ${step.created}, updated ${step.updated}, skipped ${step.skipped}, removed ${step.removed}`
          ),
          conflicts: result.conflicts,
        },
      });
    }
    console.log(JSON.stringify(result, null, 2));
    if (result.status === "conflict") process.exitCode = 2;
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
