import { randomUUID } from "node:crypto";
import { accountEmailIndex } from "../lib/security/accountEmail";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import {
  assertIsolatedBrowserEnvironment,
  fillProfile,
  resetBrowserAuthenticationLimit,
  signIn,
} from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);
test.use({ expectedReportFailure: true });

test("retries a failed filtered report GET without resubmitting a form", async ({
  page,
}) => {
  assertIsolatedBrowserEnvironment();
  const email = `recovery-${randomUUID()}@example.org`;
  await signIn(page, email);
  await page.goto("/onboarding");
  await fillProfile(page, email, "Alex Recovery");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  const db = new PrismaClient();
  try {
    const user = await db.user.findUniqueOrThrow({
      where: { emailBi: accountEmailIndex(email) },
    });
    const profile = await db.userProfile.findFirstOrThrow({
      where: { ownerUserId: user.id, kind: "SELF" },
    });
    const report = await db.report.create({
      data: {
        userId: user.id,
        profileId: profile.id,
        title: "Synthetic recovery",
        status: "FAILED",
        dateFrom: new Date("2025-01-01"),
        dateTo: new Date("2025-02-01"),
        rangeStartAt: new Date("2025-01-01"),
        rangeEndAt: new Date("2025-02-02"),
      },
    });
    const query = new URLSearchParams({ filter: "failed", profileId: profile.id });
    const path = `/reports?${query}`;
    // A PostgreSQL timestamp outside the JavaScript Date range makes this
    // synthetic row unreadable. Other users and the schema stay untouched.
    try {
      await db.$executeRaw`UPDATE "Report" SET "dateTo"=TIMESTAMP '290000-01-01' WHERE id=${report.id} AND "userId"=${user.id}`;
      await page.goto(path + "#report-history");
      await expect(
        page.getByRole("heading", { name: "Reports could not be loaded" })
      ).toBeVisible();
      await expect(page.locator("body")).not.toContainText(/prisma|postgres|290000/i);
    } finally {
      await db.report.update({
        where: { id: report.id },
        data: { dateTo: new Date("2025-02-01") },
      });
    }
    const requests: string[] = [];
    const navigations: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname !== "/reports") return;
      requests.push(request.method());
      // The app also prefetches RSC payloads. Exactly one document must reload.
      if (request.isNavigationRequest()) navigations.push(request.method());
    });
    await page.getByRole("button", { name: "Try again" }).press("Enter");
    await expect(
      page.getByRole("heading", { level: 1, name: "Reports", exact: true })
    ).toBeVisible();
    await expect(page).toHaveURL(path);
    await expect(page.getByLabel("Status", { exact: true })).toHaveValue("failed");
    await expect(page.getByLabel("Filter by profile")).toHaveValue(profile.id);
    await expect(
      page.getByText("2025-01-01 to 2025-02-01", { exact: true })
    ).toBeVisible();
    expect(navigations).toEqual(["GET"]);
    expect(requests.filter((method) => method !== "GET")).toEqual([]);
  } finally {
    await db.$disconnect();
  }
});
