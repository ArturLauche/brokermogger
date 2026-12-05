#!/usr/bin/env tsx
/**
 * Fails a pull request when the agent disclosure block is missing or malformed.
 * Runs only for pull requests; `PR_BODY` is provided by the workflow.
 */
import { checkPrDisclosure } from "./pr-disclosure/check";

const body = process.env.PR_BODY ?? "";
const report = checkPrDisclosure(body);

if (report.issues.length > 0) {
  console.error("Agent disclosure is missing or malformed.");
  for (const issue of report.issues) console.error(`  - ${issue}`);
  console.error("Add the fields from .github/pull_request_template.md.");
  process.exitCode = 1;
} else {
  console.log(`Disclosure looks good: Model ${report.fields.Model}.`);
}
