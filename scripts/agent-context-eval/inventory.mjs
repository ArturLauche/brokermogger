#!/usr/bin/env node
/**
 * Agent-context inventory.
 *
 * Every markdown file in the repository is classified by how it can reach an
 * agent's context. The script fails when a new markdown file appears without a
 * classification, so the inventory cannot silently go stale.
 *
 * Usage: node scripts/agent-context-eval/inventory.mjs [--json]
 */
import { readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");

/** role: how the file reaches an agent; decision: keep or archive. */
const CLASSIFICATION = {
  "AGENTS.md": { role: "always-loaded", decision: "keep, pruned to 1.7 KB" },
  "CONTRIBUTING.md": { role: "referenced-process", decision: "keep, pruned to 2.0 KB" },
  "README.md": { role: "entry-point", decision: "keep" },
  "SECURITY.md": { role: "process", decision: "keep" },
  ".github/pull_request_template.md": {
    role: "process",
    decision: "keep, CI-checked disclosure",
  },
  "docs/account-exports.md": { role: "reference", decision: "keep on demand" },
  "docs/asvs.md": { role: "product-spec", decision: "keep on demand" },
  "docs/authentication-abuse-controls.md": {
    role: "reference",
    decision: "keep on demand",
  },
  "docs/backup-and-recovery.md": { role: "operator-guide", decision: "keep on demand" },
  "docs/broker-seed-data.md": { role: "reference", decision: "keep on demand" },
  "docs/catalogue-versions.md": { role: "reference", decision: "keep on demand" },
  "docs/correspondence.md": { role: "reference", decision: "keep on demand" },
  "docs/delivery-review.md": {
    role: "verification-record",
    decision: "archive candidate, never context",
  },
  "docs/dependency-security.md": { role: "reference", decision: "keep on demand" },
  "docs/dependency-update-review.md": {
    role: "verification-record",
    decision: "archive candidate, never context",
  },
  "docs/email-deliverability.md": { role: "operator-guide", decision: "keep on demand" },
  "docs/fair-use.md": { role: "reference", decision: "keep on demand" },
  "docs/follow-up-recovery.md": { role: "reference", decision: "keep on demand" },
  "docs/implementation-progress.md": {
    role: "verification-record",
    decision: "archive candidate, never context",
  },
  "docs/interface-verification.md": {
    role: "verification-record",
    decision: "keep on demand",
  },
  "docs/legal-sources.md": {
    role: "legal-reference",
    decision: "keep on demand, counsel review",
  },
  "docs/manual-submission.md": { role: "reference", decision: "keep on demand" },
  "docs/notifications.md": { role: "reference", decision: "keep on demand" },
  "docs/observability.md": { role: "reference", decision: "keep on demand" },
  "docs/operator-catalogue.md": { role: "operator-guide", decision: "keep on demand" },
  "docs/performance.md": { role: "verification-record", decision: "keep on demand" },
  "docs/privacy-retention.md": { role: "reference", decision: "keep on demand" },
  "docs/production-deployment.md": { role: "operator-guide", decision: "keep on demand" },
  "docs/quality-improvements.md": {
    role: "verification-record",
    decision: "archive candidate, never context",
  },
  "docs/reports.md": { role: "reference", decision: "keep on demand" },
  "docs/response-targets.md": { role: "reference", decision: "keep on demand" },
  "docs/roadmap.md": { role: "product-context", decision: "keep on demand" },
  "docs/scale-path.md": { role: "product-context", decision: "keep on demand" },
  "docs/ui-spec.md": { role: "product-spec", decision: "keep on demand" },
  "docs/upgrade-private-storage.md": {
    role: "operator-guide",
    decision: "keep on demand",
  },
  "docs/verification/quality/validation.md": {
    role: "verification-record",
    decision: "archive candidate, never context",
  },
};

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (
      [
        "node_modules",
        ".git",
        ".next",
        ".tmp",
        "coverage",
        "playwright-report",
        "test-results",
      ].includes(entry.name)
    ) {
      continue;
    }
    const full = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else if (/\.mdx?$/.test(entry.name)) files.push(full);
  }
  return files;
}

const rows = walk(repo)
  .filter(
    (file) =>
      !relative(repo, file)
        .replaceAll("\\", "/")
        .startsWith("scripts/agent-context-eval/fixtures/")
  )
  .map((file) => {
    const path = relative(repo, file).replaceAll("\\", "/");
    const classification = CLASSIFICATION[path];
    return {
      path,
      bytes: statSync(file).size,
      ...(classification ?? {
        role: "UNCLASSIFIED",
        decision: "decide before committing",
      }),
    };
  })
  .sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path));

const unclassified = rows.filter((row) => row.role === "UNCLASSIFIED");
const total = rows.reduce((sum, row) => sum + row.bytes, 0);
const alwaysLoaded = rows
  .filter((row) => row.role === "always-loaded" || row.role === "referenced-process")
  .reduce((sum, row) => sum + row.bytes, 0);

if (process.argv.includes("--json")) {
  process.stdout.write(
    JSON.stringify(
      { totalBytes: total, alwaysLoadedBytes: alwaysLoaded, rows },
      null,
      2
    ) + "\n"
  );
} else {
  console.log("| file | bytes | role | decision |");
  console.log("| --- | ---: | --- | --- |");
  for (const row of rows) {
    console.log(`| ${row.path} | ${row.bytes} | ${row.role} | ${row.decision} |`);
  }
  console.log(
    `\n${rows.length} markdown files, ${total} bytes total, ${alwaysLoaded} bytes always loaded.`
  );
}

if (unclassified.length > 0) {
  console.error("Unclassified markdown files:");
  for (const row of unclassified) console.error(`  - ${row.path}`);
  process.exitCode = 1;
}
