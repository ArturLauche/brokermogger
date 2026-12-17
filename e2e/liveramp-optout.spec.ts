import { randomUUID } from "node:crypto";
import { PrismaClient } from "./db";
import { seedJurisdictions } from "../prisma/seeds/jurisdictions";
import { seedLegalRules } from "../prisma/seeds/legalRules";
import { seedRealBrokerDrafts } from "../prisma/seeds/realBrokers";
import { seedRequestTemplates } from "../prisma/seeds/templates";
import { expect, test } from "./fixtures";
import { fillProfile, resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

test("prepares and records a synthetic LiveRamp California opt-out without sending or promising removal", async ({
  page,
}) => {
  const db = new PrismaClient();
  let brokerId: string;
  try {
    await seedJurisdictions(db);
    await seedLegalRules(db);
    await seedRequestTemplates(db);
    await seedRealBrokerDrafts(db);
    brokerId = (
      await db.broker.findUniqueOrThrow({
        where: { slug: "liveramp" },
        select: { id: true },
      })
    ).id;
  } finally {
    await db.$disconnect();
  }

  const email = `liveramp-${randomUUID()}@example.org`;
  await signIn(page, email);
  await page.goto("/onboarding");
  await fillProfile(page, email, "Alex Sample");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto(`/brokers/${brokerId}`);
  await page.getByRole("link", { name: "Check request options" }).click();
  await expect(page.getByRole("radio", { name: /opt out/i })).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "LiveRamp", exact: true })
  ).toBeChecked();
  await page.getByRole("button", { name: "Generate drafts" }).click();
  await expect(page).toHaveURL(/\/requests\/[a-z\d-]+\/review$/i);
  await page.getByRole("link", { name: "Return to request", exact: true }).click();
  await expect(page).toHaveURL(/\/requests\/[a-z0-9-]+$/i);
  const id = new URL(page.url()).pathname.split("/").at(-1)!;

  await page.getByRole("link", { name: "Review", exact: true }).click();
  await expect(
    page.getByText(/opt out of the sale or sharing of personal information/i).first()
  ).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Approve for manual submission" }).click();

  await expect(
    page.getByRole("heading", { name: "Ready for you to submit" })
  ).toBeVisible();
  await expect(page.getByText(/Nothing has been submitted yet/i)).toBeVisible();
  await page.getByRole("link", { name: "Submit manually", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Submit it yourself" })).toBeVisible();
  await expect(
    page.getByText(/Approval alone has not submitted anything/i)
  ).toBeVisible();
  await expect(
    page.getByText(/A recorded submission is not confirmation of removal/i)
  ).toBeVisible();
  await expect(
    page.getByText(/may not accept the full approved message verbatim/i)
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /liveramp\.com\/privacy\/my-privacy-choices/i })
  ).toHaveAttribute("href", "https://liveramp.com/privacy/my-privacy-choices");
  await expect(
    page.getByText(
      "I submitted this exact approved message myself, and these dates are accurate."
    )
  ).toHaveCount(0);
  await expect(page.getByText(/guaranteed removal/i)).toHaveCount(0);
  await expect(
    page.locator('input[name="dateOfBirth"], input[name="governmentId"]')
  ).toHaveCount(0);

  await page
    .getByLabel(
      "I completed the broker’s form using the approved details myself, and these dates are accurate."
    )
    .check();
  await page.getByRole("button", { name: "Record submission", exact: true }).click();
  await expect(page).toHaveURL(/saved=submission/);

  await page.goto("/dashboard");
  const upcoming = page.getByRole("region", { name: "Upcoming deadlines" });
  await expect(
    upcoming.getByRole("link", { name: "LiveRamp", exact: true })
  ).toHaveAttribute("href", `/requests/${id}`);
  await expect(
    upcoming.getByText("Estimated response target", { exact: true })
  ).toBeVisible();
  await expect(page.getByText(/^Manual submission recorded for /)).toBeVisible();
  await page.getByText("Detailed request counts", { exact: true }).click();
  const summary = page.getByRole("region", { name: "Request summary" });
  const sent = summary.locator("dl > div").filter({
    has: page.getByText("Requests with a submission record", { exact: true }),
  });
  await expect(sent.locator("dd")).toHaveText("1");

  const verify = new PrismaClient();
  try {
    const request = await verify.removalRequest.findUniqueOrThrow({
      where: { id },
      include: {
        manualSubmissions: true,
        legalRuleVersion: { include: { legalRule: true } },
        broker: { select: { slug: true } },
      },
    });
    expect(request.status).toBe("WAITING_FOR_BROKER");
    expect(request.manualSubmissions).toHaveLength(1);
    expect(request.broker.slug).toBe("liveramp");
    expect(request.legalRuleVersion!.legalRule.key).toBe("ccpa-opt-out-sale-sharing");
    expect(await verify.outboundEmail.count({ where: { removalRequestId: id } })).toBe(0);
  } finally {
    await verify.$disconnect();
  }
});
