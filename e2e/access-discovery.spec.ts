import { randomUUID } from "node:crypto";
import { seedJurisdictions } from "../prisma/seeds/jurisdictions";
import { seedLegalRules } from "../prisma/seeds/legalRules";
import { seedRequestTemplates } from "../prisma/seeds/templates";
import { accessBroker } from "../tests/helpers/access";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import { fillProfile, resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

test("finds one access route, rejects a stale choice and records a reply finding after manual submission", async ({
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
    const requestStatus = async () =>
      (await db.removalRequest.findUniqueOrThrow({ where: { id: draft.id } })).status;
    const beforeReply = await requestStatus();
    await expect(
      page
        .getByRole("region", { name: "Data findings" })
        .getByText("Possible, not confirmed")
    ).toBeVisible();
    await page.getByRole("tab", { name: "Broker responses" }).click();
    await page.getByRole("link", { name: "Record a reply", exact: true }).click();
    await page.getByLabel("Reply subject or label").fill("Access response");
    await page
      .getByLabel("Reply text", { exact: true })
      .fill(
        "We checked our records. We have no record matching the details in your request."
      );
    await page.getByRole("button", { name: "Save reply and review" }).click();
    await expect(page).toHaveURL(/saved=recorded/);
    const responseId = new URL(page.url()).pathname.split("/").at(-1)!;
    const finding = page.getByRole("region", { name: "Data finding", exact: true });
    await expect(finding.getByRole("radio")).toHaveCount(0);
    await page
      .getByText("Reveal reply (may contain personal data)", { exact: true })
      .click();
    await expect(page.getByText(/We checked our records/)).toBeVisible();
    await page
      .getByLabel("What does this reply say?")
      .selectOption("CONFIRMED_COMPLETED");
    await page.getByLabel(/I reviewed the reply and confirm/).check();
    await page.getByRole("button", { name: "Confirm response", exact: true }).click();
    await expect(page).toHaveURL(/saved=confirmed/);
    await expect(
      finding.getByText("Possible, not confirmed", { exact: true })
    ).toBeVisible();
    const noRecord = finding.getByRole("radio", { name: "Broker reported no record" });
    await noRecord.check();
    await finding.getByRole("button", { name: "Record finding" }).click();
    await expect(finding.getByRole("checkbox")).toBeFocused();
    await finding.getByRole("checkbox").check();
    await finding.getByRole("button", { name: "Record finding" }).press("Enter");
    await expect(finding.getByRole("status")).toHaveText("Finding saved for this reply.");
    await expect(
      finding.getByText("Broker reported no record", { exact: true }).first()
    ).toBeVisible();
    // Reviewing the same meaning must not withdraw a separately attested finding.
    await page.getByLabel(/I reviewed the reply and confirm/).check();
    await page.getByRole("button", { name: "Confirm response", exact: true }).click();
    await expect(page).toHaveURL(/saved=confirmed/);
    await expect(
      finding.getByText("Broker reported no record", { exact: true }).first()
    ).toBeVisible();
    expect(await requestStatus()).toBe(beforeReply);
    await finding.getByText("Correct this finding").press("Enter");
    await finding.getByRole("radio", { name: /Withdraw this finding/ }).check();
    await finding.getByRole("checkbox").check();
    await finding.getByRole("button", { name: "Save correction" }).click();
    await expect(
      finding.getByText("Possible, not confirmed", { exact: true }).first()
    ).toBeVisible();
    await finding.getByText("Finding history").click();
    await expect(finding.getByRole("listitem")).toHaveCount(2);
    await page.getByRole("link", { name: "Open request", exact: true }).click();
    await expect(page.getByRole("link", { name: /Reply received/ })).toBeVisible();
    expect(await requestStatus()).toBe(beforeReply);
    await page.getByRole("link", { name: /Reply received/ }).press("Enter");
    const erase = page.getByRole("button", { name: "Erase reply content", exact: true });
    const dialog = page.getByRole("alertdialog", { name: "Erase this reply" });
    await erase.press("Enter");
    await expect(dialog).toContainText("every finding and correction");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(erase).toBeFocused();
    const findings = () => db.accessFinding.count({ where: { responseId } });
    expect(await findings()).toBe(2);
    await erase.press("Enter");
    await dialog.getByRole("button", { name: "Erase reply content" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "content was erased" })
    ).toBeVisible();
    expect(await findings()).toBe(0);
    expect(await requestStatus()).toBe(beforeReply);

    await page.goto("/requests/" + draft.id);
    await expect(page.getByRole("link", { name: /Reply received/ })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Data findings" })).toContainText(
      "Possible, not confirmed"
    );
    const complete = page.getByRole("button", { name: "Mark completed", exact: true });
    const confirmation = page.getByRole("alertdialog", {
      name: "Confirm reported completion",
    });
    await complete.press("Enter");
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    await expect(complete).toBeFocused();
    expect(await requestStatus()).toBe(beforeReply);
    await complete.press("Enter");
    await confirmation.getByRole("button", { name: "Mark completed" }).click();
    await expect(
      page.getByRole("heading", { name: "No follow-up needed" })
    ).toBeVisible();
    await expect(complete).toHaveCount(0);
    expect(await requestStatus()).toBe("COMPLETED");
    expect(await findings()).toBe(0);

    // Clearing the primary name leaves the private profile label intact.
    await page.goto("/vault");
    await page.getByRole("button", { name: /^Delete full name / }).press("Enter");
    const deletion = page.getByRole("alertdialog", { name: "Delete this identifier?" });
    await deletion.getByLabel(/Type .* to confirm/).fill("DELETE");
    await deletion.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page).toHaveURL(/saved=removed/);
    const repair = page.getByRole("link", { name: "Review profile details" });
    for (const path of ["/brokers/access", "/requests/new"]) {
      await page.goto(path);
      await expect(repair).toBeVisible();
      await expect(
        page.getByText(/Your profile label stays in this workspace/)
      ).toBeVisible();
      await expect(prepare).toHaveCount(0);
    }
    await repair.press("Enter");
    await page.getByRole("button", { name: "Reveal to edit" }).press("Enter");
    const fullName = page.getByLabel("Full legal name", { exact: true });
    await expect(fullName).toHaveValue("");
    await fullName.fill("Alex Access");
    await page.getByRole("button", { name: "Save profile", exact: true }).click();
    await expect(page).toHaveURL(/saved=profile/);
    await page.goto("/brokers/access");
    await expect(page.getByText(/reviewed access route for Germany/)).toBeVisible();
    expect(external).toEqual([]);
  } finally {
    if (brokerId)
      await db.broker.update({ where: { id: brokerId }, data: { isActive: false } });
    await db.$disconnect();
  }
});
