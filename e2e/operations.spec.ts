import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { PrismaClient } from "./db";
import { accountEmailIndex } from "../lib/security/accountEmail";
import { expect, test } from "./fixtures";
import { resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

test("queues an audit check and shows actual worker health and the complete result", async ({
  page,
}) => {
  const email = `operations-${randomUUID()}@example.org`;
  await signIn(page, email);
  const db = new PrismaClient();
  let worker: ReturnType<typeof spawn> | undefined;
  try {
    await db.user.update({
      where: { emailBi: accountEmailIndex(email) },
      data: { role: "INSTANCE_ADMIN" },
    });
    await page.goto("/admin/audit");
    await page.getByRole("button", { name: "Check now", exact: true }).click();
    await expect(page).toHaveURL(/check=requested/);
    await expect(
      page.getByRole("status").filter({ hasText: "Verification requested" })
    ).toBeVisible();
    const startedAt = new Date();
    worker = spawn(process.execPath, ["--import", "tsx", "workers/worker.ts"], {
      env: process.env,
      stdio: "ignore",
    });
    await expect
      .poll(
        async () =>
          db.auditChainVerification.count({ where: { completedAt: { gte: startedAt } } }),
        { timeout: 30_000 }
      )
      .toBeGreaterThan(0);
    await page.getByRole("link", { name: "Refresh status", exact: true }).click();
    await expect(
      page.getByText(/Checked \d+ retained rows\. No inconsistency found\./)
    ).toBeVisible();
    await expect(page.getByText(/Snapshot ends at sequence/)).toBeVisible();
    await page.goto("/admin/jobs");
    await expect(page.getByRole("heading", { name: "Queue health" })).toBeVisible();
    await expect(page.getByText("1 recent", { exact: true })).toBeVisible();
    await expect(page.getByText("Uncertain delivery", { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 320, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    ).toBe(true);
  } finally {
    if (worker && worker.exitCode === null) {
      const stopped = new Promise<void>((resolve) =>
        worker!.once("exit", () => resolve())
      );
      worker.kill("SIGTERM");
      const killTimer = setTimeout(() => worker!.kill("SIGKILL"), 10_000);
      await stopped;
      clearTimeout(killTimer);
    }
    await db.$disconnect();
  }
});

test("reviews the exact job attempt and rejects a stale queue action on a narrow screen", async ({
  page,
}) => {
  const email = "queue-" + randomUUID() + "@example.org";
  await signIn(page, email);
  const db = new PrismaClient();
  try {
    await db.user.update({
      where: { emailBi: accountEmailIndex(email) },
      data: { role: "INSTANCE_ADMIN" },
    });
    const job = await db.backgroundJob.create({
      data: {
        idempotencyKey: "ops-browser-" + randomUUID(),
        type: "RETENTION_SWEEP",
        status: "FAILED",
        attemptCount: 2,
        payloadJson: { dryRun: true },
        lastError: "The previous review could not complete.",
      },
    });
    const path = "/admin/jobs?search=" + job.id;
    await page.setViewportSize({ width: 320, height: 600 });
    await page.goto(path);
    const retry = page.getByRole("button", { name: "Retry Retention sweep " + job.id });
    await retry.press("Enter");
    const dialog = page.getByRole("alertdialog", { name: "Retry this job?" });
    await expect(dialog).toContainText(job.id);
    await expect(
      dialog.getByRole("button", { name: "Cancel", exact: true })
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(retry).toBeFocused();
    await retry.press("Enter");
    await dialog.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Retry requested" })
    ).toBeVisible();
    await page.goto(path);
    const cancel = page.getByRole("button", {
      name: "Cancel job Retention sweep " + job.id,
    });
    await cancel.click();
    const confirmation = page.getByRole("alertdialog", { name: "Cancel this job?" });
    await expect(confirmation).toContainText("cannot be recalled");
    const replacement = await db.backgroundJob.update({
      where: { id: job.id },
      data: { runAt: new Date(Date.now() + 3600000) },
    });
    await confirmation.getByRole("button", { name: "Cancel job", exact: true }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "The job could not be changed" })
    ).toBeVisible();
    await expect(
      db.backgroundJob.findUniqueOrThrow({ where: { id: job.id } })
    ).resolves.toMatchObject({
      runAt: replacement.runAt,
      status: "RETRYABLE",
      attemptCount: 0,
    });
    await page.goto(path);
    await cancel.click();
    await confirmation.getByRole("button", { name: "Cancel job", exact: true }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Job cancelled." })
    ).toBeVisible();
    await page.goto(path);
    await expect(
      page.locator("tbody").getByText("cancelled", { exact: true })
    ).toBeVisible();
    await expect(cancel).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    expect(
      await db.auditLog.count({
        where: { resourceType: "background_job", resourceId: job.id },
      })
    ).toBe(2);
  } finally {
    await db.$disconnect();
  }
});

test("reviews temporary access and revokes it without echoing the justification", async ({
  page,
}) => {
  const email = "event-" + randomUUID() + "@example.org";
  await signIn(page, email);
  const db = new PrismaClient();
  try {
    await db.user.update({
      where: { emailBi: accountEmailIndex(email) },
      data: { role: "INSTANCE_ADMIN" },
    });
    const target = await db.user.create({
      data: { email: "reference-" + randomUUID() + "@example.org" },
    });
    await page.goto("/admin/audit");
    await page.getByRole("link", { name: /Emergency access ·/ }).press("Enter");
    const section = page.getByRole("region", { name: "Emergency access", exact: true });
    await expect(section).toBeFocused();
    const editor = section.getByRole("region", {
      name: "Grant temporary access",
      exact: true,
    });
    const reason = editor.getByLabel("Justification", { exact: true });
    await editor.getByLabel("Target user ID", { exact: true }).fill(target.id);
    await reason.fill("Too short");
    const dialog = page.getByRole("alertdialog", { name: "Grant temporary access?" });
    const open = editor.getByRole("button", { name: "Grant access", exact: true });
    await open.click();
    await expect(dialog).toContainText(target.id);
    await expect(dialog).not.toContainText("Too short");
    await dialog.getByRole("button", { name: "Grant access", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(reason).toHaveAccessibleDescription(/at least 20 characters/);
    await expect(reason).toBeFocused();
    const justification = "Review a synthetic account activity report for the fixture.";
    await reason.fill(justification);
    await open.click();
    await page.keyboard.press("Escape");
    await expect(open).toBeFocused();
    await expect(reason).toHaveValue(justification);
    await open.click();
    await dialog.getByRole("button", { name: "Grant access", exact: true }).click();
    await expect(
      section.getByRole("status").filter({ hasText: "Temporary access granted." })
    ).toBeVisible();
    const revoke = section.getByRole("button", {
      name: "Revoke grant for account " + target.id,
    });
    await expect(revoke).toBeVisible();
    expect(await (await page.request.get("/admin/audit")).text()).not.toContain(
      justification
    );
    await revoke.press("Enter");
    const end = page.getByRole("alertdialog", { name: "Revoke this grant?" });
    await expect(end.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await end.getByRole("button", { name: "Revoke", exact: true }).click();
    await expect(
      section.getByRole("status").filter({ hasText: "Grant revoked." })
    ).toBeVisible();
    await expect(revoke).toHaveCount(0);
    await page.goto("/admin/audit?search=admin.break_glass");
    const entries = page.getByRole("row").filter({ hasText: target.id.slice(0, 8) });
    for (const name of ["admin.break_glass_granted", "admin.break_glass_revoked"]) {
      await expect(
        entries.getByRole("cell", { name, exact: true }).first()
      ).toBeVisible();
    }
  } finally {
    await db.$disconnect();
  }
});
