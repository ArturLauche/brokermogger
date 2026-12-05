#!/usr/bin/env tsx
/**
 * Fails when the always-loaded agent documents drift from the repository:
 * dead scripts, dead links, dead paths, duplicated rules, enforced rules
 * copied back into prose, or an oversized context budget.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { checkAgentDocs } from "./agent-docs/check";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const packageJson = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
  scripts?: Record<string, string>;
};

/** Documents that every agent session pays for. */
const documents = {
  "AGENTS.md": readFileSync(resolve(root, "AGENTS.md"), "utf8"),
  "CONTRIBUTING.md": readFileSync(resolve(root, "CONTRIBUTING.md"), "utf8"),
  "README.md": readFileSync(resolve(root, "README.md"), "utf8"),
};

const report = checkAgentDocs({
  documents,
  scripts: Object.keys(packageJson.scripts ?? {}),
  fileExists: (path) => existsSync(resolve(root, path)),
  budgets: {
    "AGENTS.md": 2600,
    "CONTRIBUTING.md": 4200,
  },
});

if (report.issues.length > 0) {
  console.error("Agent documentation is out of sync.");
  for (const issue of report.issues) {
    console.error(`  - ${issue.document}: [${issue.rule}] ${issue.detail}`);
  }
  process.exitCode = 1;
} else {
  console.log(
    `Checked ${report.stats.documents} agent documents (${report.stats.bytes} bytes, ` +
      `${report.stats.links} links, ${report.stats.paths} inline paths).`
  );
}
