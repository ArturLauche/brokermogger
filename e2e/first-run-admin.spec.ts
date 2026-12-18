/**
 * First-run admin journey (AC-A1/A3): a fresh self-hosted instance shows the
 * missing catalogue on /admin/setup, the instance admin installs the reviewed
 * catalogue with one click, readiness rows report ready, and a user can then
 * prepare a request.
 *
 * Written against the implemented UI (agent 3):
 * - app/(app)/admin/setup/page.tsx: heading "Instance setup", "Current state"
 *   summary with "Service running" / "First request possible", checklist items
 *   as [data-checklist-item]<id> with a data-status attribute, readiness rows
 *   as [data-testid="readiness-row"] with a data-status attribute, and the
 *   install section (data-testid="install-catalogue-button") that unmounts
 *   once the catalogue is installed.
 * - components/admin/install-catalogue-form.tsx: button label "Install
 *     reviewed catalogue", feedback via role="status" / role="alert".
 *
 * Shared-state notes (the e2e suite runs all specs against one browser
 * schema, workers: 1, alphabetical file order):
 * - e2e/global-setup.ts already seeds jurisdictions, legal rules and
 *   templates, and e2e/broker-readiness.spec.ts (runs before this file) seeds
 *   the sourced real-broker drafts. The install button therefore renders
 *   whenever the catalogue is not fully installed (system settings are the
 *   usual gap); the journey handles both the missing leg (button present) and
 *   the already-installed leg (button absent).
 * - The install leaves the reviewed catalogue in place. Every writer it
 *   reuses is idempotent and later specs seed what they need, matching the
 *   suite's existing shared-state pattern.
 * - The install completion is awaited by polling the database (the server
 *   action's own revalidation timing is not asserted), then the page is
 *   reloaded for steady-state assertions.
 * - The third test assumes the reviewed catalogue is installed (by the second
 *   test of this file or by an earlier spec).
 */
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";

import { getCatalogueInstallStatus } from "@/lib/catalogue/install";
import { accountEmailIndex } from "../lib/security/accountEmail";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import { fillProfile, resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

const DEMO_USER_EMAILS = [
  "admin@example.invalid",
  "maintainer@example.invalid",
  "user@example.invalid",
];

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

async function signInAdmin(page: Page, email: string) {
  await signIn(page, email);
  await setInstanceAdmin(email);
  await page.goto("/admin/setup");
}

test("shows the instance setup checklist and separates service running from first request possible", async ({
  page,
}) => {
  const email = `first-run-setup-${randomUUID()}@example.invalid`;
  await signInAdmin(page, email);

  await expect(
    page.getByRole("heading", { name: "Instance setup", exact: true })
  ).toBeVisible();

  // The head summary distinguishes the two states as text, never by colour
  // alone: both labels are rendered as term texts with their own status label.
  await expect(page.getByText("Service running", { exact: true })).toBeVisible();
  await expect(page.getByText("First request possible", { exact: true })).toBeVisible();

  await expect(page.getByRole("heading", { name: "Setup checklist" })).toBeVisible();
  await expect(page.getByTestId("setup-checklist")).toBeVisible();
  await expect(page.locator("[data-checklist-item]")).toHaveCount(6);
  await expect(page.locator('[data-checklist-item="catalogue-installed"]')).toBeVisible();

  await expect(
    page.getByRole("heading", { name: "Request readiness by region" })
  ).toBeVisible();

  // The install button is offered exactly while the catalogue is not fully
  // installed; its label follows the shared contract.
  const install = page.getByTestId("install-catalogue-button");
  if ((await install.count()) > 0) {
    await expect(install).toHaveAccessibleName("Install reviewed catalogue");
    await expect(install).toBeEnabled();
  }
});

test("installs the reviewed catalogue from the setup screen and readiness rows report ready", async ({
  page,
}) => {
  // The install runs the full seed writer set; allow more than the default
  // 60 s test budget for the click plus the database poll.
  test.setTimeout(180_000);
  const db = new PrismaClient();
  try {
    const email = `first-run-install-${randomUUID()}@example.invalid`;
    await signInAdmin(page, email);

    const catalogueItem = page.locator('[data-checklist-item="catalogue-installed"]');
    const install = page.getByTestId("install-catalogue-button");
    const brokersBefore = await db.broker.count();
    // The full suite shares one database schema across specs, and earlier
    // specs (practice mode) legitimately create demo brokers and demo users.
    // The safety invariant is therefore a delta around the install click:
    // the reviewed catalogue install must not add demo brokers, demo
    // accounts, or production sending, not an absolute zero for the schema.
    const demoBrokersBefore = await db.broker.count({ where: { isDemoData: true } });
    const sendingBrokersBefore = await db.broker.count({
      where: { productionSendingEnabled: true },
    });
    const demoUsersBefore = await db.user.count({
      where: { email: { in: DEMO_USER_EMAILS } },
    });

    if ((await install.count()) > 0) {
      // Missing-catalogue leg: the checklist marks the catalogue as missing
      // and the install button is offered.
      await expect(catalogueItem).toHaveAttribute("data-status", "missing");
      await install.click();
      // Wait for the server-side install to finish (the writers run
      // sequentially), independent of the client revalidation timing.
      await expect
        .poll(async () => (await getCatalogueInstallStatus(db)).state, {
          timeout: 120_000,
          message: "the reviewed catalogue install completes",
        })
        .toBe("installed");
      await page.reload();
      // Once installed, the install section unmounts and the checklist flips.
      await expect(catalogueItem).toHaveAttribute("data-status", "ok");
      await expect(page.getByTestId("install-catalogue-button")).toHaveCount(0);
    } else {
      // Already-installed leg (an earlier spec installed the catalogue).
      await expect(catalogueItem).toHaveAttribute("data-status", "ok");
    }
    // No error feedback is shown for the install. Next.js renders its own
    // visually hidden route announcer with role="alert" on every page, so
    // exclude that framework element; existing specs scope alert assertions
    // the same way instead of counting page-wide.
    await expect(
      page.locator('[role="alert"]:not(#__next-route-announcer__)')
    ).toHaveCount(0);

    const brokersAfter = await db.broker.count();
    expect(brokersAfter).toBeGreaterThanOrEqual(brokersBefore);
    if (brokersBefore === 0) expect(brokersAfter).toBeGreaterThan(0);

    // Hard safety invariants as deltas around the install: the reviewed
    // catalogue install adds no fictional or demo brokers, no demo accounts,
    // and no production sending. Absolute zeros would fail in the shared
    // full-suite schema where earlier specs legitimately seed practice data.
    expect(await db.broker.count({ where: { isDemoData: true } })).toBe(
      demoBrokersBefore
    );
    expect(await db.broker.count({ where: { productionSendingEnabled: true } })).toBe(
      sendingBrokersBefore
    );
    expect(await db.user.count({ where: { email: { in: DEMO_USER_EMAILS } } })).toBe(
      demoUsersBefore
    );

    // Readiness rows report the reviewed LiveRamp route as ready, and rows
    // that still need operator action deep-link into the admin screens.
    const readyLiveramp = page.locator(
      '[data-testid="readiness-row"][data-status="ready"]',
      { hasText: "LiveRamp" }
    );
    await expect(readyLiveramp.first()).toBeVisible();
    const missingRows = page.locator(
      '[data-testid="readiness-row"][data-status^="missing"]'
    );
    expect(await missingRows.count()).toBeGreaterThan(0);
    await expect(
      missingRows.first().getByRole("link", { name: /Fix in admin/ })
    ).toHaveAttribute("href", /^\/admin\//);
  } finally {
    await db.$disconnect();
  }
});

test("a user can prepare a request once the reviewed catalogue is installed", async ({
  page,
}) => {
  const db = new PrismaClient();
  try {
    const broker = await db.broker.findUnique({ where: { slug: "liveramp" } });
    expect(
      broker,
      "the reviewed LiveRamp route must exist after the install journey"
    ).not.toBeNull();

    const email = `first-run-prepare-${randomUUID()}@example.org`;
    await signIn(page, email);
    await page.goto("/onboarding");
    await fillProfile(page, email, "Alex Sample");
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto(`/brokers/${broker!.id}`);
    await page.getByRole("link", { name: "Check request options" }).click();
    await expect(page.getByRole("radio", { name: /opt out/i })).toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: "LiveRamp", exact: true })
    ).toBeChecked();
    await page.getByRole("button", { name: "Generate drafts" }).click();
    await expect(page).toHaveURL(/\/requests\/[a-z\d-]+\/review$/i);

    // Preparing a draft must not send anything.
    const id = new URL(page.url()).pathname.split("/").at(-2)!;
    const user = await db.user.findUniqueOrThrow({
      where: { emailBi: accountEmailIndex(email) },
    });
    const request = await db.removalRequest.findUniqueOrThrow({ where: { id } });
    expect(request.userId).toBe(user.id);
    expect(await db.outboundEmail.count({ where: { removalRequestId: id } })).toBe(0);
  } finally {
    await db.$disconnect();
  }
});
