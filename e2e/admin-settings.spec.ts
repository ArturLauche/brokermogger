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
  const toggle = adminSwitch.getByRole("radiogroup", { name: "Admin sending switch" });
  const enable = toggle.getByRole("radio", { name: "Enabled", exact: true });
  const disable = toggle.getByRole("radio", { name: "Disabled", exact: true });
  await expect(disable).toBeChecked();
  await disable.press("ArrowRight");
  await expect(enable).toBeChecked();
  await expect(adminSwitch.getByText("Unsaved change")).toBeVisible();
  const save = adminSwitch.getByRole("button", { name: "Save changes" });
  await save.click();
  const dialog = page.getByRole("alertdialog", {
    name: "Enable the admin sending switch?",
  });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(dialog).toContainText("Broker email stays off");
  await page.keyboard.press("Escape");
  await expect(save).toBeFocused();
  await expect(adminSwitch).toContainText("Saved Disabled");
  await save.press("Enter");
  await dialog.getByRole("button", { name: "Enable switch" }).click();
  await expect(adminSwitch.getByRole("status")).toContainText(
    "Setting saved. Broker email is off."
  );
  await expect(enable).toBeChecked();
  await expect(sending.getByText("Broker email is off", { exact: true })).toBeVisible();

  await page.reload();
  await expect(enable).toBeChecked();
  await expect(deployment).toContainText("Disabled");
  await expect(deployment).toContainText("mock");

  await setRole(email, "MAINTAINER");
  await adminSwitch.getByRole("button", { name: "Use default" }).click();
  await expect(adminSwitch.getByRole("alert")).toBeVisible();
  await expect(enable).toBeChecked();
  await setRole(email, "INSTANCE_ADMIN");
  await adminSwitch.getByRole("button", { name: "Use default" }).click();
  await expect(adminSwitch.getByRole("status")).toContainText("Default restored.");
  await expect(disable).toBeChecked();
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

test("previews shorter retention before saving or restoring the default", async ({
  page,
}) => {
  const email = "retention-" + randomUUID() + "@example.org";
  await signIn(page, email);
  await setRole(email, "INSTANCE_ADMIN");
  await page.setViewportSize({ width: 320, height: 560 });
  await openSettings(page);
  await page
    .getByRole("navigation", { name: "Setting groups" })
    .getByRole("link", { name: "Data retention" })
    .press("Enter");
  const section = page.getByRole("region", { name: "Data retention" });
  await expect(section).toBeFocused();
  const field = section.locator('[id="retention.evidence_months"]');
  const value = field.getByLabel("Evidence files");
  const save = field.getByRole("button", { name: "Save changes" });
  await expect(value).toHaveValue("24");
  await value.fill("12");
  await value.press("Enter");
  const dialog = page.getByRole("alertdialog", { name: "Shorten retention?" });
  await expect(dialog).toContainText("24 months to 12 months");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(field).toContainText("Effective 24 months");
  await expect(value).toHaveValue("12");
  await save.press("Enter");
  await dialog.getByRole("button", { name: "Shorten retention" }).click();
  await expect(field).toContainText("Effective 12 months");
  await value.fill("30");
  await save.click();
  await expect(field).toContainText("Effective 30 months");
  await field.getByRole("button", { name: "Use default" }).click();
  await expect(dialog).toContainText("30 months to 24 months");
  await dialog.getByRole("button", { name: "Shorten retention" }).click();
  await expect(field.getByRole("status")).toHaveText("Default restored.");
  await expect(value).toHaveValue("24");
  const temporary = section.locator('[id="retention.temporary_id_file_days"]');
  const duration = temporary.getByLabel("Temporary identity documents");
  await expect(duration).toHaveValue("30");
  const change = async (from: number, to: number, reset = false) => {
    if (!reset) await duration.fill(String(to));
    await temporary
      .getByRole("button", { name: reset ? "Use default" : "Save changes" })
      .click();
    await expect(dialog).toContainText(`${from} days to ${to} days`);
    await expect(dialog).toContainText("new uploads");
    await expect(dialog).toContainText("Existing files keep their recorded expiry dates");
    await expect(dialog).not.toContainText("next cleanup");
    await dialog.getByRole("button", { name: "Shorten retention" }).click();
    await expect(temporary).toContainText(`Effective ${to} days`);
  };
  await change(30, 14);
  await duration.fill("45");
  await temporary.getByRole("button", { name: "Save changes" }).click();
  await expect(temporary).toContainText("Effective 45 days");
  await change(45, 30, true);
  await expect(temporary.getByRole("status")).toHaveText("Default restored.");
  await expect(duration).toHaveValue("30");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
