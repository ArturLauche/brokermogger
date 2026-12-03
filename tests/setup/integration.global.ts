import { execSync } from "node:child_process";

import { TEST_DATABASE_URL } from "./integration-env";

/**
 * Runs once before the integration project. Applies all migrations to the
 * dedicated test database. The database itself comes from
 * `docker compose up -d postgres-test` or from the CI service container.
 */
export default function setup() {
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
}
