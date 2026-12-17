/** Dedicated Docker demo only. Never fall back to the operator's seed command. */
import { env } from "../lib/config/env";
import { createPrismaClient } from "../lib/db/createPrismaClient";
import { assertDemoTarget, installDemo } from "./seeds/demo";

async function run() {
  assertDemoTarget(env);
  const db = createPrismaClient({ connectionString: env.DATABASE_URL, log: [] });
  try {
    const status = await installDemo(db);
    console.log(
      status === "installed"
        ? "Fictional practice catalogue installed. No accounts created."
        : "Demo already installed. No records changed."
    );
  } finally {
    await db.$disconnect();
  }
}

run().catch(() => {
  console.error(
    "Demo setup refused or incomplete. Check the isolated demo target, migrations and catalogue. Existing data will not be reset."
  );
  process.exitCode = 1;
});
