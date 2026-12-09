import { randomUUID } from "node:crypto";
import type { RequestType } from "@prisma/client";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import { fillProfile, resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

test("uses eligible request types for broker detail links and legacy bookmarks", async ({
  page,
}) => {
  const db = new PrismaClient();
  const fixture = randomUUID();
  const reviewedAt = new Date(Date.now() - 86_400_000);
  const sourceUrl = "https://example.org/synthetic-source";
  let optOut;
  let ambiguous;
  let demo;
  try {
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
  await expect(deletion).toBeChecked();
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
  await expect(page.getByRole("status")).toContainText(
    "Some broker selections were cleared"
  );
  await expect(page.getByRole("button", { name: "Generate drafts" })).toBeDisabled();

  await page.goto(`${bookmark},${ambiguous.id}`);
  await expect(deletion).toBeChecked();
  await expect(page.getByRole("status")).toContainText("0 brokers selected.");
  await page.goto(`/requests/new?brokers=${ambiguous.id}`);
  await expect(deletion).toBeChecked();
  await expect(page.getByRole("status")).toContainText("0 brokers selected.");
  await page.getByRole("link", { name: "opt out", exact: true }).click();
  await expect(optOutType).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: ambiguous.legalName, exact: true })
  ).toBeChecked();

  await page.goto(`/requests/new?brokers=${demo.id}`);
  await expect(deletion).toBeChecked();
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

    await page.goto("/brokers");
    const search = page.getByLabel("Broker name", { exact: true });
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
    await expect(page.getByRole("checkbox", { name: deletion.legalName })).toBeChecked();
    await expect(page.getByRole("status")).toContainText(
      "request type in that link was not recognised"
    );
    await page.getByRole("radio", { name: "access", exact: true }).focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("checkbox", { name: access.legalName })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: deletion.legalName })).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText(
      "Some broker selections were cleared"
    );
    await expect(page.getByRole("button", { name: "Generate drafts" })).toBeDisabled();

    await page.goto(
      `/requests/new?type=DELETION&brokers=${local.id},${demo.id},${emailRoute.id}`
    );
    await expect(page.getByRole("status")).toContainText("0 brokers selected");
    await expect(page.getByRole("status")).toContainText(
      "Some broker selections were cleared"
    );
    await page.getByLabel("Find a broker").fill("Preferred email");
    await page.getByLabel("Find a broker").press("Enter");
    await expect(
      page.getByText(/No broker matches this search with a usable contact method/)
    ).toBeVisible();
    await page.getByRole("link", { name: "Practise with fictional brokers" }).click();
    await expect(
      page.getByRole("link", { name: "Return to recommendations" })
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
      page.getByText(/Continue to the next page to check more entries/)
    ).toBeVisible();
    await page.getByRole("link", { name: "Next page of broker choices" }).click();
    await expect(page.getByRole("checkbox", { name: deletion.legalName })).toBeVisible();

    await page.goto(`/requests/new?type=DELETION&brokers=${deletion.id}`);
    await page.getByRole("button", { name: "Generate drafts" }).click();
    await expect(page).toHaveURL(/\/requests\?created=1/);
    const draft = await db.removalRequest.findFirstOrThrow({
      where: { brokerId: deletion.id },
    });
    expect(draft).toMatchObject({ channel: "WEB_FORM", approvedAt: null, sentAt: null });
    expect(await db.outboundEmail.count({ where: { removalRequestId: draft.id } })).toBe(
      0
    );

    await page.goto(`/vault/profiles/${draft.profileId}/edit`);
    await page.getByLabel("Country of residence").selectOption("US");
    await page.getByLabel("State or District of Columbia").selectOption("CA");
    await page
      .getByLabel("This person lives in the selected country and state or region.")
      .check();
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page).toHaveURL(/saved=profile/);
    await page.goto(`/requests/new?type=DELETION&brokers=${deletion.id}`);
    await expect(page.getByRole("checkbox", { name: local.legalName })).toBeVisible();
    await expect(page.getByRole("status")).toContainText(
      "Some broker selections were cleared"
    );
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
