import { randomUUID } from "node:crypto";
import { addCalendarDays } from "../lib/format/calendar";
import { seedJurisdictions } from "../prisma/seeds/jurisdictions";
import { seedLegalRules } from "../prisma/seeds/legalRules";
import { seedRequestTemplates } from "../prisma/seeds/templates";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import {
  fillProfile,
  resetBrowserAuthenticationLimit,
  signIn,
  runRequestJob,
} from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);
test.use({
  viewport: { width: 375, height: 812 },
  hasTouch: true,
  reducedMotion: "reduce",
  colorScheme: "dark",
  locale: "de-DE",
});

test("sets, moves and cancels an inbox reminder, then reviews a separately approved mock email follow-up", async ({
  page,
}) => {
  test.slow(true, "Covers reminder recovery, two email approvals and request closure.");
  const db = new PrismaClient();
  const email = `follow-up-${randomUUID()}@example.org`;
  const name = `Fiktive Adressverzeichnisgesellschaft ${randomUUID()}`;
  try {
    await seedJurisdictions(db);
    await seedLegalRules(db);
    await seedRequestTemplates(db);
    const jurisdiction = await db.jurisdiction.findFirstOrThrow({
      where: { countryCode: "DE" },
    });
    const broker = await db.broker.create({
      data: {
        slug: `follow-up-${randomUUID()}`,
        legalName: name,
        category: "PEOPLE_SEARCH",
        isDemoData: true,
        productionSendingEnabled: false,
        contactMethods: {
          create: { type: "EMAIL", value: "mock-privacy@example.org", isPreferred: true },
        },
        jurisdictionCoverage: { create: { jurisdictionId: jurisdiction.id } },
      },
    });
    await signIn(page, email);
    await page.goto("/onboarding");
    await fillProfile(page, email, "Alex Reminder");
    await page.getByLabel("Country of residence").selectOption("DE");
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto(`/requests/new?mode=practice&type=DELETION&brokers=${broker.id}`);
    await page.getByLabel(`${name} (demo)`, { exact: true }).check();
    await page.getByRole("button", { name: "Generate drafts" }).click();
    await expect(page).toHaveURL(/\/requests\/[a-z\d-]+\/review$/i);
    await page.getByRole("link", { name: "Return to request", exact: true }).click();
    await expect(page).toHaveURL(/\/requests\/[a-z\d-]+$/i);
    const path = new URL(page.url()).pathname;
    const id = path.split("/").at(-1)!;
    const request = () => db.removalRequest.findUniqueOrThrow({ where: { id } });
    const submit = page.getByRole("button", { name: "Approve and queue for sending" });
    const review = page.getByRole("link", { name: "Review", exact: true });
    await expect(page.getByRole("button", { name: "Set reminder" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Remind me once" })).toHaveCount(0);
    await review.click();
    await expect(submit).toBeDisabled();
    await page.getByRole("checkbox").check();
    await submit.click();
    await expect(page).toHaveURL(path);
    await runRequestJob(db, id, "SEND_REQUEST");
    const original = await request();
    expect(original.deadlineBasis).toBe("SIMULATED_DISPATCH");
    await page.reload();
    const reminder = page.getByRole("region", { name: "One-time reminder" });
    const reminderLink = page.getByRole("link", { name: "Remind me once" });
    await expect(reminderLink).toHaveAttribute("href", "#personal-reminder");
    await reminderLink.press("Enter");
    await expect(reminder).toBeFocused();
    await expect(reminder).toBeInViewport();
    const day = page.getByLabel(/Remind me on/);
    const tomorrow = (await day.getAttribute("min"))!;
    const later = addCalendarDays(tomorrow, 2);
    await expect(day).toHaveValue("");
    await day.fill(addCalendarDays(tomorrow, -1));
    await page.getByRole("button", { name: "Set reminder" }).click();
    await expect(day).toBeFocused();
    expect(
      await day.evaluate((input: HTMLInputElement) => input.validity.rangeUnderflow)
    ).toBe(true);
    await day.fill(tomorrow);
    await page.getByRole("button", { name: "Set reminder" }).focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByText(`Scheduled for ${tomorrow}`, { exact: false })
    ).toBeVisible();
    const oldTab = await page.context().newPage();
    try {
      await oldTab.goto(path);
      await expect(
        oldTab.getByRole("link", { name: "Manage my reminder for " + tomorrow })
      ).toHaveAttribute("href", "#personal-reminder");
      await expect(oldTab.getByLabel(/Remind me on/)).toHaveValue(tomorrow);
      await day.fill(later);
      await page.getByRole("button", { name: "Move reminder" }).click();
      await expect(
        page.getByText(`Scheduled for ${later}`, { exact: false })
      ).toBeVisible();
      await oldTab.getByRole("button", { name: "Cancel reminder" }).click();
      await expect(oldTab.getByText(/This reminder or request changed/)).toBeVisible();
    } finally {
      await oldTab.close();
    }
    await page.reload();
    await expect(day).toHaveValue(later);
    const cancel = page.getByRole("button", { name: "Cancel reminder" });
    await cancel.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Reminder cancelled.", { exact: true })).toBeVisible();
    await expect(day).toHaveValue("");
    await expect(reminderLink).toBeVisible();
    expect(
      await db.backgroundJob.count({
        where: { relatedRequestId: id, type: "RECHECK_REMINDER", status: "CANCELLED" },
      })
    ).toBe(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    ).toBe(true);
    // A failed job can still be retried by an operator until the user cancels it.
    await day.fill(later);
    await page.getByRole("button", { name: "Set reminder" }).press("Enter");
    await expect(
      page.getByRole("link", { name: "Manage my reminder for " + later })
    ).toBeVisible();
    const occurrence = { relatedRequestId: id, type: "RECHECK_REMINDER" as const };
    expect(
      await db.backgroundJob.updateMany({
        where: { ...occurrence, status: "PENDING" },
        data: { status: "FAILED", attemptCount: 1 },
      })
    ).toEqual({ count: 1 });
    await page.reload();
    await page.getByRole("link", { name: "Review failed reminder" }).press("Enter");
    await expect(reminder).toBeFocused();
    await expect(reminder.getByRole("status")).toContainText("An operator can retry");
    await cancel.press("Enter");
    await expect(page.getByText("Reminder cancelled.", { exact: true })).toBeVisible();
    expect(
      await db.backgroundJob.count({ where: { ...occurrence, status: "CANCELLED" } })
    ).toBe(1);
    const move = (countryCode: string) =>
      db.userProfile.update({
        where: { id: original.profileId },
        data: { countryCode },
      });
    await move("FR");
    await page.reload();
    await expect(
      page.getByRole("link", { name: "Check profile location" })
    ).toHaveAttribute("href", "/onboarding");
    await expect(
      page.getByRole("button", { name: "Prepare follow-up", exact: true })
    ).toHaveCount(0);
    await expect(reminderLink).toBeVisible();
    await move("DE");
    await page.reload();
    await expect(page.getByRole("link", { name: "Check profile location" })).toHaveCount(
      0
    );
    await page.getByRole("button", { name: "Prepare follow-up", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Follow-up being prepared" })
    ).toBeVisible();
    await runRequestJob(db, id, "PREPARE_FOLLOW_UP");
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Review your follow-up draft" })
    ).toBeVisible();
    await review.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("link", { name: "the original request" })
    ).toHaveAttribute("href", path);
    await expect(page.getByRole("region", { name: "Message summary" })).toContainText(
      "mock-privacy@example.org"
    );
    await expect(submit).toBeDisabled();
    const sendCount = () =>
      db.backgroundJob.count({ where: { relatedRequestId: id, type: "SEND_REQUEST" } });
    expect(await sendCount()).toBe(1);
    await page.getByRole("checkbox").check();
    await submit.click();
    await expect(page).toHaveURL(path);
    expect(await sendCount()).toBe(2);
    await runRequestJob(db, id, "SEND_REQUEST");
    expect(await request()).toMatchObject({
      followUpCount: 1,
      deadlineBasis: original.deadlineBasis,
      deadlineSnapshotId: original.deadlineSnapshotId,
      deadlineAt: original.deadlineAt,
      deadlineAnchorOn: original.deadlineAnchorOn,
    });
    expect(
      await db.outboundEmail.count({
        where: { removalRequestId: id, provider: "MOCK", dispatchState: "ACCEPTED" },
      })
    ).toBe(2);

    await page.reload();
    const close = page.getByRole("button", { name: "Close", exact: true });
    await close.press("Enter");
    const dialog = page.getByRole("alertdialog", { name: "Close this request" });
    await expect(
      dialog.getByRole("button", { name: "Cancel", exact: true })
    ).toBeFocused();
    await expect(dialog).toContainText("Accepted email cannot be recalled");
    await page.keyboard.press("Escape");
    await expect(close).toBeFocused();
    expect((await request()).status).toBe("WAITING_FOR_BROKER");
    await close.press("Enter");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "No follow-up needed" })
    ).toBeVisible();
    await expect(close).toHaveCount(0);
    await expect(reminderLink).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Set reminder" })).toHaveCount(0);
    expect(await request()).toMatchObject({
      status: "CLOSED",
      deadlineBasis: original.deadlineBasis,
      deadlineAt: original.deadlineAt,
      followUpCount: 1,
    });
    expect(await sendCount()).toBe(2);
  } finally {
    await db.$disconnect();
  }
});
