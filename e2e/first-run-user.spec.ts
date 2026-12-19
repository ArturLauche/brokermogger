/**
 * First-run user journeys (AC-B1/B2/B3) after the reviewed catalogue is
 * installed: German postal path without any email-delivery suggestion,
 * manual California opt-out, and the negative case for an unsupported region.
 *
 * Written against the implemented contract (agents 2/3 landed in the same
 * checkout): the install engine writers, the /admin/setup UI and the shared
 * route negative states. Journey copy follows the proven patterns of
 * e2e/germany-pilot.spec.ts and e2e/liveramp-optout.spec.ts.
 *
 * Local helpers: e2e/helpers.ts fillProfile only supports US/CA and lies
 * outside this agent's file set, so this spec fills the same labelled fields
 * itself (fillSyntheticProfile) for DE and US-NY. helpers.ts was NOT
 * modified; signIn and resetBrowserAuthenticationLimit are imported unchanged.
 *
 * Identical synthetic profiles: every journey uses the same name ("Alex
 * Sample"), profile label and address fixture; only country/state differs, so
 * the three cases are comparable.
 *
 * Shared-state notes (one browser schema, workers: 1, alphabetical order):
 * - beforeAll seeds the production-safe subset (contract item 1) through the
 *   same idempotent writers the install engine reuses, so this file is
 *   independent of the admin spec's button click and safe to run standalone.
 * - B1 imports the germany catalogue pack idempotently and restores the
 *   broker's previous active flag in finally, because e2e/germany-pilot.spec.ts
 *   (runs after this file) asserts its target brokers are inactive at start.
 * - B3 uses the implemented negative states (components/common/route-negative-state.tsx):
 *   [data-testid="route-negative-state"] with a data-kind attribute, rendered
 *   in the "Ways you can use" section of /requests/new and of /onboarding.
 *   For a region with rules but no reviewed broker route the kind is
 *   "no-approved-route"; the browser gate also always shows
 *   "sending-disabled" because external sending is disabled.
 */
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";

import { accountEmailIndex } from "../lib/security/accountEmail";
import { importGermanyCatalogue } from "../prisma/catalogue/germany";
import { seedJurisdictions } from "../prisma/seeds/jurisdictions";
import { seedLegalRules } from "../prisma/seeds/legalRules";
import { seedRealBrokerDrafts } from "../prisma/seeds/realBrokers";
import { seedRequestTemplates } from "../prisma/seeds/templates";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import { resetBrowserAuthenticationLimit, signIn } from "./helpers";

const PROFILE_NAME = "Alex Sample";
const POSTAL_ADDRESS = "1 Fixture Street, 00000 Example Town, Germany";

test.beforeAll(async () => {
  await resetBrowserAuthenticationLimit();
  // Precondition "after catalogue installation": the production-safe subset
  // via the same idempotent writers the install engine reuses (contract
  // item 1). No demo brokers and no demo users are ever written here.
  const db = new PrismaClient();
  try {
    await seedJurisdictions(db);
    await seedLegalRules(db);
    await seedRequestTemplates(db);
    await seedRealBrokerDrafts(db);
  } finally {
    await db.$disconnect();
  }
});

/** Fill the onboarding profile fields for any country/state combination. */
async function fillSyntheticProfile(
  page: Page,
  { email, country, state }: { email: string; country: string; state?: string }
) {
  await page.getByLabel("Profile label").fill("Personal profile");
  await page.getByLabel("Full legal name").fill(PROFILE_NAME);
  await page.getByLabel("Profile contact email").fill(email);
  await page.getByLabel("Country of residence").selectOption(country);
  if (state) {
    await page.getByLabel("State or District of Columbia").selectOption(state);
  }
  await page
    .getByLabel("This person lives in the selected country and state or region.")
    .check();
}

async function finishOnboarding(page: Page) {
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

async function setInstanceAdmin(email: string) {
  const db = new PrismaClient();
  try {
    await db.user.update({
      where: { emailBi: accountEmailIndex(email) },
      data: { role: "INSTANCE_ADMIN" },
    });
  } finally {
    await db.$disconnect();
  }
}

/** Prove that nothing leaves the instance during the journey. */
async function blockExternalRequests(page: Page, baseURL: string | undefined) {
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort()
  );
}

test("B1: prepares a German postal request after catalogue installation without suggesting email delivery", async ({
  page,
  browser,
  baseURL,
}) => {
  await blockExternalRequests(page, baseURL);
  const db = new PrismaClient();
  const url = process.env.DATABASE_URL!;
  let brokerId: string | undefined;
  let wasActive = false;
  try {
    // German postal routes ship as a catalogue pack; import idempotently (a
    // no-op when the pack was already applied).
    const plan = await importGermanyCatalogue(db, url);
    if (plan.status === "eligible") {
      expect(await importGermanyCatalogue(db, url, plan)).toMatchObject({
        status: "applied",
      });
    }
    const broker = await db.broker.findUniqueOrThrow({ where: { slug: "az-direct" } });
    brokerId = broker.id;
    wasActive = broker.isActive;

    // Activate the reviewed route as an instance admin in a separate session;
    // the requesting user below stays a plain USER.
    const adminEmail = `first-run-postal-admin-${randomUUID()}@example.invalid`;
    const adminContext = await browser.newContext({ baseURL: baseURL! });
    try {
      const adminPage = await adminContext.newPage();
      await blockExternalRequests(adminPage, baseURL);
      await signIn(adminPage, adminEmail);
      await setInstanceAdmin(adminEmail);
      await adminPage.goto(`/admin/brokers/${broker.id}`);
      await adminPage
        .getByRole("radio", { name: "List in directory", exact: true })
        .check();
      await adminPage
        .locator("#details")
        .getByRole("button", { name: "Save changes" })
        .click();
      await expect(adminPage.getByRole("status")).toContainText(
        "Broker sending is disabled"
      );
    } finally {
      await adminContext.close();
    }

    const email = `first-run-postal-${randomUUID()}@example.org`;
    await signIn(page, email);
    await page.goto("/onboarding");
    await fillSyntheticProfile(page, { email, country: "DE" });
    await finishOnboarding(page);

    // Postal address identifier for matching and reply.
    await page.goto("/vault");
    await page.getByRole("tab", { name: "Addresses" }).click();
    await page.getByLabel("Value (required)").fill(POSTAL_ADDRESS);
    await page.getByRole("button", { name: "Add identifier", exact: true }).click();
    await expect(page).toHaveURL(/\/vault\?saved=address$/);

    await page.goto(`/brokers/${broker.id}`);
    await page.getByRole("link", { name: "Check request options" }).click();
    await expect(
      page.getByRole("radio", { name: "suppression", exact: true })
    ).toBeChecked();
    await expect(page.getByRole("checkbox", { name: broker.legalName })).toBeChecked();
    await page.getByRole("checkbox", { name: /^Postal address/ }).check();
    await page.getByRole("checkbox", { name: /^Email address/ }).uncheck();
    await page.getByRole("button", { name: "Generate drafts" }).click();
    await expect(page).toHaveURL(/\/requests\/[a-z\d-]+\/review$/i);
    await page.getByRole("link", { name: "Return to request", exact: true }).click();
    await expect(page).toHaveURL(/\/requests\/[a-z\d-]+$/i);
    const id = new URL(page.url()).pathname.split("/").at(-1)!;
    await page.getByRole("link", { name: "Review", exact: true }).click();

    // The letter is a postal objection; nothing offers or suggests email
    // delivery of the request.
    const preview = page.getByRole("region", { name: "Exact message" });
    await preview.getByText("Reveal the exact message (contains personal data)").click();
    await expect(preview.getByText(/If you reply by post/)).toBeVisible();
    await expect(preview).toContainText(PROFILE_NAME);
    await expect(preview).toContainText(POSTAL_ADDRESS);
    await expect(
      page.getByRole("button", { name: /approve and send|send now|send request/i })
    ).toHaveCount(0);

    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Approve for manual submission" }).click();
    await expect(page.getByText(/Nothing has been submitted yet/i)).toBeVisible();

    const request = await db.removalRequest.findUniqueOrThrow({
      where: { id },
      include: {
        jurisdiction: true,
        manualSubmissions: true,
        broker: { select: { slug: true } },
      },
    });
    expect(request).toMatchObject({
      channel: "POSTAL",
      requestType: "SUPPRESSION",
      jurisdiction: { code: "DE" },
      broker: { slug: "az-direct" },
    });
    expect(request.manualSubmissions).toHaveLength(0);
    expect(await db.outboundEmail.count({ where: { removalRequestId: id } })).toBe(0);
  } finally {
    // Restore the shared-suite precondition: germany-pilot.spec.ts runs after
    // this file and asserts its target brokers are inactive at start.
    if (brokerId) {
      await db.broker.update({ where: { id: brokerId }, data: { isActive: wasActive } });
    }
    await db.$disconnect();
  }
});

test("B2: prepares a manual California opt-out after the reviewed catalogue install without sending email", async ({
  page,
  baseURL,
}) => {
  await blockExternalRequests(page, baseURL);
  const db = new PrismaClient();
  try {
    const broker = await db.broker.findUniqueOrThrow({ where: { slug: "liveramp" } });
    const email = `first-run-optout-${randomUUID()}@example.org`;
    await signIn(page, email);
    await page.goto("/onboarding");
    await fillSyntheticProfile(page, { email, country: "US", state: "CA" });
    await finishOnboarding(page);

    await page.goto(`/brokers/${broker.id}`);
    await page.getByRole("link", { name: "Check request options" }).click();
    await expect(page.getByRole("radio", { name: /opt out/i })).toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: "LiveRamp", exact: true })
    ).toBeChecked();
    await page.getByRole("button", { name: "Generate drafts" }).click();
    await expect(page).toHaveURL(/\/requests\/[a-z\d-]+\/review$/i);
    await page.getByRole("link", { name: "Return to request", exact: true }).click();
    await expect(page).toHaveURL(/\/requests\/[a-z\d-]+$/i);
    const id = new URL(page.url()).pathname.split("/").at(-1)!;
    await page.getByRole("link", { name: "Review", exact: true }).click();

    await expect(
      page.getByText(/opt out of the sale or sharing of personal information/i).first()
    ).toBeVisible();
    await expect(page.getByText(/guaranteed removal/i)).toHaveCount(0);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Approve for manual submission" }).click();
    await expect(
      page.getByRole("heading", { name: "Ready for you to submit" })
    ).toBeVisible();
    await expect(page.getByText(/Nothing has been submitted yet/i)).toBeVisible();

    const request = await db.removalRequest.findUniqueOrThrow({
      where: { id },
      include: {
        broker: { select: { slug: true } },
        legalRuleVersion: { include: { legalRule: true } },
        manualSubmissions: true,
      },
    });
    expect(request.broker.slug).toBe("liveramp");
    expect(request.legalRuleVersion?.legalRule.key).toBe("ccpa-opt-out-sale-sharing");
    expect(request.manualSubmissions).toHaveLength(0);
    expect(await db.outboundEmail.count({ where: { removalRequestId: id } })).toBe(0);
  } finally {
    await db.$disconnect();
  }
});

test("B3: explains the missing route for an unsupported region and creates no request", async ({
  page,
  baseURL,
}) => {
  await blockExternalRequests(page, baseURL);
  const db = new PrismaClient();
  let deactivatedIds: string[] = [];
  try {
    // New York resolves to the US voluntary pack, which now has active reviewed
    // broker routes in the shipped catalogue. Pause those routes for the
    // duration of this negative-state check and restore them below.
    const usOther = await db.jurisdiction.findUniqueOrThrow({
      where: { code: "US-OTHER" },
    });
    const paused = await db.broker.findMany({
      where: {
        isActive: true,
        isDemoData: false,
        jurisdictionCoverage: {
          some: { jurisdictionId: usOther.id, isActive: true },
        },
      },
      select: { id: true },
    });
    deactivatedIds = paused.map((row) => row.id);
    if (deactivatedIds.length) {
      await db.broker.updateMany({
        where: { id: { in: deactivatedIds } },
        data: { isActive: false },
      });
    }

    const email = `first-run-no-route-${randomUUID()}@example.org`;
    await signIn(page, email);
    await page.goto("/onboarding");
    await fillSyntheticProfile(page, { email, country: "US", state: "NY" });
    await finishOnboarding(page);

    // The request composer explains the gap in the "Ways you can use"
    // section: no reviewed route for this region, and (browser gate) no
    // automatic sending.
    await page.goto("/requests/new");
    const noRoute = page.locator(
      '[data-testid="route-negative-state"][data-kind="no-approved-route"]'
    );
    await expect(noRoute).toBeVisible();
    await expect(noRoute).toContainText("No reviewed route for this request");
    await expect(noRoute).toContainText(/No broker on this instance currently combines/i);
    const sendingOff = page.locator(
      '[data-testid="route-negative-state"][data-kind="sending-disabled"]'
    );
    await expect(sendingOff).toBeVisible();
    await expect(sendingOff).toContainText("Automatic sending is switched off");

    // The same explanation appears on the onboarding ways section.
    await page.goto("/onboarding");
    await expect(
      page.locator('[data-testid="route-negative-state"][data-kind="no-approved-route"]')
    ).toBeVisible();

    // No draft can be generated from this state.
    await page.goto("/requests/new");
    const generate = page.getByRole("button", { name: "Generate drafts" });
    if ((await generate.count()) > 0) {
      await expect(generate.first()).toBeDisabled();
    }

    const user = await db.user.findUniqueOrThrow({
      where: { emailBi: accountEmailIndex(email) },
    });
    expect(await db.removalRequest.count({ where: { userId: user.id } })).toBe(0);
  } finally {
    if (deactivatedIds.length) {
      await db.broker.updateMany({
        where: { id: { in: deactivatedIds } },
        data: { isActive: true },
      });
    }
    await db.$disconnect();
  }
});
