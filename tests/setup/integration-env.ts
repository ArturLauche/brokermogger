import "./test-env";
import { config as loadDotenv } from "dotenv";
import { requireTestDatabaseUrl } from "./test-database";

// Only the test target may come from the operator's .env. Keep its credentials
// out of diagnostics and never use the application's DATABASE_URL as a fallback.
const configured =
  process.env.TEST_DATABASE_URL ??
  loadDotenv({ path: ".env", quiet: true, processEnv: {} }).parsed?.TEST_DATABASE_URL;
export const TEST_DATABASE_URL = requireTestDatabaseUrl(configured);
process.env.TEST_DATABASE_URL = TEST_DATABASE_URL;
process.env.DATABASE_URL = TEST_DATABASE_URL;
