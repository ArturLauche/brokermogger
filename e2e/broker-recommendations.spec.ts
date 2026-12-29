import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { accountEmailIndex } from "../lib/security/accountEmail";
import type { RequestType } from "@prisma/client";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import {
  fillProfile,
  readMailLink,
  resetBrowserAuthenticationLimit,
  signIn,
} from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

async function syntheticCaliforniaRoutes(db: PrismaClient, fixture: string) {
  const reviewedAt = new Date(Date.now() - 86_400_000);
  const sourceUrl = "https://example.org/synthetic-source";

  const california = await db.jurisdiction.findUniqueOrThrow({
    where: { code: "US-CA" },
  });
  const createBroker = (name: string, types: RequestType[], isDemoData = false) =>
    db.broker.create({
      data: {
        slug: `deep-link-${fixture}-${name}`,
        legalName: `Synthetic ${name} ${fixture.slice(0, 8)}`,
        category: "PEOPLE_SEARCH",
        isDemoData,
        productionSendingEnabled: false,
        verificationStatus: "REQUEST_METHOD_VERIFIED",
        sourceUrl,
        lastVerifiedAt: reviewedAt,
        contactMethods: {
          create: {
            type: "WEB_FORM",
            value: "https://example.org/synthetic-form",
            isVerified: true,
            verifiedAt: reviewedAt,
            sourceUrl,
            verificationNote: "Synthetic manual route reviewed for the browser test.",
          },
        },
        jurisdictionCoverage: {
          create: {
            jurisdictionId: california.id,
            coverageType: "STATUTORY",
            supportedRequestTypes: types,
          },
        },
      },
    });

  return createBroker;
}

test("checks routes before identity, resumes the goal and rechecks recipients and quota without losing the batch", async ({
  page,
  baseURL,
}) => {
  const db = new PrismaClient();
  const fixture = randomUUID();
  const email = `first-${fixture}@example.org`;
  try {
    const create = await syntheticCaliforniaRoutes(db, fixture);
    const a = await create("First", ["OPT_OUT"]);
    const b = await create("Second", ["OPT_OUT"]);
    const external: string[] = [];
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(baseURL!).origin) return route.continue();
      external.push(url.origin);
      return route.abort();
    });
    await page.setViewportSize({ width: 320, height: 780 });
    await page.goto("/");
    await page
      .getByRole("link", { name: "Check request options", exact: true })
      .press("Enter");
    await expect(page).toHaveURL(/\/availability$/);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await expect(
      page.getByRole("option", { name: "Ask for data suppression" })
    ).toHaveAttribute("value", "SUPPRESSION");
    await page.getByLabel("I want to").selectOption("OPT_OUT");
    await page
      .getByLabel("Country, US state, or Canadian province")
      .selectOption("US-CA");
    await page.getByRole("button", { name: "Check availability" }).press("Enter");
    await expect(page.getByRole("status")).toContainText("reviewed routes available");
    await expect(page.getByRole("list", { name: "Reviewed routes" })).toBeVisible();
    await expect(page.locator("input[type=email]")).toHaveCount(0);
    const filter = page.getByLabel("Find your region");
    const area = page.getByLabel("Country, US state, or Canadian province");
    await filter.fill("Québec");
    await expect(area).toHaveValue("");
    await expect(page.getByRole("status")).toBeEmpty();
    await expect(area.locator('option[value="CA-QC"]')).toHaveCount(1);
    await filter.clear();
    await expect(area).toHaveValue("");
    await area.selectOption("US-CA");
    expect(new URL(page.url()).search).toBe("");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBeLessThanOrEqual(320);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations).toEqual([]);
    await page.getByLabel("I want to").selectOption("ACCESS");
    await expect(page.getByRole("link", { name: "Continue with this goal" })).toHaveCount(
      0
    );
    await page.getByLabel("I want to").selectOption("OPT_OUT");
    await page.getByRole("link", { name: "Continue with this goal" }).press("Enter");
    await expect(page).toHaveURL(/\/login\?next=/);
    expect(new URL(page.url()).searchParams.get("next")).toBe("/onboarding?type=OPT_OUT");
    await page.getByLabel("Your email address").fill(email);
    await page.getByRole("button", { name: "Send me a sign in link" }).press("Enter");
    await expect(page).toHaveURL(/\/login\/check-email/);
    await page.goto(await readMailLink(email, "/api/auth/callback/"));
    await expect(page).toHaveURL(/\/onboarding\?type=OPT_OUT/);
    await fillProfile(page, email, "Synthetic requester");
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page).toHaveURL(/\/requests\/new\?type=OPT_OUT/);
    await expect(page.getByRole("radio", { name: "opt out", exact: true })).toBeChecked();
    await expect(page.getByRole("status")).toContainText("0 brokers selected.");
    await page.getByLabel("Find a broker").fill(fixture.slice(0, 8));
    await page.getByLabel("Find a broker").press("Enter");
    await expect(page).toHaveURL(/search=/);
    const first = page.getByRole("checkbox", { name: a.legalName, exact: true });
    const second = page.getByRole("checkbox", { name: b.legalName, exact: true });
    await first.press("Space");
    await second.press("Space");
    await expect(page.getByRole("status")).toContainText("2 brokers selected.");
    const user = await db.user.findUniqueOrThrow({
      where: { emailBi: accountEmailIndex(email) },
    });
    const generate = page.getByRole("button", { name: "Generate drafts" });
    const refresh = page.getByRole("button", { name: "Refresh limits and routes" });
    const created = () => db.removalRequest.findMany({ where: { userId: user.id } });
    await db.userQuota.upsert({
      where: { userId: user.id },
      create: { userId: user.id, requestsPerDay: 1 },
      update: { requestsPerDay: 1 },
    });
    await generate.click();
    await expect(
      page.getByText("Select at most 1. Your selections are still here.")
    ).toBeVisible();
    await expect(generate).toBeDisabled();
    await expect(first).toBeChecked();
    await expect(second).toBeChecked();
    expect(await created()).toHaveLength(0);
    await db.userQuota.update({
      where: { userId: user.id },
      data: { requestsPerDay: 3 },
    });
    await refresh.click();
    await expect(generate).toBeEnabled();
    await db.brokerContactMethod.updateMany({
      where: { brokerId: b.id },
      data: { value: "https://example.org/revised-synthetic-form" },
    });
    await generate.click();
    await expect(page.getByText(/A selected route or recipient changed/)).toBeVisible();
    expect(await created()).toHaveLength(0);
    await refresh.click();
    await expect(second).not.toBeChecked();
    await expect(first).toBeChecked();
    await second.press("Space");
    await generate.click();
    await expect(page).toHaveURL(/\/requests\?created=2/);
    const rows = await created();
    expect(rows).toHaveLength(2);
    for (const row of rows)
      expect(row).toMatchObject({
        approvedAt: null,
        sentAt: null,
        requestType: "OPT_OUT",
      });
    expect(
      await db.outboundEmail.count({
        where: { removalRequestId: { in: rows.map((row) => row.id) } },
      })
    ).toBe(0);
    await page.goto("/dashboard");
    await page.getByRole("link", { name: "All open tasks", exact: true }).click();
    await expect(page).toHaveURL(/\/requests\?status=attention/);
    await expect(page.getByLabel("Status", { exact: true })).toHaveValue("attention");
    await expect(
      page.getByRole("link", { name: a.legalName, exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: b.legalName, exact: true })
    ).toBeVisible();
    expect(external).toEqual([]);
  } finally {
    await db.$disconnect();
  }
});

test("keeps explicit recipient edits across directory refresh, reordering and search", async ({
  page,
}) => {
  const db = new PrismaClient();
  const fixture = randomUUID();
  const search = fixture.slice(0, 8);
  const email = `refresh-${fixture}@example.org`;
  try {
    const create = await syntheticCaliforniaRoutes(db, fixture);
    const a = await create("Alpha", ["OPT_OUT"]);
    const b = await create("Bravo", ["OPT_OUT"]);
    const c = await create("Charlie", ["OPT_OUT"]);
    await signIn(page, email);
    await page.goto("/onboarding");
    await fillProfile(page, email, "Synthetic requester");
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(
      `/requests/new?type=OPT_OUT&search=${search}&brokers=${a.id},${b.id}`
    );
    const checkbox = (name: string) => page.getByRole("checkbox", { name, exact: true });
    const alpha = checkbox(a.legalName);
    const bravo = checkbox(b.legalName);
    const charlie = checkbox(c.legalName);
    const find = page.getByLabel("Find a broker");
    const refresh = page.getByRole("button", { name: "Refresh limits and routes" });
    const checked = () =>
      page
        .locator("input[name=brokerId]:checked")
        .evaluateAll((boxes) => boxes.map((box) => (box as HTMLInputElement).value));
    const revisions = () =>
      page
        .locator("input[name=routeRevision]")
        .evaluateAll((inputs) =>
          inputs.map((input) => (input as HTMLInputElement).value)
        );
    const detail = page.locator("input[name=identifierId]").first();
    await expect(alpha).toBeChecked();
    await expect(bravo).toBeChecked();
    await alpha.press("Space");
    await charlie.press("Space");
    await detail.uncheck();
    await find.fill("unfinished edit");
    const chosen = await checked();
    const previous = (await revisions())[chosen.indexOf(c.id)]!;
    await db.broker.update({ where: { id: b.id }, data: { isActive: false } });
    await db.brokerContactMethod.updateMany({
      where: { brokerId: a.id },
      data: { value: "https://example.org/new-alpha" },
    });
    await refresh.press("Enter");
    await expect(bravo).toHaveCount(0);
    await expect(refresh).toBeEnabled();
    await expect(alpha).not.toBeChecked();
    await expect(charlie).toBeChecked();
    await expect(detail).not.toBeChecked();
    await expect(find).toHaveValue("unfinished edit");
    expect(await checked()).toEqual([c.id]);
    expect(await revisions()).toEqual([previous]);

    // A formerly preselected broker reappears ahead of the checked result.
    await db.broker.update({ where: { id: b.id }, data: { isActive: true } });
    await refresh.click();
    await expect(bravo).not.toBeChecked();
    expect(await checked()).toEqual([c.id]);
    expect(await revisions()).toEqual([previous]);
    await charlie.press("Space");
    await db.broker.update({ where: { id: a.id }, data: { isActive: false } });
    await refresh.click();
    await expect(alpha).toHaveCount(0);
    await expect(refresh).toBeEnabled();
    await expect(bravo).not.toBeChecked();
    expect(await checked()).toEqual([]);
    expect(await revisions()).toEqual([]);

    // A search writes the edited selection into the URL. It must not accept
    // a replacement recipient that appeared since the checkmark was made.
    await charlie.press("Space");
    await db.brokerContactMethod.updateMany({
      where: { brokerId: c.id },
      data: { value: "https://example.org/new-charlie" },
    });
    await find.fill(search);
    await find.press("Enter");
    await expect(page).toHaveURL(new RegExp(`brokers=${c.id}`));
    await expect(charlie).not.toBeChecked();
    await expect(detail).not.toBeChecked();
    expect(await revisions()).toEqual([]);
    await charlie.press("Space");
    expect(await checked()).toEqual([c.id]);
    expect(await revisions()).not.toContain(previous);
    await detail.check();
    await page.getByRole("button", { name: "Generate drafts" }).press("Enter");
    await expect(page).toHaveURL(/\/review$/);
    expect(
      await db.removalRequest.findMany({
        where: { brokerId: { in: [a.id, b.id, c.id] } },
        select: { brokerId: true, approvedAt: true, sentAt: true },
      })
    ).toEqual([{ brokerId: c.id, approvedAt: null, sentAt: null }]);
  } finally {
    await db.broker.updateMany({
      where: { slug: { startsWith: `deep-link-${fixture}-` } },
      data: { isActive: false },
    });
    await db.$disconnect();
  }
});

test("uses eligible request types for broker detail links and legacy bookmarks", async ({
  page,
}) => {
  const db = new PrismaClient();
  const fixture = randomUUID();
  let optOut;
  let ambiguous;
  let demo;
  try {
    const createBroker = await syntheticCaliforniaRoutes(db, fixture);
    [optOut, ambiguous, demo] = await Promise.all([
      createBroker("opt-out", ["OPT_OUT"]),
      createBroker("multi-type", ["ACCESS", "OPT_OUT"]),
      createBroker("demo", ["OPT_OUT"], true),
    ]);
  } finally {
    await db.$disconnect();
  }

  const email = `deep-link-${fixture}@example.org`;
  await signIn(page, email);
  await page.goto("/onboarding");
  await fillProfile(page, email, "Synthetic California requester");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.getByRole("link", { name: "Start a new request" }).click();
  const deletion = page.getByRole("radio", { name: "Deletion / erasure", exact: true });
  const optOutType = page.getByRole("radio", { name: "opt out", exact: true });
  const linkedBroker = page.getByRole("checkbox", {
    name: optOut.legalName,
    exact: true,
  });
  // A fresh start suggests an available reviewed route.
  const suggested = page.getByRole("radio", { checked: true });
  await expect(suggested).toHaveCount(1);
  await expect(page.locator("input[name=brokerId]").first()).toBeVisible();
  await expect(page.getByRole("status")).toContainText("0 brokers selected.");

  const bookmark = `/requests/new?brokers=${optOut.id}`;
  await test.step("broker details link", async () => {
    await page.goto(`/brokers/${optOut.id}`);
    await page.getByRole("link", { name: "Check request options" }).click();
    await expect(page).toHaveURL(/\/requests\/new\?brokers=/);
    await expect(optOutType).toBeChecked();
    await expect(linkedBroker).toBeChecked();
  });
  await test.step("legacy bookmark without a type", async () => {
    await page.goto(bookmark);
    await expect(optOutType).toBeChecked();
    await expect(linkedBroker).toBeChecked();
  });
  await expect(page.getByRole("status")).toContainText("was set to opt out");
  await expect(linkedBroker).toHaveAccessibleDescription(
    "Manual option — you submit it yourself"
  );
  await expect(page.getByRole("button", { name: "Generate drafts" })).toBeEnabled();

  await page.goto(`${bookmark}&type=DELETION`);
  await expect(deletion).toBeChecked();
  await expect(linkedBroker).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("no longer available");
  await expect(page.getByRole("button", { name: "Generate drafts" })).toBeDisabled();

  await page.goto(`${bookmark},${ambiguous.id}`);
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("0 brokers selected.");
  await page.goto(`/requests/new?brokers=${ambiguous.id}`);
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("0 brokers selected.");
  await page.getByRole("link", { name: "opt out", exact: true }).click();
  await expect(optOutType).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: ambiguous.legalName, exact: true })
  ).toBeChecked();

  await page.goto(`/requests/new?brokers=${demo.id}`);
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("0 brokers selected.");
  await page.goto(`/brokers/${demo.id}`);
  await page.getByRole("link", { name: "Practise with a draft" }).click();
  await expect(optOutType).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: `${demo.legalName} (demo)`, exact: true })
  ).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: optOut.legalName, exact: true })
  ).toHaveCount(0);
});

test("recommends only compatible routes and reconciles selections across request and residence changes", async ({
  page,
}) => {
  test.slow(true, "Seeds over 300 brokers and checks pagination in two jurisdictions.");
  const marker = `Synthetic choice ${randomUUID().slice(0, 8)}`;
  const db = new PrismaClient();
  const [germany, california] = await Promise.all(
    ["DE", "US-CA"].map((code) => db.jurisdiction.findUniqueOrThrow({ where: { code } }))
  );
  const recent = new Date(Date.now() - 86_400_000);
  const old = new Date(Date.now() - 100 * 86_400_000);
  const sourceUrl = "https://example.org/synthetic-source";

  function broker(
    name: string,
    jurisdictionId: string,
    types: RequestType[],
    options: {
      demo?: boolean;
      unverified?: boolean;
      inactive?: boolean;
      preferredEmail?: boolean;
      old?: boolean;
    } = {}
  ) {
    const verified = !options.unverified;
    return db.broker.create({
      data: {
        slug: `choice-${randomUUID()}`,
        legalName: `${marker} ${name}`,
        category: "PEOPLE_SEARCH",
        isActive: !options.inactive,
        isDemoData: options.demo ?? false,
        productionSendingEnabled: options.preferredEmail ?? false,
        verificationStatus: verified ? "REQUEST_METHOD_VERIFIED" : "SOURCE_FOUND",
        sourceUrl,
        createdAt: options.old ? old : recent,
        lastVerifiedAt: recent,
        contactMethods: {
          create: {
            type: "WEB_FORM",
            value: "https://example.org/synthetic-form",
            isVerified: true,
            verifiedAt: options.old ? old : recent,
            sourceUrl,
            verificationNote: "Synthetic source review for the browser test.",
          },
        },
        jurisdictionCoverage: {
          create: {
            jurisdictionId,
            coverageType: "STATUTORY",
            supportedRequestTypes: types,
          },
        },
      },
    });
  }

  try {
    const deletion = await broker("German deletion", germany!.id, ["DELETION"], {
      old: true,
    });
    const access = await broker("German access", germany!.id, ["ACCESS"]);
    const local = await broker("California deletion", california!.id, ["DELETION"]);
    const demo = await broker("Fictional practice", germany!.id, ["DELETION"], {
      demo: true,
    });
    const inactive = await broker("Inactive", germany!.id, ["DELETION"], {
      inactive: true,
    });
    const unverified = await broker("Unverified", germany!.id, ["DELETION"], {
      unverified: true,
    });
    const emailRoute = await broker("Preferred email", germany!.id, ["DELETION"], {
      preferredEmail: true,
    });
    await db.brokerContactMethod.create({
      data: {
        brokerId: emailRoute.id,
        type: "EMAIL",
        value: "synthetic@example.org",
        isVerified: true,
        isPreferred: true,
        verifiedAt: recent,
        sourceUrl,
        verificationNote: "Synthetic email review for the browser test.",
      },
    });
    for (let index = 0; index < 31; index++)
      await broker(`New fictional ${index}`, germany!.id, ["DELETION"], { demo: true });
    for (let index = 0; index < 25; index++)
      await broker(`German page ${index}`, germany!.id, ["DELETION"]);

    const scanSlug = `scan-${randomUUID()}`;
    const incompatibleIds = Array.from({ length: 301 }, () => randomUUID());
    await db.broker.update({
      where: { id: deletion.id },
      data: { slug: `${scanSlug}-eligible` },
    });
    await db.broker.createMany({
      data: incompatibleIds.map((id) => ({
        id,
        slug: `${scanSlug}-${id}`,
        legalName: "Synthetic broker with a channel mismatch",
        category: "PEOPLE_SEARCH",
        isDemoData: false,
        verificationStatus: "REQUEST_METHOD_VERIFIED",
        sourceUrl,
        createdAt: recent,
        lastVerifiedAt: recent,
      })),
    });
    await db.brokerJurisdictionCoverage.createMany({
      data: incompatibleIds.map((brokerId) => ({
        brokerId,
        jurisdictionId: germany!.id,
        coverageType: "STATUTORY",
        supportedRequestTypes: ["DELETION"],
      })),
    });
    await db.brokerContactMethod.createMany({
      data: incompatibleIds.map((brokerId) => ({
        brokerId,
        type: "DROP_PLATFORM",
        value: "https://example.org/synthetic-platform",
        isVerified: true,
        verifiedAt: recent,
        sourceUrl,
        verificationNote: "Synthetic contact with a channel outside this legal pack.",
      })),
    });

    const email = `choices-${randomUUID()}@example.org`;
    await signIn(page, email);
    await page.goto("/onboarding");
    await fillProfile(page, email, "Synthetic requester");
    await page.getByLabel("Country of residence").selectOption("DE");
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto("/onboarding?type=DELETION&mode=practice");
    const practiceWays = page.getByRole("region", { name: "Ways you can use" });
    await expect(practiceWays).toContainText("practice routes");
    await expect(practiceWays).not.toContainText("reviewed routes");
    await practiceWays.getByRole("link", { name: "Ask for deletion" }).click();
    await expect(page).toHaveURL(/\/requests\/new\?type=DELETION&mode=practice/);
    await expect(page.getByRole("region", { name: "Ways you can use" })).toContainText(
      "practice routes"
    );

    await page.goto("/brokers");
    const search = page.getByLabel("Broker, brand, or domain", { exact: true });
    await search.fill(marker);
    await search.press("Enter");
    const table = page.getByRole("table");
    await expect(table.getByRole("row")).toHaveCount(26);
    for (const row of [access, local, demo, inactive, unverified, emailRoute])
      await expect(
        table.getByRole("link", { name: row.legalName, exact: true })
      ).toHaveCount(0);
    await page.getByRole("link", { name: "Next page of broker results" }).click();
    await expect(table.getByRole("row")).toHaveCount(2);
    await expect(table).toContainText("Manual option — you submit it yourself");
    await expect(table).toContainText("Source needs a fresh check");
    await expect(table).toContainText("Email sending off for this broker");
    await page.goBack();
    await expect(search).toHaveValue(marker);
    await expect(table.getByRole("row")).toHaveCount(26);
    await page.goForward();
    await expect(table.getByRole("row")).toHaveCount(2);
    await table
      .getByRole("link", { name: `Prepare a request for ${deletion.legalName}` })
      .click();

    await expect(page.getByRole("checkbox", { name: deletion.legalName })).toBeChecked();
    await expect(
      page.getByText(
        /Manual option — you submit it yourself · Source needs a fresh check/
      )
    ).toHaveCount(1);
    await page.goto(`/requests/new?type=BOGUS&brokers=${deletion.id}`);
    await expect(page.getByRole("checkbox", { name: deletion.legalName })).toHaveCount(0);
    await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Generate drafts" })).toBeDisabled();
    await expect(page.getByRole("status")).toContainText(
      "request type in that link was not recognised"
    );
    await page.getByRole("radio", { name: "access", exact: true }).focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("checkbox", { name: access.legalName })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: deletion.legalName })).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText("0 brokers selected.");
    await expect(page.getByRole("button", { name: "Generate drafts" })).toBeDisabled();

    await page.goto(
      `/requests/new?type=DELETION&brokers=${local.id},${demo.id},${emailRoute.id}`
    );
    await expect(page.getByRole("status")).toContainText("0 brokers selected");
    await expect(page.getByRole("status")).toContainText("no longer available");
    await page.getByLabel("Find a broker").fill("Preferred email");
    await page.getByLabel("Find a broker").press("Enter");
    await expect(
      page.getByText(/No broker matches this search with a usable contact method/)
    ).toBeVisible();
    await page.getByRole("link", { name: "Practise with fictional brokers" }).click();
    await expect(
      page.getByRole("link", { name: "Back to recommended brokers" })
    ).toBeVisible();
    await page.getByLabel("Find a broker").fill(demo.legalName);
    await page.getByLabel("Find a broker").press("Enter");
    await expect(
      page.getByRole("checkbox", { name: `${demo.legalName} (demo)`, exact: true })
    ).toBeVisible();

    await page.goto(`/brokers?search=${scanSlug}`);
    await expect(
      page.getByRole("heading", { name: "No recommendations on this page" })
    ).toBeVisible();
    await page.getByRole("link", { name: "Next page of broker results" }).click();
    await expect(
      table.getByRole("link", { name: deletion.legalName, exact: true })
    ).toBeVisible();
    await page.goto(`/requests/new?search=${scanSlug}`);
    await expect(
      page.getByText(/No matching brokers on this page\. Go to the next page to see more/)
    ).toBeVisible();
    await page.getByRole("link", { name: "Next page of broker choices" }).click();
    await expect(page.getByRole("checkbox", { name: deletion.legalName })).toBeVisible();

    await page.goto(`/requests/new?type=DELETION&brokers=${deletion.id}`);
    await page.getByRole("button", { name: "Generate drafts" }).click();
    await expect(page).toHaveURL(/\/requests\/[a-z\d-]+\/review$/i);
    const draft = await db.removalRequest.findFirstOrThrow({
      where: { brokerId: deletion.id },
    });
    expect(new URL(page.url()).pathname).toBe(`/requests/${draft.id}/review`);
    expect(draft).toMatchObject({ channel: "WEB_FORM", approvedAt: null, sentAt: null });
    expect(await db.outboundEmail.count({ where: { removalRequestId: draft.id } })).toBe(
      0
    );

    await page.goto(`/vault/profiles/${draft.profileId}/edit`);
    await page.getByRole("button", { name: "Reveal to edit" }).press("Enter");
    await page.getByLabel("Country of residence").selectOption("US");
    await page.getByLabel("State or District of Columbia").selectOption("CA");
    await page
      .getByLabel("This person lives in the selected country and state or region.")
      .check();
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page).toHaveURL(/saved=profile/);
    await page.goto(`/requests/new?type=DELETION&brokers=${deletion.id}`);
    await expect(page.getByRole("checkbox", { name: local.legalName })).toBeVisible();
    await expect(page.getByRole("status")).toContainText("no longer available");
    await page.goto(`/brokers?search=${encodeURIComponent(marker)}`);
    await expect(table.getByRole("row")).toHaveCount(2);
    await expect(
      table.getByRole("link", { name: local.legalName, exact: true })
    ).toBeVisible();
    await page.getByLabel("Request type", { exact: true }).selectOption("ACCESS");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(
      page.getByRole("heading", { name: "No recommended brokers" })
    ).toBeVisible();
    await page.getByRole("link", { name: "Browse all entries for review" }).click();
    await expect(table.getByRole("row")).toHaveCount(26);
    await search.fill(demo.legalName);
    await search.press("Enter");
    await expect(
      table.getByRole("link", { name: demo.legalName, exact: true })
    ).toBeVisible();
    await expect(table.getByText("Demo", { exact: true })).toBeVisible();
    await expect(table.getByRole("link", { name: /Prepare a request/ })).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});
