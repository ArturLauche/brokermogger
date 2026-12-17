import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { importGermanyCatalogue } from "../prisma/catalogue/germany";
import { accountEmailIndex } from "../lib/security/accountEmail";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import { fillProfile, resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

test("prepares and records a synthetic AZ Direct objection", async ({
  page,
  baseURL,
}) => {
  await exercisePostalPilot(page, baseURL, {
    slug: "az-direct",
    instruction: /AZ Direct accepts an ordinary letter/,
    destination: /33311 Gütersloh/,
  });
});

test("prepares and records a synthetic Deutsche Post Direkt objection", async ({
  page,
  baseURL,
}) => {
  await exercisePostalPilot(page, baseURL, {
    slug: "deutsche-post-direkt",
    instruction: /Mail already selected or prepared may still arrive/,
    destination: /53844 Troisdorf/,
  });
});

async function exercisePostalPilot(
  page: Page,
  baseURL: string | undefined,
  {
    slug,
    instruction,
    destination,
  }: { slug: string; instruction: RegExp; destination: RegExp }
) {
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort()
  );
  const db = new PrismaClient();
  const url = process.env.DATABASE_URL!;
  let activatedBrokerId: string | undefined;
  try {
    const importPlan = await importGermanyCatalogue(db, url);
    if (importPlan.status === "eligible")
      expect(await importGermanyCatalogue(db, url, importPlan)).toMatchObject({
        status: "applied",
      });
    const broker = await db.broker.findUniqueOrThrow({ where: { slug } });
    expect(broker).toMatchObject({ isActive: false, productionSendingEnabled: false });

    const email = `germany-pilot-${randomUUID()}@example.org`;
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
    const adminUrl = `/admin/brokers/${broker.id}`;
    await page.goto(adminUrl);
    await page.getByRole("radio", { name: "List in directory", exact: true }).check();
    activatedBrokerId = broker.id;
    await page.locator("#details").getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status")).toContainText("Broker sending is disabled");

    await page.goto(`/brokers/${broker.id}`);
    await expect(page.getByText(instruction)).toBeVisible();
    await page.getByRole("link", { name: "Check request options" }).click();
    await expect(
      page.getByRole("radio", { name: "suppression", exact: true })
    ).toBeChecked();
    await expect(page.getByRole("checkbox", { name: broker.legalName })).toBeChecked();
    const workflowUrl = page.url();
    const postalAddress = page.getByRole("checkbox", { name: /^Postal address/ });
    const generate = page.getByRole("button", { name: "Generate drafts" });
    const noDraft = () =>
      expect(db.removalRequest.count({ where: { userId: user.id } })).resolves.toBe(0);
    const addressRequired = "Select a current postal address.";
    const addressError = page.getByText(addressRequired, { exact: true });
    await expect(page.getByRole("button", { name: "Add postal address" })).toBeVisible();
    await expect(postalAddress).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: /^Email address/ })).toBeChecked();
    await expect(generate).toBeDisabled();
    await expect(addressError).toHaveText(addressRequired);
    await noDraft();

    await page
      .getByRole("group", { name: "Identifiers to include" })
      .getByRole("link", { name: "Vault", exact: true })
      .click();
    await page.getByRole("tab", { name: "Addresses" }).click();
    const address = "1 Fixture Street, 00000 Example Town, Germany";
    await page.getByLabel("Value (required)").fill(address);
    await page.getByRole("button", { name: "Add identifier", exact: true }).click();
    await expect(page).toHaveURL(/\/vault\?saved=address$/);
    await expect(page.getByRole("tab", { name: "Addresses" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(page.getByRole("heading", { name: "Saved addresses" })).toBeVisible();
    // Even an address marked primary in legacy data needs an explicit choice here.
    await db.profileIdentifier.updateMany({
      where: { type: "POSTAL_ADDRESS", profile: { ownerUserId: user.id } },
      data: { isPrimary: true },
    });

    await page.goto(workflowUrl);
    await expect(postalAddress).toBeVisible();
    await expect(postalAddress).not.toBeChecked();
    await expect(generate).toBeDisabled();
    await expect(addressError).toHaveText(addressRequired);
    await noDraft();

    await postalAddress.check();
    await page.getByRole("checkbox", { name: /^Email address/ }).uncheck();
    await generate.click();
    await expect(page).toHaveURL(/\/requests\/[a-z\d-]+\/review$/i);
    await page.getByRole("link", { name: "Return to request", exact: true }).click();
    await expect(page).toHaveURL(/\/requests\/[a-z\d-]+$/i);
    const id = new URL(page.url()).pathname.split("/").at(-1)!;
    await page.getByRole("link", { name: "Review", exact: true }).click();
    const objection =
      "I object under Article 21(2) GDPR to the use of the named person's personal data for postal direct marketing.";
    const preview = page.getByRole("region", { name: "Exact message" });
    await preview.getByText("Reveal the exact message (contains personal data)").click();
    const message = preview.getByText(objection);
    await expect(message).toBeVisible();
    await expect(message).toContainText(`Dear ${broker.legalName} privacy team`);
    await expect(message).toContainText("Alex Sample");
    await expect(message).toContainText(address);
    await expect(message).toContainText("If you reply by post");
    await expect(message).toContainText("Please stop using the data for that purpose.");
    await expect(message).not.toContainText(
      /erase|delete|forwarding|delivery guarantee/i
    );
    const body = await message.textContent();
    const subject = await preview
      .getByText(/^Subject: Objection to postal direct marketing/)
      .textContent();
    await expect(
      page.getByText("Manual review required", { exact: true }).first()
    ).toBeVisible();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Approve for manual submission" }).click();
    await expect(page.getByText(/Nothing has been submitted yet/i)).toBeVisible();
    await page.getByRole("link", { name: "Submit manually", exact: true }).click();
    await expect(page.getByText(/Print the approved message and post it/)).toBeVisible();
    await expect(page.getByText(destination)).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download approved text" }).click();
    expect(await readFile(await (await download).path(), "utf8")).toBe(
      `${subject}\n\n${body}\n`
    );

    const date = page.getByLabel("Submission date", { exact: true });
    await expect(date).toHaveValue("");
    await date.fill((await date.getAttribute("max"))!);
    await page
      .getByLabel(
        "I submitted this exact approved message myself, and these dates are accurate."
      )
      .check();
    await page.getByRole("button", { name: "Record submission", exact: true }).click();
    await expect(page).toHaveURL(/saved=submission/);
    await expect(
      page.getByText("Estimated response target", { exact: true })
    ).toBeVisible();

    const request = await db.removalRequest.findUniqueOrThrow({
      where: { id },
      include: {
        jurisdiction: true,
        legalRuleVersion: true,
        manualSubmissions: true,
        snapshots: { select: { id: true } },
      },
    });
    expect(request.snapshots).toEqual([{ id: request.approvedSnapshotId }]);
    expect(request).toMatchObject({
      channel: "POSTAL",
      requestType: "SUPPRESSION",
      status: "WAITING_FOR_BROKER",
      jurisdiction: { code: "DE", region: null },
      legalRuleVersion: {
        requiresLegalReview: true,
        escalationUrl: expect.stringContaining("Laender-node"),
      },
      deadlineBasis: "DISPATCH_ESTIMATE",
    });
    expect(request.manualSubmissions).toHaveLength(1);
    expect(await db.outboundEmail.count({ where: { removalRequestId: id } })).toBe(0);

    await page.goto(adminUrl);
    await page.getByRole("radio", { name: "Keep inactive", exact: true }).check();
    await page.locator("#details").getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status")).toContainText("Broker sending is disabled");
    await page.goto(`/requests/new?brokers=${broker.id}&type=SUPPRESSION`);
    await expect(page.getByRole("checkbox", { name: broker.legalName })).toHaveCount(0);
  } finally {
    try {
      if (activatedBrokerId)
        await db.broker.updateMany({
          where: { id: activatedBrokerId, isActive: true },
          data: { isActive: false },
        });
    } finally {
      await db.$disconnect();
    }
  }
}
