import { randomUUID } from "node:crypto";
import { requestReference } from "../lib/requests/rendering";
import { PrismaClient } from "./db";
import { accountEmailIndex } from "../lib/security/accountEmail";
import { seedJurisdictions } from "../prisma/seeds/jurisdictions";
import { seedLegalRules } from "../prisma/seeds/legalRules";
import { seedRequestTemplates } from "../prisma/seeds/templates";
import { expect, test } from "./fixtures";
import { fillProfile, resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

test("reaches older requests and retains broker choices across searches and pages", async ({
  page,
}) => {
  const marker = `Paged ${randomUUID().slice(0, 8)}`;
  const email = `pages-${randomUUID()}@example.org`;
  await signIn(page, email);
  await page.goto("/onboarding");
  await fillProfile(page, email, "Alex Pages");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  const db = new PrismaClient();
  let oldRequestId: string;
  const secondRequestId = randomUUID();
  const acknowledgementId = randomUUID();
  const relatedRequestId = randomUUID();
  try {
    await seedJurisdictions(db);
    await seedLegalRules(db);
    await seedRequestTemplates(db);
    const user = await db.user.findUniqueOrThrow({
      where: { emailBi: accountEmailIndex(email) },
    });
    const profile = await db.userProfile.findFirstOrThrow({
      where: { ownerUserId: user.id, kind: "SELF" },
    });
    const jurisdiction = await db.jurisdiction.findUniqueOrThrow({
      where: { code: "US-CA" },
    });
    const brokerIds = Array.from({ length: 32 }, () => randomUUID());
    await db.broker.createMany({
      data: brokerIds.map((id, index) => ({
        id,
        slug: `page-${id}`,
        legalName: `${marker} ${String(index).padStart(2, "0")}`,
        category: "PEOPLE_SEARCH",
        isDemoData: true,
        productionSendingEnabled: false,
      })),
    });
    await db.brokerContactMethod.createMany({
      data: brokerIds.map((brokerId) => ({
        brokerId,
        type: "EMAIL",
        value: "privacy@example.org",
        isPreferred: true,
      })),
    });
    await db.brokerJurisdictionCoverage.createMany({
      data: brokerIds.map((brokerId) => ({
        brokerId,
        jurisdictionId: jurisdiction.id,
        supportedRequestTypes: ["DELETION"],
      })),
    });
    const requests = Array.from({ length: 126 }, (_, index) => ({
      id: randomUUID(),
      userId: user.id,
      profileId: profile.id,
      brokerId: brokerIds[0]!,
      jurisdictionId: jurisdiction.id,
      requestType: "DELETION" as const,
      channel: "EMAIL" as const,
      status: "COMPLETED" as const,
      legalBasisText: "Synthetic paging fixture",
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
    }));
    oldRequestId = requests[0]!.id;
    await db.removalRequest.createMany({
      data: requests.map((row) => ({
        ...row,
        externalReference: requestReference(row.id),
      })),
    });
    const secondProfile = await db.userProfile.create({
      data: {
        ownerUserId: user.id,
        kind: "HOUSEHOLD_ADULT",
        displayName: "Other adult",
        consentStatus: "EXPLICIT_CONSENT_OBTAINED",
        countryCode: "US",
        region: "CA",
      },
    });
    await db.removalRequest.createMany({
      data: [secondRequestId, relatedRequestId].map((id) => ({
        ...requests[0]!,
        id,
        profileId: secondProfile.id,
        externalReference: requestReference(id),
      })),
    });
    await db.brokerResponse.create({
      data: {
        id: acknowledgementId,
        userId: user.id,
        receivedAt: new Date(),
        classification: "AUTO_ACKNOWLEDGEMENT",
        confirmedAt: new Date(),
        confirmedById: user.id,
        classificationRevision: 1,
      },
    });
    await db.brokerResponse.create({
      data: {
        userId: user.id,
        classification: "PARTIALLY_COMPLETED",
        confirmedAt: new Date(),
        confirmedById: user.id,
        classificationRevision: 1,
        receivedAt: new Date(),
        bodyPreview: "An imported preview without a clear request reference.",
      },
    });
    await db.evidenceFile.create({
      data: {
        userId: user.id,
        profileId: secondProfile.id,
        removalRequestId: secondRequestId,
        kind: "BROKER_RESPONSE",
        storageKey: randomUUID(),
        storageBackend: "local",
        contentType: "application/pdf",
        byteSize: 124,
        filenameMasked: "R***.pdf",
        checksumSha256: "b".repeat(64),
        expiresAt: new Date("2000-01-01"),
      },
    });
    await db.evidenceFile.create({
      data: {
        userId: user.id,
        profileId: profile.id,
        removalRequestId: oldRequestId,
        kind: "OTHER",
        storageKey: randomUUID(),
        storageBackend: "local",
        contentType: "application/pdf",
        byteSize: 100,
        checksumSha256: "a".repeat(64),
        expiresAt: new Date("2000-01-01"),
      },
    });
  } finally {
    await db.$disconnect();
  }

  await page.goto("/requests?status=COMPLETED");
  await expect(page.getByText(/126 matching requests/)).toBeVisible();
  await expect(page.getByRole("row")).toHaveCount(26);
  await page
    .getByRole("navigation", { name: "Request results pages" })
    .getByRole("link", { name: /Next page/ })
    .click();
  await expect
    .poll(() => new URL(page.url()).searchParams.get("status"))
    .toBe("COMPLETED");
  await expect
    .poll(() => Boolean(new URL(page.url()).searchParams.get("cursor")))
    .toBe(true);
  await page.getByLabel("Broker name or request reference").fill(oldRequestId);
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText(/1 matching request/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Open", exact: true })).toHaveAttribute(
    "href",
    `/requests/${oldRequestId}`
  );

  const printed = requestReference(oldRequestId);
  await page.getByLabel("Broker name or request reference").fill(printed.toLowerCase());
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect
    .poll(() => new URL(page.url()).searchParams.get("search"))
    .toBe(printed.toLowerCase());
  await expect(page.getByRole("link", { name: "Open", exact: true })).toHaveAttribute(
    "href",
    `/requests/${oldRequestId}`
  );
  await page.getByLabel("Broker name or request reference").fill("BM-no-match");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByRole("heading", { name: "No matching requests" })).toBeVisible();

  await page.goto("/requests/new?mode=practice");
  await page.getByLabel("Find a broker", { exact: true }).fill(marker);
  await page.getByRole("button", { name: "Search brokers" }).click();
  await expect(page.locator('input[name="brokerId"]')).toHaveCount(25);
  const first = page.locator('input[name="brokerId"]').first();
  const firstId = await first.getAttribute("value");
  await first.check();
  await page
    .getByRole("navigation", { name: "Broker choices pages" })
    .getByRole("link", { name: /Next page/ })
    .click();
  await expect
    .poll(() => Boolean(new URL(page.url()).searchParams.get("cursor")))
    .toBe(true);
  await expect(page.locator(`input[name="brokerId"][value="${firstId}"]`)).toBeChecked();
  await page.locator('input[name="brokerId"]:not(:checked)').first().check();
  await page
    .getByLabel("Find a broker", { exact: true })
    .fill("No such synthetic broker");
  await page.getByRole("button", { name: "Search brokers" }).click();
  await expect(page.getByRole("status")).toContainText("2 brokers selected");
  await expect(page.locator('input[name="brokerId"]')).toHaveCount(2);
  await expect(page.locator('input[name="brokerId"]:checked')).toHaveCount(2);
  await page.getByRole("button", { name: "Generate drafts" }).click();
  await expect(page).toHaveURL(/\/requests\?created=2/);

  await page.goto(`/evidence?requestId=${oldRequestId}`);
  await expect(page.getByLabel("Request (optional)", { exact: true })).toHaveValue(
    oldRequestId
  );
  await expect(
    page.getByText("Expired · download unavailable", { exact: true })
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Download", exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 900 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  ).toBe(true);

  await page.goto(`/evidence?requestId=${secondRequestId}`);
  const request = page.getByLabel("Request (optional)", { exact: true });
  await expect(request).toHaveValue(secondRequestId);
  await expect(page.getByText("R***.pdf", { exact: true })).toBeVisible();
  await expect(page.getByText("Expired · download unavailable")).toBeVisible();
  await expect(request.locator("option")).toHaveCount(3);
  await expect(request.locator(`option[value="${oldRequestId}"]`)).toHaveCount(0);
  await expect(page.locator("#requestId-hint")).toContainText("Other adult");
  await request.selectOption(relatedRequestId);
  await expect(page.locator("#requestId-hint")).toContainText(
    requestReference(relatedRequestId)
  );
  await page.getByLabel("Find a request by broker name or reference").fill(printed);
  await page.getByRole("button", { name: "Find requests" }).click();
  await expect(page.getByText(/0 matching requests/)).toBeVisible();
  await expect(request).toHaveValue(secondRequestId);
  await expect(request.locator("option")).toHaveCount(2);
  const stale = await page.context().newPage();
  try {
    await stale.goto(`/evidence?requestId=${secondRequestId}`);
    for (const tab of [stale, page]) {
      await tab.getByRole("button", { name: "Delete", exact: true }).click();
      await expect(
        tab.getByRole("alertdialog", { name: "Delete this file?" })
      ).toBeVisible();
    }
    for (const tab of [page, stale]) {
      await tab
        .getByRole("alertdialog")
        .getByRole("button", { name: "Delete", exact: true })
        .click();
      await expect(tab).toHaveURL(tab === page ? /removed=1/ : /error=delete/);
      expect(new URL(tab.url()).searchParams.get("requestId")).toBe(secondRequestId);
      await expect(tab.getByLabel("Request (optional)", { exact: true })).toHaveValue(
        secondRequestId
      );
      await expect(tab.locator("#requestId-hint")).toContainText("Other adult");
    }
  } finally {
    await stale.close();
  }
  await page.goto("/evidence");
  await expect(page.getByText("R***.pdf", { exact: true })).toHaveCount(0);
  await expect(request.locator(`option[value="${secondRequestId}"]`)).toHaveCount(0);

  await page.goto(`/responses/${acknowledgementId}`);
  await expect(page.getByRole("button", { name: "Assign to request" })).toBeVisible();
  await expect(page.getByText(/Assigning this confirmed reply pauses/)).toHaveCount(0);
  await page.goto("/responses");
  await page.getByRole("link", { name: "Unmatched replies" }).click();
  await expect(page).toHaveURL(/filter=unmatched/);
  await page
    .getByRole("row")
    .filter({ hasText: "Part of the request completed" })
    .getByRole("link", { name: /Match reply from/ })
    .click();
  await expect(page.getByText(/Assigning this confirmed reply pauses/)).toBeVisible();
  const search = page.getByLabel("Search your requests", { exact: true });
  await search.fill("BM-missing");
  await search.press("Enter");
  await expect(page.getByRole("button", { name: "Assign to request" })).toBeDisabled();
  await expect(page.locator("#requestId-hint")).toContainText("No matching requests.");
  await search.fill(requestReference(secondRequestId));
  await search.press("Enter");
  const assignment = page.getByLabel("Your request", { exact: true });
  await assignment.selectOption(secondRequestId);
  await expect(page.locator("#requestId-hint")).toContainText("Other adult");
  await page.getByRole("button", { name: "Assign to request" }).click();
  await expect(page).toHaveURL(/saved=matched/);
  await expect(
    page.getByRole("link", { name: "Open request", exact: true })
  ).toHaveAttribute("href", `/requests/${secondRequestId}`);
  await page.getByLabel("What does this reply say?").selectOption("CONFIRMED_COMPLETED");
  await expect(page.getByLabel(/Apply the outcome and keep Completed/)).toBeDisabled();
  await expect(page.getByText(/Only a short preview was kept/)).toBeVisible();
});
