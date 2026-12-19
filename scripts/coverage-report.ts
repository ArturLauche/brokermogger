#!/usr/bin/env tsx
/**
 * Generate machine-readable (JSON) and human-readable (Markdown) catalogue
 * coverage reports from the shipped jurisdiction, legal rule, template, and
 * real-broker catalogues.
 *
 *   npx tsx scripts/coverage-report.ts              # prints summary Markdown
 *   npx tsx scripts/coverage-report.ts --json       # prints JSON matrix
 *   npx tsx scripts/coverage-report.ts --write      # writes docs/coverage-report.md and docs/coverage-matrix.json
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import {
  buildCoverageReport,
  renderCoverageMarkdown,
} from "@/lib/catalogue/coverageReport";

const { values } = parseArgs({
  options: {
    json: { type: "boolean" },
    write: { type: "boolean" },
  },
});

const report = buildCoverageReport();

if (values.write) {
  const root = process.cwd();
  writeFileSync(
    resolve(root, "docs/coverage-matrix.json"),
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8"
  );
  writeFileSync(
    resolve(root, "docs/coverage-report.md"),
    `${renderCoverageMarkdown(report)}\n`,
    "utf8"
  );
  console.log(
    `Wrote docs/coverage-matrix.json and docs/coverage-report.md (${report.summary.actionableInitialPairsWithoutSmtp}/${report.summary.supportedInitialPairs} actionable pairs, ${report.summary.activeReviewedRealBrokers} active real brokers).`
  );
} else if (values.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(renderCoverageMarkdown(report));
}
