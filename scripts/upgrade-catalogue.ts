import "dotenv/config";
import { parseArgs } from "node:util";
import { env } from "@/lib/config/env";
import { AppError } from "@/lib/core/errors";

const packs = ["liveramp", "germany", "germany-postal-rights"];
const usage = `Preview LiveRamp: npm run db:upgrade-catalogue
Preview a pack:   npm run db:upgrade-catalogue -- --pack <${packs.join("|")}>
Apply a pack:     npm run db:upgrade-catalogue -- --apply <${packs.join("|")}> --preview <preview>`;

async function main() {
  const { values } = parseArgs({
    options: {
      pack: { type: "string", multiple: true },
      apply: { type: "string", multiple: true },
      preview: { type: "string", multiple: true },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const apply = values.apply !== undefined || values.preview !== undefined;
  const pack = (apply ? values.apply?.[0] : values.pack?.[0]) ?? "liveramp";
  if (
    !packs.includes(pack) ||
    (apply
      ? values.pack !== undefined ||
        values.apply?.length !== 1 ||
        values.preview?.length !== 1 ||
        !/^[a-f0-9]{64}$/.test(values.preview[0] ?? "")
      : values.pack !== undefined && values.pack.length !== 1)
  ) {
    console.error(usage);
    process.exitCode = 1;
    return;
  }

  const upgrade =
    pack === "liveramp"
      ? (await import("@/prisma/catalogue/upgrade")).upgradeLiveRampCatalogue
      : pack === "germany"
        ? (await import("@/prisma/catalogue/germany")).importGermanyCatalogue
        : (await import("@/prisma/catalogue/germany")).importGermanyPostalRightsCatalogue;
  const { prisma } = await import("@/lib/db/client");
  try {
    const result = await upgrade(
      prisma,
      env.DATABASE_URL,
      values.preview?.[0] ? { preview: values.preview[0] } : undefined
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
