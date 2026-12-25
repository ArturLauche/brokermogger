import "dotenv/config";

import { loadCataloguePackUpgrade } from "@/lib/catalogue/packs/registry";
import { env } from "@/lib/config/env";
import { AppError } from "@/lib/core/errors";
import {
  parseUpgradeCatalogueArgs,
  UPGRADE_CATALOGUE_USAGE,
} from "@/scripts/upgrade-catalogue-args";

const usage = UPGRADE_CATALOGUE_USAGE;

async function main() {
  const parsed = parseUpgradeCatalogueArgs(process.argv.slice(2));
  if (parsed.kind === "help") {
    console.log(usage);
    return;
  }
  if (parsed.kind === "invalid") {
    console.error(usage);
    process.exitCode = 1;
    return;
  }

  const { apply, pack } = parsed;
  const preview = parsed.apply ? parsed.preview : undefined;
  const { upgrade } = await loadCataloguePackUpgrade(pack);
  const { prisma } = await import("@/lib/db/client");
  try {
    const result = await upgrade(
      prisma,
      env.DATABASE_URL,
      preview ? { preview } : undefined
    );
    console.log(JSON.stringify(result, null, 2));
    if (
      apply &&
      result.status !== "applied" &&
      result.status !== "already-current" &&
      result.status !== "no-changes"
    )
      process.exitCode = 2;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof AppError
      ? error.message
      : "Catalogue command failed. Check the arguments and database configuration, then run a new dry run to verify the current state."
  );
  console.error(usage);
  process.exitCode = 1;
});
