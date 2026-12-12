import { randomUUID } from "node:crypto";
import { seedJurisdictions } from "../prisma/seeds/jurisdictions";
import { seedLegalRules } from "../prisma/seeds/legalRules";
import { seedRequestTemplates } from "../prisma/seeds/templates";
import { accessBroker } from "../tests/helpers/access";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import { fillProfile, resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

test("finds one reviewed access route, rejects an old choice and records manual portal submission", async ({
  page,
  baseURL,
}) => {
  const db = new PrismaClient();
  const email = `ask-${randomUUID()}@example.org`;
  const external: string[] = [];
  let brokerId: string | undefined;
  try {
    await seedJurisdictions(db, ["DE"]);
    await seedLegalRules(db, ["DE"]);
    await seedRequestTemplates(db, ["DE"]);
    const de = await db.jurisdiction.findUniqueOrThrow({ where: { code: "DE" } });
    const data = accessBroker(de.id);
    const broker = await db.broker.create({ data: { ...data, isActive: false } });
    brokerId = broker.id;
    const where = { brokerId: broker.id };
    await signIn(page, email);
    await page.goto("/onboarding");
    await fillProfile(page, email, "Alex Access");
    await page.getByLabel("Country of residence").selectOption("DE");
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(baseURL!).origin) return route.continue();
      external.push(url.origin);
      return route.abort();
    });
    const find = page.getByRole("link", { name: "Find brokers I can ask", exact: true });
    await find.press("Enter");
    await expect(
      page.getByRole("heading", { name: "No access routes available for this profile" })
    ).toBeVisible();
    await expect(page.getByText(broker.legalName)).toHaveCount(0);
    await db.broker.update({ where: { id: broker.id }, data: { isActive: true } });
    await page.goto("/brokers");
    await find.click();
    await expect(
      page.getByText("Possible, not confirmed", { exact: true })
    ).toBeVisible();
    await expect(page.getByText("Contact, Employment", { exact: true })).toBeVisible();
    await expect(page.getByText(/reviewed access route for Germany/)).toBeVisible();
    const choose = page.getByRole("link", { name: `Choose broker ${broker.legalName}` });
    await choose.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Prepare an access request" })
    ).toBeVisible();
    const stale = page.url();
    await expect(
      page.getByText(data.contactMethods.create.value, { exact: true })
    ).toBeVisible();
    await expect(page.locator('[name="brokerId"]')).toHaveCount(1);
    await expect(page.locator('[name="requestType"]')).toHaveValue("ACCESS");
    expect(await db.removalRequest.count({ where })).toBe(0);
    expect(external).toEqual([]);

    const replacement = "https://example.org/reviewed-access";
    await db.brokerContactMethod.updateMany({ where, data: { value: replacement } });
    const prepare = page.getByRole("button", { name: "Prepare access draft" });
    await prepare.click();
    await expect(page.getByText(/This access route or profile changed/)).toBeVisible();
    await page.goto(stale);
    await expect(page.getByText("Choose a current access route")).toBeVisible();
    await expect(prepare).toHaveCount(0);
    expect(await db.removalRequest.count({ where })).toBe(0);
    await page.setViewportSize({ width: 375, height: 812 });
    await find.click();
    await choose.click();
    await expect(page.getByText(replacement, { exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBeLessThanOrEqual(375);
    await prepare.click();
    await expect(page).toHaveURL(/\/review$/);
    const draft = await db.removalRequest.findFirstOrThrow({ where });
    expect(draft).toMatchObject({
      requestType: "ACCESS",
      channel: "WEB_FORM",
      destinationValue: replacement,
      approvedAt: null,
      sentAt: null,
    });
    await expect(page.getByText(replacement, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(email, { exact: false }).first()).toBeHidden();
    await page
      .getByText("Reveal the exact message (contains personal data)", { exact: true })
      .click();
    await expect(page.getByText(email, { exact: false }).first()).toBeVisible();
    const approve = page.getByRole("button", { name: "Approve for manual submission" });
    await expect(approve).toBeDisabled();
    await page.getByRole("checkbox").check();
    await approve.click();
    await expect(page).toHaveURL(`/requests/${draft.id}`);
    await page.getByRole("link", { name: "Submit manually", exact: true }).click();
    await page.getByLabel(/I completed the broker’s form/).check();
    await page.getByRole("button", { name: "Record submission", exact: true }).click();
    await expect(page).toHaveURL(/saved=submission/);
    expect(await db.outboundEmail.count({ where: { removalRequestId: draft.id } })).toBe(
      0
    );
    expect(
      await db.backgroundJob.count({
        where: { relatedRequestId: draft.id, type: "SEND_REQUEST" },
      })
    ).toBe(0);
    expect(external).toEqual([]);
  } finally {
    if (brokerId)
      await db.broker.update({ where: { id: brokerId }, data: { isActive: false } });
    await db.$disconnect();
  }
});
