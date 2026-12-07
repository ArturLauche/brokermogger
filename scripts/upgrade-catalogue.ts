import "dotenv/config";
import { parseArgs } from "node:util";
import { env } from "@/lib/config/env";
import { AppError } from "@/lib/core/errors";

const usage = `Preview: npm run db:upgrade-catalogue
Apply:   npm run db:upgrade-catalogue -- --apply liveramp --preview <preview>`;

async function main() {
  const { values } = parseArgs({
    options: {
      apply: { type: "string", multiple: true },
      preview: { type: "string", multiple: true },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  if (
    (values.apply !== undefined || values.preview !== undefined) &&
    !(
      values.apply?.length === 1 &&
      values.apply[0] === "liveramp" &&
      values.preview?.length === 1 &&
      /^[a-f0-9]{64}$/.test(values.preview[0] ?? "")
    )
  ) {
    console.error(usage);
    process.exitCode = 1;
    return;
  }

  const { upgradeLiveRampCatalogue } = await import("@/prisma/catalogue/upgrade");
  const { prisma } = await import("@/lib/db/client");
  try {
    const result = await upgradeLiveRampCatalogue(
      prisma,
      env.DATABASE_URL,
      values.preview?.[0] ? { preview: values.preview[0] } : undefined
    );
    console.log(JSON.stringify(result, null, 2));
    if (
      values.apply &&
      result.status !== "applied" &&
      result.status !== "already-current"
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
