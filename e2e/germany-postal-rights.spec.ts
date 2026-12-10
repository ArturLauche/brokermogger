import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { accountEmailIndex } from "../lib/security/accountEmail";
import { importGermanyPostalRightsCatalogue } from "../prisma/catalogue/germany";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import { fillProfile, resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

test("reviews and records a synthetic Jannausch postal access request", async ({
  page,
  baseURL,
}) => {
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort()
  );
  const db = new PrismaClient();
  const url = process.env.DATABASE_URL!;
  let activatedId: string | undefined;
  try {
    const plan = await importGermanyPostalRightsCatalogue(db, url);
    if (plan.status === "eligible")
      expect(await importGermanyPostalRightsCatalogue(db, url, plan)).toMatchObject({
        status: "applied",
      });
    const broker = await db.broker.findUniqueOrThrow({
      where: { slug: "jannausch-dialogmarketing" },
    });
    expect(broker).toMatchObject({ isActive: false, productionSendingEnabled: false });

    const email = `germany-access-${randomUUID()}@example.org`;
    await signIn(page, email);
    await page.goto("/onboarding");
    await fillProfile(page, email, "Alex Sample");
    await page.getByLabel("Country of residence").selectOption("DE");
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto(`/brokers/${broker.id}`);
    await expect(page.getByRole("link", { name: "Check request options" })).toHaveCount(
      0
    );
    const user = await db.user.update({
      where: { emailBi: accountEmailIndex(email) },
      data: { role: "INSTANCE_ADMIN" },
    });
    await page.goto(`/admin/brokers/${broker.id}`);
    await page
      .getByLabel("Active in the directory", { exact: true })
      .selectOption("true");
    activatedId = broker.id;
    await page.locator("#details").getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status")).toContainText("Broker sending is disabled");

    await page.goto(`/brokers/${broker.id}`);
    await expect(page.getByText(/German address catalogue/)).toBeVisible();
    await page.getByRole("link", { name: "Check request options" }).click();
    await expect(page.getByRole("radio", { name: "access", exact: true })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: broker.legalName })).toBeChecked();
    const workflow = page.url();
    const reply = page.getByRole("checkbox", { name: /^Email address/ });
    const generate = page.getByRole("button", { name: "Generate drafts" });
    await expect(reply).not.toBeChecked();
    await reply.check();
    await generate.click();
    const companyRequired = "Select a company name to prepare this request.";
    await expect(page.getByRole("alert").filter({ hasText: companyRequired })).toHaveText(
      companyRequired
    );
    expect(await db.removalRequest.count({ where: { userId: user.id } })).toBe(0);

    await page
      .getByRole("group", { name: "Identifiers to include" })
      .getByRole("link", {
        name: "Vault",
        exact: true,
      })
      .click();
    const company = "Example Company Fixture";
    await page.getByLabel("Type", { exact: true }).selectOption("OTHER");
    await page.getByLabel("Value (required)").fill(company);
    await page.getByLabel("Label (optional)").fill("Company name");
    await page.getByRole("button", { name: "Add identifier", exact: true }).click();
    await expect(page).toHaveURL(/\/vault\?saved=identifier/);

    await page.goto(workflow);
    const companyChoice = page.getByRole("checkbox", { name: /^Company name/ });
    await expect(companyChoice).not.toBeChecked();
    await companyChoice.check();
    await reply.check();
    await generate.click();
    await expect(page).toHaveURL(/\/requests\?created=1/);
    await page.getByRole("link", { name: broker.legalName, exact: true }).click();
    await expect(page).toHaveURL(/\/requests\/[a-z\d-]+$/i);
    const id = new URL(page.url()).pathname.split("/").at(-1)!;
    await page.getByRole("link", { name: "Review", exact: true }).click();
    const preview = page.getByRole("region", { name: "Exact message" });
    await preview.getByText("Reveal the exact message (contains personal data)").click();
    const message = preview.getByText(/Under Article 15 GDPR/);
    await expect(message).toContainText("business address catalogue");
    await expect(message).toContainText(`Company name: ${company}`);
    await expect(message).toContainText(email);
    const body = await message.textContent();
    const subject = await preview
      .getByText(/^Subject: Business contact data access request/)
      .textContent();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Approve for manual submission" }).click();
    await expect(page.getByText(/Nothing has been submitted yet/i)).toBeVisible();
    await page.getByRole("link", { name: "Submit manually", exact: true }).click();
    await expect(page.getByText(/32602 Vlotho/)).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download approved text" }).click();
    expect(await readFile(await (await download).path(), "utf8")).toBe(
      `${subject}\n\n${body}\n`
    );
    const date = await page.getByLabel("Submission date", { exact: true }).inputValue();
    await page.getByLabel("Confirmed receipt date (optional)").fill(date);
    await page
      .getByLabel(
        "I submitted this exact approved message myself, and these dates are accurate."
      )
      .check();
    await page.getByRole("button", { name: "Record submission", exact: true }).click();
    await expect(page).toHaveURL(/saved=submission/);
    const request = await db.removalRequest.findUniqueOrThrow({
      where: { id },
      include: { jurisdiction: true, manualSubmissions: true },
    });
    expect(request).toMatchObject({
      status: "WAITING_FOR_BROKER",
      channel: "POSTAL",
      requestType: "ACCESS",
      jurisdiction: { code: "DE" },
      deadlineBasis: "RECORDED_RECEIPT",
      manualSubmissions: [{ snapshotId: request.approvedSnapshotId }],
    });
    expect(await db.outboundEmail.count({ where: { removalRequestId: id } })).toBe(0);
  } finally {
    try {
      if (activatedId)
        await db.broker.update({
          where: { id: activatedId },
          data: { isActive: false },
        });
    } finally {
      await db.$disconnect();
    }
  }
});
