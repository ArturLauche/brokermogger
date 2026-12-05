/**
 * Mechanical checks for the text that is loaded into an agent's context.
 *
 * The prose in `AGENTS.md` and `CONTRIBUTING.md` is the most expensive text in
 * the repository: every session pays for it. This module keeps that text
 * honest instead of trusting a reviewer to notice drift:
 *
 *  - every `npm run <script>` it mentions must exist in `package.json`;
 *  - every local link and inline repository path must resolve;
 *  - the always-loaded documents stay inside a byte budget;
 *  - the same rule may not be restated in both documents;
 *  - rules that code already enforces may not be copied back into prose.
 */

export interface AgentDocsInput {
  /** Document path -> UTF-8 content. */
  documents: Readonly<Record<string, string>>;
  /** Script names from `package.json`. */
  scripts: readonly string[];
  /** Resolves a repository-relative path. */
  fileExists: (path: string) => boolean;
  /** Maximum bytes per document. */
  budgets?: Readonly<Record<string, number>>;
}

export interface AgentDocsIssue {
  document: string;
  rule: "script" | "link" | "path" | "budget" | "duplicate" | "restatement";
  detail: string;
}

export interface AgentDocsReport {
  issues: AgentDocsIssue[];
  stats: {
    documents: number;
    bytes: number;
    scripts: number;
    links: number;
    paths: number;
  };
}

/**
 * Rules that are already enforced by the linter or by an architecture test.
 * Copying them back into AGENTS.md adds context cost without adding a check.
 * The message names the enforcement point so the fix is obvious.
 */
const ENFORCED_RESTATEMENTS: readonly { pattern: RegExp; owner: string }[] = [
  {
    pattern: /\bprocess\.env\b/,
    owner: "eslint no-restricted-syntax + tests/unit/architecture",
  },
  {
    pattern: /@\/lib\/db\/client/,
    owner: "eslint no-restricted-imports + tests/unit/architecture",
  },
  {
    pattern: /\bnext\/\*|from ["'`]next["'`]/,
    owner: "eslint no-restricted-imports + tests/unit/architecture",
  },
  { pattern: /console\.log/, owner: "eslint no-console" },
  { pattern: /assertTransition/, owner: "lib/requests/stateMachine.ts types" },
];

const LINK = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const NPM_SCRIPT = /\bnpm run ([\w:-]+)/g;
const INLINE_CODE = /`([^`\n]+)`/g;
const PATH_TOKEN =
  /^(?:[\w.-]+\/)+[\w.-]+\.(?:ts|tsx|mts|mjs|js|json|md|mdx|prisma|sql)$/;

function stripAnchor(target: string): string {
  const hash = target.indexOf("#");
  return hash === -1 ? target : target.slice(0, hash);
}

function isExternal(target: string): boolean {
  return (
    /^(?:[a-z]+:)?\/\//i.test(target) ||
    target.startsWith("mailto:") ||
    target.startsWith("#")
  );
}

/** Collapses whitespace and markdown emphasis so duplicated rules compare equal. */
export function normalizeRuleLine(line: string): string {
  return line
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/, "")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function checkAgentDocs(input: AgentDocsInput): AgentDocsReport {
  const issues: AgentDocsIssue[] = [];
  const scriptSet = new Set(input.scripts);
  const seenRules = new Map<string, string>();
  let bytes = 0;
  let links = 0;
  let paths = 0;

  const documentNames = Object.keys(input.documents).sort();
  for (const document of documentNames) {
    const content = input.documents[document] ?? "";
    bytes += Buffer.byteLength(content, "utf8");

    for (const match of content.matchAll(NPM_SCRIPT)) {
      const script = match[1] ?? "";
      if (!scriptSet.has(script)) {
        issues.push({
          document,
          rule: "script",
          detail: `npm run ${script} is not in package.json`,
        });
      }
    }

    for (const match of content.matchAll(LINK)) {
      const raw = match[1] ?? "";
      if (isExternal(raw)) continue;
      links += 1;
      const target = stripAnchor(raw);
      if (!target) continue;
      if (!input.fileExists(target)) {
        issues.push({
          document,
          rule: "link",
          detail: `link target does not exist: ${target}`,
        });
      }
    }

    for (const match of content.matchAll(INLINE_CODE)) {
      const token = (match[1] ?? "").trim();
      if (!PATH_TOKEN.test(token) || token.startsWith("@/")) continue;
      paths += 1;
      if (!input.fileExists(token)) {
        issues.push({
          document,
          rule: "path",
          detail: `inline path does not exist: ${token}`,
        });
      }
    }

    for (const line of content.split("\n")) {
      const normalized = normalizeRuleLine(line);
      if (normalized.length < 50) continue;
      if (!/[.!]$/.test(normalized)) continue;
      for (const { pattern, owner } of ENFORCED_RESTATEMENTS) {
        if (pattern.test(line)) {
          issues.push({
            document,
            rule: "restatement",
            detail: `"${line.trim().slice(0, 80)}" is already enforced by ${owner}; delete the prose`,
          });
        }
      }
      const previous = seenRules.get(normalized);
      if (previous && previous !== document) {
        issues.push({
          document,
          rule: "duplicate",
          detail: `same rule already stated in ${previous}: "${line.trim().slice(0, 80)}"`,
        });
      } else {
        seenRules.set(normalized, document);
      }
    }

    const budget = input.budgets?.[document];
    if (budget !== undefined && Buffer.byteLength(content, "utf8") > budget) {
      issues.push({
        document,
        rule: "budget",
        detail: `${Buffer.byteLength(content, "utf8")} bytes exceeds the ${budget} byte budget`,
      });
    }
  }

  return {
    issues,
    stats: {
      documents: documentNames.length,
      bytes,
      scripts: scriptSet.size,
      links,
      paths,
    },
  };
}
