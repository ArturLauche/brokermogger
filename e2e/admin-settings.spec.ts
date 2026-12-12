import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { accountEmailIndex } from "../lib/security/accountEmail";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import { resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

async function setRole(email: string, role: "INSTANCE_ADMIN" | "MAINTAINER") {
  const db = new PrismaClient();
  try {
    await db.user.update({
      where: { emailBi: accountEmailIndex(email) },
      data: { role },
    });
  } finally {
    await db.$disconnect();
  }
}

async function openSettings(page: Page) {
  await page.goto("/admin");
  await page
    .locator("main")
    .getByRole("link", { name: /Instance settings/ })
    .click();
  await expect(
    page.getByRole("heading", { name: "Instance settings", exact: true })
  ).toBeVisible();
}

test("restricts settings to instance admins and distinguishes a saved switch from live delivery", async ({
  page,
}) => {
  const email = `settings-access-${randomUUID()}@example.invalid`;
  await signIn(page, email);

  for (const role of ["USER", "MAINTAINER"] as const) {
    if (role === "MAINTAINER") await setRole(email, role);
    const denied = await page.request.get("/admin/settings");
    expect(denied.ok()).toBe(false);
    expect(denied.status()).toBe(404);
    expect(await denied.text()).not.toContain("Admin sending switch");
  }

  await setRole(email, "INSTANCE_ADMIN");
  await openSettings(page);
  const sending = page.getByRole("region", { name: "Broker sending" });
  const deployment = sending.getByRole("region", { name: "Deployment configuration" });
  await expect(deployment).toContainText("Read-only here");
  await expect(deployment).toContainText("ALLOW_EXTERNAL_SENDING");
  await expect(deployment).toContainText("Disabled");
  await expect(deployment).toContainText("EMAIL_PROVIDER");
  await expect(deployment).toContainText("mock");
  await expect(deployment.locator("input, select, textarea, button")).toHaveCount(0);

  const adminSwitch = sending.locator('[id="sending.enabled_by_admin"]');
  await adminSwitch.getByLabel("Admin sending switch").selectOption("true");
  await adminSwitch.getByRole("button", { name: "Save changes" }).click();
  await expect(adminSwitch.getByRole("status")).toContainText(
    "Setting saved. Broker email is off."
  );
  await expect(adminSwitch.getByLabel("Admin sending switch")).toHaveValue("true");
  await expect(sending.getByText("Broker email is off", { exact: true })).toBeVisible();

  await page.reload();
  await expect(adminSwitch.getByLabel("Admin sending switch")).toHaveValue("true");
  await expect(deployment).toContainText("Disabled");
  await expect(deployment).toContainText("mock");

  await setRole(email, "MAINTAINER");
  await adminSwitch.getByRole("button", { name: "Use default" }).click();
  await expect(adminSwitch.getByRole("alert")).toBeVisible();
  await expect(adminSwitch.getByLabel("Admin sending switch")).toHaveValue("true");
  await setRole(email, "INSTANCE_ADMIN");
  await adminSwitch.getByRole("button", { name: "Use default" }).click();
  await expect(adminSwitch.getByRole("status")).toContainText("Default restored.");
  await expect(adminSwitch.getByLabel("Admin sending switch")).toHaveValue("false");
});

test("keeps keyboard focus and drafts through rejection, retry and a stale edit on mobile", async ({
  page,
  context,
}) => {
  const email = `settings-edits-${randomUUID()}@example.invalid`;
  await signIn(page, email);
  await setRole(email, "INSTANCE_ADMIN");
  await page.setViewportSize({ width: 390, height: 844 });
  await openSettings(page);
  await page
    .getByRole("navigation", { name: "Setting groups" })
    .getByRole("link", { name: "Request limits" })
    .click();

  const note = page.getByLabel("Operator note", { exact: true });
  await note.fill("Unsaved operator note");
  const dailyLimit = page.locator('[id="fair_use.requests_per_day"]');
  const value = dailyLimit.getByLabel("New requests per account per day");
  const save = dailyLimit.getByRole("button", { name: "Save changes" });
  await value.fill("1001");
  await value.press("Tab");
  await expect(save).toBeFocused();
  await save.press("Enter");
  await expect(
    dailyLimit.getByText("Enter a whole number from 1 to 1000.", { exact: true })
  ).toBeVisible();
  await expect(value).toHaveAccessibleDescription(/Enter a whole number from 1 to 1000/);
  await expect(value).toHaveValue("1001");
  await expect(save).toBeFocused();
  await expect(note).toHaveValue("Unsaved operator note");

  await value.fill("18");
  await value.press("Enter");
  await expect(dailyLimit.getByRole("status")).toHaveText("Setting saved.");
  await expect(value).toBeFocused();
  await expect(dailyLimit).toContainText("Effective 18 requests");
  await expect(note).toHaveValue("Unsaved operator note");

  const otherPage = await context.newPage();
  try {
    await otherPage.goto("/admin/settings");
    const otherLimit = otherPage.locator('[id="fair_use.requests_per_day"]');
    await otherLimit.getByLabel("New requests per account per day").fill("19");
    await otherLimit.getByRole("button", { name: "Save changes" }).click();
    await expect(otherLimit.getByRole("status")).toHaveText("Setting saved.");

    await value.fill("20");
    await value.press("Enter");
    await expect(dailyLimit.getByRole("alert")).toContainText(
      "This setting changed in another session."
    );
    await expect(dailyLimit).toContainText("Effective 19 requests");
    await expect(value).toHaveValue("20");
    await expect(value).toBeFocused();
    await value.press("Enter");
    await expect(dailyLimit.getByRole("status")).toHaveText("Setting saved.");
    await expect(dailyLimit).toContainText("Effective 20 requests");
    await expect(note).toHaveValue("Unsaved operator note");
  } finally {
    await otherPage.close();
  }

  const reset = dailyLimit.getByRole("button", { name: "Use default" });
  await reset.focus();
  await reset.press("Enter");
  await expect(dailyLimit.getByRole("status")).toHaveText("Default restored.");
  await expect(reset).toBeFocused();
  await expect(value).toHaveValue("25");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("reports the recurring deadline scan cap when a larger warning value is saved", async ({
  page,
}) => {
  const email = `settings-deadline-${randomUUID()}@example.invalid`;
  await signIn(page, email);
  await setRole(email, "INSTANCE_ADMIN");
  await openSettings(page);

  const warning = page.locator('[id="follow_up.deadline_warning_days"]');
  const value = warning.getByLabel("Deadline warning lead time");
  await value.fill("14");
  await warning.getByRole("button", { name: "Save changes" }).click();
  await expect(warning.getByRole("status")).toHaveText(
    "Setting saved. The recurring scan still uses 7 days."
  );
  await expect(warning).toContainText("Default 7 days · Effective 7 days");
  await page.reload();
  await expect(value).toHaveValue("14");
  await expect(warning).toContainText(
    "Saved 14 days. The recurring scan is capped at 7 days."
  );
  await warning.getByRole("button", { name: "Use default" }).click();
  await expect(warning.getByRole("status")).toHaveText("Default restored.");
});
