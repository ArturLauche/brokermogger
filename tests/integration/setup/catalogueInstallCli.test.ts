import { spawnSync } from "node:child_process";
import { devNull } from "node:os";
import { describe, expect, it } from "vitest";

import { verifyAuditChain } from "@/lib/audit/service";
import { testPrisma } from "../../helpers/db";
import { TEST_DATABASE_URL } from "../../setup/integration-env";

// Deliberately do not inherit Vitest's app secrets or load a developer's .env.
// This is the same argv and environment boundary as the one-shot worker image.
const databaseEnv = {
  PATH: process.env.PATH,
  DATABASE_URL: TEST_DATABASE_URL,
  DOTENV_CONFIG_PATH: devNull,
  NODE_ENV: "production",
} satisfies NodeJS.ProcessEnv;
const cli = ["--import", "tsx", "scripts/install-catalogue.ts"];

function runInstall(...args: string[]) {
  const child = spawnSync(process.execPath, [...cli, ...args], {
    env: databaseEnv,
    encoding: "utf8",
    timeout: 20_000,
  });
  expect(child.error).toBeUndefined();
  expect(child.status, child.stderr).toBe(0);
  return JSON.parse(child.stdout) as Record<string, unknown>;
}

describe("database-only catalogue init process", () => {
  it("plans without writes, installs and audits once, and restarts on existing data", async () => {
    expect(runInstall()).toMatchObject({ state: "empty", wouldChange: true });
    expect(await testPrisma.jurisdiction.count()).toBe(0);
    expect(await testPrisma.auditLog.count()).toBe(0);

    // An operator may have configured this setting before the first install.
    const setting = await testPrisma.systemSetting.create({
      data: {
        key: "retention.evidence_months",
        valueJson: 4,
        category: "retention",
        description: "Operator choice",
      },
    });

    const first = runInstall("--apply");
    expect(first).toMatchObject({ status: "applied", changed: true });
    expect(runInstall("--apply")).toMatchObject({
      status: "already-current",
      changed: false,
      fingerprint: first.fingerprint,
    });
    expect(
      await testPrisma.systemSetting.findUnique({ where: { id: setting.id } })
    ).toMatchObject({ valueJson: 4 });
    expect(await testPrisma.jurisdiction.count()).toBeGreaterThan(0);
    expect(
      await testPrisma.auditLog.findMany({
        select: { action: true, actorType: true, metadata: true },
      })
    ).toEqual([
      {
        action: "admin.catalogue_installed",
        actorType: "SYSTEM",
        metadata: expect.objectContaining({ via: "cli" }),
      },
    ]);
    expect(await verifyAuditChain()).toMatchObject({ valid: true, checked: 1 });
  });

  it("fails closed on an audit write failure, then recovers exactly once on restart", async () => {
    // Fault injection is confined to this suite's guarded, disposable database.
    await testPrisma.$executeRaw`
      CREATE FUNCTION reject_test_catalogue_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'synthetic catalogue audit failure'; END; $$
    `;
    try {
      await testPrisma.$executeRaw`
        CREATE TRIGGER reject_test_catalogue_audit BEFORE INSERT ON "AuditLog"
        FOR EACH ROW EXECUTE FUNCTION reject_test_catalogue_audit()
      `;
      const failed = spawnSync(process.execPath, [...cli, "--apply"], {
        env: databaseEnv,
        encoding: "utf8",
        timeout: 20_000,
      });
      expect(failed.status).toBe(1);
      expect(await testPrisma.jurisdiction.count()).toBeGreaterThan(0);
      expect(await testPrisma.auditLog.count()).toBe(0);
    } finally {
      await testPrisma.$executeRaw`DROP TRIGGER IF EXISTS reject_test_catalogue_audit ON "AuditLog"`;
      await testPrisma.$executeRaw`DROP FUNCTION reject_test_catalogue_audit()`;
    }
    expect(runInstall("--apply")).toMatchObject({ status: "already-current" });
    expect(runInstall("--apply")).toMatchObject({ status: "already-current" });
    const rows = await testPrisma.auditLog.findMany({ select: { metadata: true } });
    expect(rows).toEqual([
      { metadata: expect.objectContaining({ via: "cli", recovered: true }) },
    ]);
    expect(await verifyAuditChain()).toMatchObject({ valid: true, checked: 1 });
  });

  it("still rejects a remote production connection without an explicit TLS mode", () => {
    const child = spawnSync(process.execPath, [...cli, "--apply"], {
      env: {
        ...databaseEnv,
        DATABASE_URL: "postgresql://test@db.invalid/catalogue_test",
      },
      encoding: "utf8",
      timeout: 15_000,
    });
    expect(child.status).toBe(1);
    expect(child.stderr).toContain("must set an explicit sslmode");
  });

  it("does not bypass full environment validation for the application client", () => {
    const child = spawnSync(
      process.execPath,
      ["--import", "tsx", "-e", 'require("./lib/db/client")'],
      {
        env: databaseEnv,
        encoding: "utf8",
        timeout: 15_000,
      }
    );
    expect(child.status).toBe(1);
    expect(child.stderr).toContain("Invalid environment configuration");
    expect(child.stderr).toContain("AUTH_SECRET");
  });
});
