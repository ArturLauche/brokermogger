import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { checkAgentDocs, normalizeRuleLine } from "../../../scripts/agent-docs/check";

const root = resolve(import.meta.dirname, "../../..");

function read(path: string): string {
  return readFileSync(resolve(root, path), "utf8");
}

function exists(path: string): boolean {
  try {
    read(path);
    return true;
  } catch {
    return false;
  }
}

describe("agent document checks", () => {
  const documents = {
    "AGENTS.md": read("AGENTS.md"),
    "CONTRIBUTING.md": read("CONTRIBUTING.md"),
    "README.md": read("README.md"),
  };
  const scripts = Object.keys(
    (JSON.parse(read("package.json")) as { scripts?: Record<string, string> }).scripts ??
      {}
  );

  it("keeps the real documents free of dead scripts, links, paths and duplicates", () => {
    const report = checkAgentDocs({
      documents,
      scripts,
      fileExists: exists,
      budgets: { "AGENTS.md": 2600, "CONTRIBUTING.md": 4200 },
    });
    expect(report.issues).toEqual([]);
  });

  it("reports a script that package.json does not define", () => {
    const report = checkAgentDocs({
      documents: { "AGENTS.md": "Run `npm run does-not-exist` before finishing.\n" },
      scripts: ["test"],
      fileExists: () => true,
    });
    expect(report.issues).toEqual([
      {
        document: "AGENTS.md",
        rule: "script",
        detail: "npm run does-not-exist is not in package.json",
      },
    ]);
  });

  it("reports a local link and an inline path that do not resolve", () => {
    const report = checkAgentDocs({
      documents: {
        "AGENTS.md": "See [rules](docs/missing.md) and `lib/missing/file.ts`.\n",
      },
      scripts: [],
      fileExists: () => false,
    });
    expect(report.issues.map((issue) => issue.rule)).toEqual(["link", "path"]);
  });

  it("ignores external links, anchors and glob paths", () => {
    const report = checkAgentDocs({
      documents: {
        "AGENTS.md":
          "See [web](https://example.org/x) and [anchor](#rules) and `lib/**/*.ts`.\n",
      },
      scripts: [],
      fileExists: () => false,
    });
    expect(report.issues).toEqual([]);
  });

  it("reports the same rule stated in two documents", () => {
    const rule =
      "Never write a request status without going through the state machine helper.";
    const report = checkAgentDocs({
      documents: { "AGENTS.md": rule, "CONTRIBUTING.md": `${rule}\n` },
      scripts: [],
      fileExists: () => true,
    });
    expect(report.issues.map((issue) => issue.rule)).toEqual(["duplicate"]);
  });

  it("reports prose that restates a rule the linter already enforces", () => {
    const report = checkAgentDocs({
      documents: {
        "AGENTS.md": "Only lib/config/env.ts may read process.env in application code.",
      },
      scripts: [],
      fileExists: () => true,
    });
    expect(report.issues.map((issue) => issue.rule)).toEqual(["restatement"]);
  });

  it("reports an oversized document", () => {
    const report = checkAgentDocs({
      documents: { "AGENTS.md": "x".repeat(100) },
      scripts: [],
      fileExists: () => true,
      budgets: { "AGENTS.md": 50 },
    });
    expect(report.issues).toEqual([
      {
        document: "AGENTS.md",
        rule: "budget",
        detail: "100 bytes exceeds the 50 byte budget",
      },
    ]);
  });

  it("normalizes markdown emphasis before comparing rules", () => {
    expect(normalizeRuleLine("- **Never**  write `status` directly.")).toBe(
      "never write status directly."
    );
  });
});
