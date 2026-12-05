/**
 * Verifies that ESLint architectural guardrails from `AGENTS.md` actively
 * reject forbidden imports, raw `process.env` reads, and `console.log`.
 * Protects against silent rule regressions across ESLint major upgrades.
 */
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint();

async function ruleIdsFor(code: string, filePath: string): Promise<string[]> {
  const results = await eslint.lintText(code, { filePath });
  return results.flatMap((result) =>
    result.messages
      .filter((message) => message.severity === 2 && message.ruleId)
      .map((message) => message.ruleId!)
  );
}

describe("ESLint architectural guardrails", () => {
  it("blocks direct Prisma client imports outside lib/db, workers, prisma, and tests", async () => {
    const rules = await ruleIdsFor(
      `import { prisma } from "@/lib/db/client";\nexport const x = prisma;\n`,
      "lib/requests/forbiddenPrisma.ts"
    );
    expect(rules).toContain("no-restricted-imports");
  }, 30_000);

  it("blocks raw process.env reads outside lib/config/env.ts and scripts", async () => {
    const rules = await ruleIdsFor(
      `export const url = process.env.DATABASE_URL;\n`,
      "lib/requests/forbiddenEnv.ts"
    );
    expect(rules).toContain("no-restricted-syntax");
  });

  it("blocks Next.js imports inside domain lib/** modules", async () => {
    const rules = await ruleIdsFor(
      `import { redirect } from "next/navigation";\nexport const go = redirect;\n`,
      "lib/requests/forbiddenNext.ts"
    );
    expect(rules).toContain("no-restricted-imports");
  });

  it("blocks console.log in application code", async () => {
    const rules = await ruleIdsFor(
      `export function logIt() { console.log("hi"); }\n`,
      "app/(app)/forbiddenConsole.ts"
    );
    expect(rules).toContain("no-console");
  });
});
