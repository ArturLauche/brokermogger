import { randomUUID } from "node:crypto";
import { expect, test } from "./fixtures";
import {
  resetBrowserAuthenticationLimit,
  readMailLink,
  signIn,
  fillProfile,
} from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

test.describe("profile and household workflows", () => {
  test.beforeEach(async ({ baseURL }) => {
    expect(["localhost", "127.0.0.1", "[::1]"]).toContain(new URL(baseURL!).hostname);
  });

  test("switches the active profile and keeps the pending adult out of request generation", async ({
    page,
  }) => {
    const email = "profile-switch-" + randomUUID() + "@example.org";
    const invited = "pending-" + randomUUID() + "@example.org";
    await signIn(page, email);
    await page.goto("/onboarding");
    await fillProfile(page, email, "Alex Local");
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto("/household");
    await fillProfile(page, invited, "Morgan Local");
    await page.getByLabel("Profile label").fill("Managed adult");
    await page.getByLabel(/I confirm this person is an adult/).check();
    await page.getByRole("button", { name: "Save profile and send invitation" }).click();
    await expect(page.getByRole("status")).toContainText("Email delivery is simulated");
    await page.setViewportSize({ width: 320, height: 760 });
    await page.goto("/requests/new");
    const switcher = page.getByRole("button", { name: /^Active profile/ });
    await expect(switcher).toHaveAccessibleName(/Personal profile/);
    await switcher.press("Enter");
    await page
      .getByRole("menuitemradio")
      .filter({ hasText: "Managed adult" })
      .press("Enter");
    await expect(switcher).toHaveAccessibleName(/Managed adult/);
    await expect(
      page.getByText("Complete profile consent", { exact: true })
    ).toBeVisible();
    await page.reload();
    await expect(switcher).toHaveAccessibleName(/Managed adult/);
    await expect(page.getByRole("button", { name: "Generate drafts" })).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Review household consent" })
    ).toBeVisible();
    await switcher.press("Enter");
    await page
      .getByRole("menuitemradio")
      .filter({ hasText: "Personal profile" })
      .press("Enter");
    await expect(switcher).toHaveAccessibleName(/Personal profile/);
    await expect(page.getByText("Complete profile consent", { exact: true })).toHaveCount(
      0
    );
    await expect(
      page.getByRole("heading", { name: "Start a privacy request", exact: true })
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });

  test("revokes a second sign-in while keeping this device active", async ({
    browser,
    page,
    baseURL,
  }) => {
    const email = `sessions-${randomUUID()}@example.org`;
    await signIn(page, email);
    const second = await browser.newContext({
      baseURL: baseURL!,
      viewport: { width: 375, height: 812 },
    });
    try {
      const other = await second.newPage();
      await signIn(other, email);
      await page.goto("/settings/account");
      const active = page.getByRole("region", { name: "Active sessions" });
      await expect(active.getByText("Current session", { exact: true })).toBeVisible();
      await active
        .getByRole("button", { name: /^Revoke session started/ })
        .press("Enter");
      await expect(
        page.getByRole("status").filter({ hasText: "Session revoked." })
      ).toBeVisible();
      await expect(active.getByText("Another session", { exact: true })).toHaveCount(0);
      await expect(active.getByRole("button", { name: "Sign out here" })).toBeVisible();
      // This device still has its original cookie: the server, not the proxy,
      // redirects its revoked session to login without a return destination.
      const revoked = await other.request.get("/requests/new", { maxRedirects: 0 });
      expect(revoked.status()).toBe(307);
      expect(new URL(revoked.headers().location!, baseURL).href).toBe(
        new URL("/login", baseURL).href
      );
      await other.goto("/settings/account");
      await expect(other).toHaveURL("/login");
    } finally {
      await second.close();
    }
  });

  test("signs in, resumes onboarding, edits the vault and signs out", async ({
    page,
  }) => {
    const email = `profile-${randomUUID()}@example.org`;
    await signIn(page, email);
    await page.goto("/onboarding");
    await fillProfile(page, email, "Alex Browser");
    await page.getByLabel("Additional email addresses (optional)").fill(`extra-${email}`);
    await page.getByRole("button", { name: "Save and finish later" }).click();
    await expect(page.getByRole("status")).toContainText("Your profile is saved");
    await expect(page.getByLabel("Additional email addresses (optional)")).toHaveValue(
      ""
    );
    await expect(page.getByLabel("Country of residence")).toHaveValue("US");
    await expect(page.getByLabel("State or District of Columbia")).toHaveValue("CA");
    const resume = await page.reload();
    expect(await resume!.text()).not.toContain("Alex Browser");
    await expect(page.getByLabel("Full legal name")).toHaveCount(0);
    await page.getByRole("button", { name: "Reveal saved details" }).press("Enter");
    await expect(page.getByLabel("Full legal name")).toHaveValue("Alex Browser");
    await page.goto("/requests/new");
    await expect(
      page.getByText("Complete profile consent", { exact: true })
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Generate drafts" })).toHaveCount(0);
    await page.getByRole("link", { name: "Finish setup", exact: true }).click();
    await page.getByRole("button", { name: "Reveal saved details" }).press("Enter");
    await expect(page.getByLabel("Full legal name")).toHaveValue("Alex Browser");
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto("/vault");
    await page.getByRole("link", { name: "Edit profile", exact: true }).click();
    const revealEditor = page.getByRole("button", { name: "Reveal to edit" });
    await expect(revealEditor).toBeVisible();
    await expect(page.getByLabel("Full legal name")).toHaveCount(0);
    await revealEditor.press("Enter");
    await page.getByLabel("Full legal name").fill("Alex Edited");
    await page.getByText("Hide the editor", { exact: true }).click();
    await expect(page.getByLabel("Full legal name")).toBeHidden();
    await page.locator("summary").filter({ hasText: "Show the editor" }).press("Enter");
    await expect(page.getByLabel("Full legal name")).toHaveValue("Alex Edited");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page).toHaveURL(/\/vault\?saved=profile/);
    const extra = page
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: "No", exact: true }) })
      .first();
    await extra.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(revealEditor).toBeVisible();
    expect(await page.content()).not.toContain(`extra-${email}`);
    await revealEditor.press("Enter");
    await page
      .getByLabel("Email address (required)", { exact: true })
      .fill(`changed-${email}`);
    await page.getByRole("button", { name: "Save identifier" }).click();
    await expect(page).toHaveURL(/\/vault\?saved=identifier/);
    await page.goto("/settings/account");
    await page.getByLabel("Timezone", { exact: true }).fill("Not/AZone");
    await page.getByRole("button", { name: "Save account" }).click();
    await expect(page.getByText(/Enter a valid timezone/)).toBeVisible();
    await expect(page.getByLabel("Timezone", { exact: true })).toBeFocused();
    await expect(
      page.getByLabel("Timezone", { exact: true })
    ).toHaveAccessibleDescription(/Enter a valid timezone/);
    await expect(page.getByLabel("Timezone", { exact: true })).toHaveValue("Not/AZone");
    await page.getByLabel("Timezone", { exact: true }).fill("America/New_York");
    await page.getByRole("button", { name: "Save account" }).click();
    await expect(page).toHaveURL(/saved=1/);
    await expect(
      page.getByRole("status").filter({ hasText: "Account updated." })
    ).toBeVisible();
    await expect(page.getByText("Current session", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out here" })).toBeVisible();
    await page.getByRole("link", { name: "Privacy and exports" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Retention schedule" })).toBeVisible();
    await expect(page.getByText("Background job logs", { exact: true })).toBeVisible();
    await expect(page.getByText("Email delivery logs", { exact: true })).toBeVisible();
    await expect(page.getByText(/Erasing its only source/)).toBeVisible();
    await page.goto("/evidence");
    await page.getByLabel("Kind", { exact: true }).selectOption("BROKER_RESPONSE");
    await page.getByLabel("File", { exact: true }).setInputFiles({
      name: "résumé privé.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("This is not a PDF."),
    });
    await page.getByRole("button", { name: "Store file", exact: true }).click();
    await expect(page.locator("#file-error")).toContainText(
      "contents match its file type"
    );
    await expect(page.getByLabel("Kind", { exact: true })).toHaveValue("BROKER_RESPONSE");
    expect(
      await page
        .getByLabel("File", { exact: true })
        .evaluate((input: HTMLInputElement) => input.files?.length)
    ).toBe(1);
    await page.getByLabel("File", { exact: true }).setInputFiles({
      name: "résumé privé.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7\nSynthetic browser evidence\n%%EOF"),
    });
    await page.getByRole("button", { name: "Store file", exact: true }).click();
    await expect(page).toHaveURL(/\/evidence\?stored=1/);
    const fileLink = page.getByRole("link", { name: "Download", exact: true });
    await expect(fileLink).toBeVisible();
    const download = await page.request.get((await fileLink.getAttribute("href"))!);
    expect(download.status()).toBe(200);
    expect(await download.text()).toContain("Synthetic browser evidence");
    expect(download.headers()["content-disposition"]).toContain("filename*=UTF-8''");
    const removeFile = page.getByRole("button", { name: "Delete", exact: true });
    await removeFile.press("Enter");
    const deletion = page.getByRole("alertdialog", { name: "Delete this file?" });
    await expect(deletion.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(removeFile).toBeFocused();
    await expect(fileLink).toBeVisible();
    await removeFile.click();
    await deletion.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "No files stored", exact: true })
    ).toBeVisible();
    await page.setViewportSize({ width: 375, height: 1000 });
    await page.goto("/vault");
    const navigation = page.getByRole("button", { name: "Open navigation" });
    await navigation.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(navigation).toBeFocused();
    for (const name of [/^Active profile/, /^Account menu/]) {
      const trigger = page.getByRole("button", { name });
      await trigger.press("Enter");
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await expect(menu.locator(":focus")).toHaveCount(1);
      expect(
        await page
          .locator("main")
          .evaluate((node) => node.closest('[aria-hidden="true"]') === null)
      ).toBe(true);
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
    }
    const identifiersTab = page.getByRole("tab", { name: "Identifiers", exact: true });
    await identifiersTab.focus();
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("tab", { name: "Addresses", exact: true })
    ).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("End");
    await expect(
      page.getByRole("tab", { name: "Export and deletion", exact: true })
    ).toHaveAttribute("aria-selected", "true");
    const deleteProfile = page.getByRole("button", {
      name: "Delete this profile",
      exact: true,
    });
    await deleteProfile.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(deleteProfile).toBeFocused();
    await page.setViewportSize({ width: 320, height: 300 });
    const deleteAccount = page.getByRole("button", {
      name: "Delete my account",
      exact: true,
    });
    await deleteAccount.press("Enter");
    const modal = page.getByRole("alertdialog", { name: "Delete my account" });
    const cancel = modal.getByRole("button", { name: "Cancel", exact: true });
    await expect(cancel).toBeFocused();
    await expect(cancel).toBeInViewport({ ratio: 1 });
    await expect(modal).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(deleteAccount).toBeFocused();
    await page.setViewportSize({ width: 375, height: 1000 });
    await identifiersTab.click();
    const identifierTable = page.getByRole("region", {
      name: "Profile identifiers",
      exact: true,
    });
    await identifierTable.focus();
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => identifierTable.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(0);
    const removeIdentifier = extra.getByRole("button", { name: /^Delete / });
    await removeIdentifier.press("Enter");
    const erase = page.getByRole("alertdialog", { name: "Delete this identifier?" });
    await expect(
      erase.getByRole("button", { name: "Cancel", exact: true })
    ).toBeFocused();
    await expect(
      erase.getByRole("button", { name: "Delete", exact: true })
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(removeIdentifier).toBeFocused();
    const beforeCount = await identifierTable.getByRole("row").count();
    await removeIdentifier.press("Enter");
    await erase.getByLabel(/Type .* to confirm/).fill("DELETE");
    await erase.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page).toHaveURL(/saved=removed/);
    await expect(identifierTable.getByRole("row")).toHaveCount(beforeCount - 1);
    await page.getByRole("button", { name: /^Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/vault");
    await expect(page).toHaveURL(/\/login/);
  });

  test("lets an invited adult accept without an account and withdraw later", async ({
    page,
    browser,
  }) => {
    const email = `household-${randomUUID()}@example.org`;
    const invitedEmail = `adult-${randomUUID()}@example.org`;
    await signIn(page, email);
    await page.goto("/notifications");
    const preference = page.getByLabel(
      "Email me when a new notification needs my attention"
    );
    await expect(preference).not.toBeChecked();
    await preference.check();
    await page.getByRole("button", { name: "Save notification preferences" }).click();
    await expect(
      page.getByText("Email reminders are on for new notifications.", { exact: true })
    ).toBeVisible();
    await page.reload();
    await expect(preference).toBeChecked();
    await page.goto("/household");
    await fillProfile(page, invitedEmail, "Morgan Browser");
    await page.getByLabel(/I confirm this person is an adult/).check();
    await page.getByRole("button", { name: "Save profile and send invitation" }).click();
    await expect(page.getByRole("status")).toContainText("Email delivery is simulated");
    const link = await readMailLink(invitedEmail, "/household/consent/");
    const context = await browser.newContext({
      viewport: { width: 320, height: 760 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      locale: "de-DE",
    });
    try {
      const adult = await context.newPage();
      await adult.goto(link);
      await expect(
        adult.getByRole("heading", { name: "Household privacy requests" })
      ).toBeVisible();
      await adult.getByLabel("I am an adult and this invitation is for me.").check();
      await expect(adult.locator("body")).not.toContainText(invitedEmail);
      expect(
        await adult.evaluate(() => document.documentElement.scrollWidth)
      ).toBeLessThanOrEqual(320);
      const residence = adult.getByLabel(
        "The displayed country and state or region are where I live."
      );
      await adult.getByRole("button", { name: "I agree", exact: true }).press("Enter");
      await expect(residence).toBeFocused();
      await residence.press("Space");
      await expect(residence).toBeChecked();
      await adult.getByRole("button", { name: "I agree", exact: true }).click();
      await expect(
        adult.getByRole("heading", { name: "Permission granted" })
      ).toBeVisible();
      await page.reload();
      await expect(page.getByText("Permission granted", { exact: true })).toBeVisible();
      const profiles = page.getByRole("button", { name: /^Active profile/ });
      await profiles.press("Enter");
      await expect(
        page.getByRole("menuitemradio").filter({ hasText: "Permission granted" })
      ).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(profiles).toBeFocused();
      const withdraw = page.getByRole("button", {
        name: "Withdraw permission",
        exact: true,
      });
      await withdraw.press("Enter");
      const warning = page.getByRole("alertdialog", { name: "Withdraw permission?" });
      await expect(
        warning.getByRole("button", { name: "Keep permission" })
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(withdraw).toBeFocused();
      await expect(page.getByText("Permission granted", { exact: true })).toBeVisible();
      await page.goto("/notifications");
      await expect(
        page.getByRole("heading", { name: "Household invitation accepted" })
      ).toBeVisible();
      await page.getByRole("button", { name: "Mark read", exact: true }).press("Enter");
      await expect(
        page.getByRole("status").filter({ hasText: "Showing 0 unread notifications" })
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "You have no unread notifications" })
      ).toBeVisible();
      await page.getByLabel("Show", { exact: true }).selectOption("all");
      await page.getByRole("button", { name: "Apply filter" }).click();
      await page.getByRole("button", { name: "Mark unread", exact: true }).press("Enter");
      await expect(
        page.getByRole("button", { name: "Mark read", exact: true })
      ).toBeVisible();
      await page.getByRole("button", { name: "Dismiss", exact: true }).click();
      // The filter navigates away, so wait for the dismissal to reach the server.
      await expect(
        page.getByRole("status").filter({ hasText: "Showing 0 active notifications" })
      ).toBeVisible();
      await page.getByLabel("Show", { exact: true }).selectOption("dismissed");
      await page.getByRole("button", { name: "Apply filter" }).click();
      await page.getByRole("button", { name: "Restore", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "No notifications in this view" })
      ).toBeVisible();
      await preference.uncheck();
      await page.getByRole("button", { name: "Save notification preferences" }).click();
      await expect(
        page.getByText(
          "Email reminders are off. Your in-app notifications remain available.",
          { exact: true }
        )
      ).toBeVisible();
      await page.goto("/household");
      await adult.getByRole("button", { name: "Withdraw my permission" }).click();
      await expect(
        adult.getByRole("heading", { name: "Permission withdrawn" })
      ).toBeVisible();
      await page.reload();
      await expect(page.getByText("Permission withdrawn", { exact: true })).toBeVisible();
      await profiles.press("Enter");
      await expect(
        page.getByRole("menuitemradio").filter({ hasText: "Permission withdrawn" })
      ).toHaveCount(1);
      await page.keyboard.press("Escape");
    } finally {
      await context.close();
    }
  });
});
