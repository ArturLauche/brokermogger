import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const libRoot = join(import.meta.dirname, "../../../lib");

function walkTsFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...walkTsFiles(full));
      continue;
    }
    if (full.endsWith(".ts") || full.endsWith(".tsx")) files.push(full);
  }
  return files;
}

function posixRelative(file: string): string {
  return relative(join(libRoot, ".."), file).replaceAll("\\", "/");
}

describe("lib architecture boundaries", () => {
  const files = walkTsFiles(libRoot).map((file) => ({
    path: posixRelative(file),
    source: readFileSync(file, "utf8"),
  }));

  it("keeps Prisma client imports inside lib/db", () => {
    const offenders = files
      .filter((file) => !file.path.startsWith("lib/db/"))
      .filter((file) =>
        /(?:from\s+|import\s*\()\s*["']@\/lib\/db\/client["']/.test(file.source)
      );
    expect(offenders.map((file) => file.path)).toEqual([]);
  });

  it("keeps process.env reads inside lib/config/env.ts", () => {
    const offenders = files
      .filter((file) => file.path !== "lib/config/env.ts")
      .filter((file) => /\bprocess\.env\b/.test(file.source));
    expect(offenders.map((file) => file.path)).toEqual([]);
  });

  it("keeps Next.js and app imports out of domain lib except the NextAuth adapters", () => {
    const nextImporters = files.filter((file) =>
      /(?:from\s+|import\s*\()\s*["']next(?:\/[^"']*)?["']/.test(file.source)
    );
    // NextAuth v5 `auth()`, `headers()`, `cookies()` and `redirect()` are
    // request-scoped. Fake-moving these modules out of lib/auth would break
    // every server action and layout that calls requireActor().
    expect(nextImporters.map((file) => file.path).sort()).toEqual([
      "lib/auth/guards.ts",
      "lib/auth/requestContext.ts",
    ]);

    const appImporters = files.filter(
      (file) =>
        /(?:from\s+|import\s*\()\s*["']@\/app(?:\/[^"']*)?["']/.test(file.source) ||
        /(?:from\s+|import\s*\()\s*["'](?:\.\.\/)+app\//.test(file.source)
    );
    expect(appImporters.map((file) => file.path)).toEqual([]);
  });
});

describe("request status writes", () => {
  const sourceFiles = [
    ...walkTsFiles(libRoot),
    ...walkTsFiles(join(libRoot, "../app")),
    ...walkTsFiles(join(libRoot, "../workers")),
  ].map((file) => ({ path: posixRelative(file), source: readFileSync(file, "utf8") }));

  /** Files allowed to write RemovalRequest.status, with the reason. */
  const ALLOWED = new Map([
    ["lib/db/repositories/requests.ts", "applyRequestStatusInTx is the canonical writer"],
    [
      "lib/db/repositories/requestGeneration.ts",
      "calls assertTransition for each draft step",
    ],
  ]);

  it("writes RemovalRequest.status only through the state machine", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles) {
      const source = file.source;
      for (const match of source.matchAll(
        /(?:tx|prisma)\.removalRequest\.(?:update|updateMany|create)\s*\(/g
      )) {
        let index = match.index + match[0].length;
        let depth = 1;
        while (index < source.length && depth > 0) {
          if (source[index] === "(") depth += 1;
          else if (source[index] === ")") depth -= 1;
          index += 1;
        }
        const call = source.slice(match.index, index);
        if (!/\bstatus\s*:/.test(call)) continue;
        if (!ALLOWED.has(file.path)) offenders.push(file.path);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps assertTransition in every non-canonical status writer", () => {
    for (const [path] of ALLOWED) {
      if (path === "lib/db/repositories/requests.ts") continue;
      const file = sourceFiles.find((candidate) => candidate.path === path);
      expect(file?.source).toContain("assertTransition");
    }
  });
});

describe("database invariants", () => {
  const root = join(libRoot, "..");
  const schema = readFileSync(join(root, "prisma/schema.prisma"), "utf8");
  const migrationSql = readdirSync(join(root, "prisma/migrations"), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(root, "prisma/migrations", entry.name, "migration.sql"))
    .filter((file) => {
      try {
        return statSync(file).isFile();
      } catch {
        return false;
      }
    })
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");

  it("keeps append-only tables protected against UPDATE, DELETE and TRUNCATE", () => {
    for (const table of [
      "AuditLog",
      "RemovalRequestEvent",
      "RequestSnapshot",
      "ConsentRecord",
    ]) {
      const triggers = [
        ...migrationSql.matchAll(/CREATE TRIGGER[\s\S]{0,240}?ON "(\w+)"/g),
      ]
        .map((match) => match[1])
        .filter((name) => name === table);
      expect(triggers.length, `${table} triggers`).toBeGreaterThanOrEqual(2);
      expect(migrationSql).toMatch(
        new RegExp(`BEFORE (?:UPDATE OR DELETE|TRUNCATE) ON "${table}"`)
      );
      expect(migrationSql).toMatch(new RegExp(`BEFORE TRUNCATE ON "${table}"`));
    }
  });

  it("keeps the database guard against minor profiles", () => {
    expect(migrationSql).toContain("user_profile_no_minor_profiles");
  });

  it("has no billing models, fields or environment variables", () => {
    const modelNames = [...schema.matchAll(/^(?:model|enum)\s+(\w+)/gm)].map(
      (match) => match[1] ?? ""
    );
    expect(
      modelNames.filter((name) =>
        /(?:subscription|payment|invoice|billing|pricing|paywall|checkout|^plan$)/i.test(
          name
        )
      )
    ).toEqual([]);

    const envExample = readFileSync(join(root, ".env.example"), "utf8");
    const envSource = readFileSync(join(root, "lib/config/env.ts"), "utf8");
    for (const source of [envExample, envSource]) {
      expect(source).not.toMatch(/\b(?:STRIPE|PAYPAL|BILLING|SUBSCRIPTION|PRICE_ID)\b/);
    }
  });

  it("has no prohibited personal data columns in the Prisma models", () => {
    const modelFields = [...schema.matchAll(/^model\s+\w+\s*\{([\s\S]*?)^\}/gm)]
      .flatMap((match) => (match[1] ?? "").split("\n"))
      .map((line) => /^\s+(\w+)\s+\S/.exec(line)?.[1] ?? "")
      .filter(Boolean);
    expect(
      modelFields.filter((field) =>
        /^(?:dateOfBirth|dob|ssn|socialSecurityNumber|passportNumber|driverLicense|biometric|genetic|bankAccount)$/i.test(
          field
        )
      )
    ).toEqual([]);
  });
});

describe("rendering safety", () => {
  const root = join(libRoot, "..");
  const renderedFiles = [
    ...walkTsFiles(join(root, "app")),
    ...walkTsFiles(join(root, "components")),
    ...walkTsFiles(join(root, "lib")),
  ].map((file) => ({ path: posixRelative(file), source: readFileSync(file, "utf8") }));

  it("keeps raw HTML injection to the reviewed, sanitized call sites", () => {
    const users = renderedFiles
      .filter((file) => file.source.includes("dangerouslySetInnerHTML"))
      .map((file) => file.path)
      .sort();
    // app/layout.tsx injects a constant theme bootstrap script with a CSP nonce.
    // components/seo/json-ld.tsx serializes JSON-LD with `<` escaped.
    expect(users).toEqual(["app/layout.tsx", "components/seo/json-ld.tsx"]);
  });
});
