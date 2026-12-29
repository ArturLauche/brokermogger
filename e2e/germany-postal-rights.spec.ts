import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Page, Route } from "@playwright/test";
import { accountEmailIndex } from "../lib/security/accountEmail";
import { maskIdentifier } from "../lib/security/masking";
import { importGermanyPostalRightsCatalogue } from "../prisma/catalogue/germany";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import {
  fillProfile,
  resetBrowserAuthenticationLimit,
  runRequestJob,
  signIn,
} from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

const cases = [
  {
    slug: "jannausch-dialogmarketing",
    type: "ACCESS",
    label: "access",
    matching: "Example Company Fixture",
    matchingType: "EMPLOYER",
    matchingLabel: "Employer name",
    matchingField: "Employer for matching",
    reply: "selected-reply@example.org",
    wrongReply: "other-contact@example.net",
    replyType: "EMAIL",
    replyLabel: "Email address",
    replyOption: (value: string) => `Please use ${value} to arrange a secure response.`,
    article: /Under Article 15 GDPR/,
    subject: /^Subject: Business contact data access request/,
    destination: /32602 Vlotho/,
  },
  {
    slug: "media-information-systems-deutschland",
    type: "DELETION",
    label: "Deletion / erasure",
    matching: "1 Match Road, 00000 Example Town, Germany",
    matchingType: "POSTAL_ADDRESS",
    matchingLabel: "Postal address",
    matchingField: "Postal address for matching",
    reply: "2 Reply Road, 00010 Example Town, Germany",
    wrongReply: "3 Alternate Road, 00020 Example Town, Germany",
    replyType: "POSTAL_ADDRESS",
    replyLabel: "Postal address",
    replyOption: (value: string) =>
      `Please reply by post to ${value} and confirm what action you took.`,
    article: /consumer marketing database where Article 17 GDPR applies/,
    subject: /^Subject: Marketing database erasure request/,
    destination: /82031 Grünwald/,
  },
] as const;

async function saveIdentifier(
  page: Page,
  type: "EMPLOYER" | "POSTAL_ADDRESS" | "EMAIL",
  value: string,
  label: string
) {
  await page.goto("/vault");
  if (type === "POSTAL_ADDRESS")
    await page.getByRole("tab", { name: "Addresses" }).click();
  await page.getByLabel("Type", { exact: true }).selectOption(type);
  await page
    .getByLabel(type === "EMAIL" ? "Email address (required)" : "Value (required)")
    .fill(value);
  await page.getByLabel("Label (optional)").fill(label);
  await page.getByRole("button", { name: "Add identifier", exact: true }).click();
  if (type === "POSTAL_ADDRESS") {
    await expect(page).toHaveURL(/\/vault\?saved=address$/);
    await expect(page.getByRole("tab", { name: "Addresses" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
  } else {
    await expect(page).toHaveURL(/\/vault\?saved=identifier$/);
    await expect(
      page.getByRole("tab", { name: "Identifiers", exact: true })
    ).toHaveAttribute("aria-selected", "true");
  }
}

test("a prelinked postal access draft works without JavaScript and still requires both choices", async ({
  page,
  browser,
  baseURL,
}) => {
  const db = new PrismaClient();
  const scenario = cases[0];
  const email = `no-js-postal-${randomUUID()}@example.org`;
  let activatedId: string | undefined;
  try {
    const url = process.env.DATABASE_URL!;
    const plan = await importGermanyPostalRightsCatalogue(db, url);
    if (plan.status === "eligible")
      await importGermanyPostalRightsCatalogue(db, url, plan);
    const broker = await db.broker.findUniqueOrThrow({ where: { slug: scenario.slug } });
    expect(broker).toMatchObject({ isActive: false, productionSendingEnabled: false });
    await signIn(page, email);
    await page.goto("/onboarding");
    await fillProfile(page, email, "Alex Sample");
    await page.getByLabel("Country of residence").selectOption("DE");
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await saveIdentifier(page, "EMPLOYER", scenario.matching, "Synthetic employer");
    activatedId = broker.id;
    await db.broker.update({ where: { id: broker.id }, data: { isActive: true } });
    // Open the actual saved access link in a browser with scripting disabled.
    await page.goto("/brokers/access");
    const link = page.getByRole("link", { name: `Choose broker ${broker.legalName}` });
    await expect(link).toBeVisible();
    const href = await link.getAttribute("href");
    if (!href) throw new Error("Missing access request link");
    const context = await browser.newContext({
      javaScriptEnabled: false,
      baseURL: baseURL!,
      storageState: await page.context().storageState(),
      viewport: { width: 360, height: 780 },
    });
    try {
      await context.route("**/*", (route) =>
        new URL(route.request().url()).origin === baseURL
          ? route.continue()
          : route.abort()
      );
      const native = await context.newPage();
      await native.goto("/brokers/access");
      // Text selectors skip noscript descendants, even with scripts disabled.
      // Depending on streaming, the server can also return the directory directly.
      const notice = native.locator('main noscript [role="status"]');
      if (await notice.count()) {
        await expect(notice).toBeVisible();
        expect(await notice.innerText()).toContain(
          "open a saved access request link directly"
        );
      } else {
        await expect(
          native.getByRole("link", { name: `Choose broker ${broker.legalName}` })
        ).toBeVisible();
      }
      await native.goto(href);
      const prepare = native.getByRole("button", { name: "Prepare access draft" });
      const matching = native.getByLabel(scenario.matchingField);
      const reply = native.getByLabel("Letter reply contact", { exact: true });
      await expect(prepare).toBeEnabled();
      await prepare.click();
      await expect(matching).toBeFocused();
      await matching.selectOption({ index: 1 });
      await prepare.click();
      await expect(reply).toBeFocused();
      await reply.selectOption({ index: 1 });
      await prepare.press("Enter");
      await expect(native).toHaveURL(/\/requests\/[a-z\d-]+\/review$/i);
      const id = new URL(native.url()).pathname.split("/")[2]!;
      expect(await db.removalRequest.findUniqueOrThrow({ where: { id } })).toMatchObject({
        brokerId: broker.id,
        requestType: "ACCESS",
        channel: "POSTAL",
        approvedAt: null,
        sentAt: null,
      });
      expect(await db.outboundEmail.count({ where: { removalRequestId: id } })).toBe(0);
    } finally {
      await context.close();
    }
  } finally {
    if (activatedId)
      await db.broker.update({ where: { id: activatedId }, data: { isActive: false } });
    await db.$disconnect();
  }
});

for (const scenario of cases) {
  test(`reviews and records the explicit reply contact for ${scenario.slug}`, async ({
    page,
    baseURL,
  }) => {
    test.slow(true, "Covers route setup, delayed hydration and postal submission.");
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort()
    );
    const db = new PrismaClient();
    const url = process.env.DATABASE_URL!;
    let activatedId: string | undefined;
    let ordinaryId: string | undefined;
    try {
      const plan = await importGermanyPostalRightsCatalogue(db, url);
      if (plan.status === "eligible")
        expect(await importGermanyPostalRightsCatalogue(db, url, plan)).toMatchObject({
          status: "applied",
        });
      const broker = await db.broker.findUniqueOrThrow({
        where: { slug: scenario.slug },
      });
      expect(broker).toMatchObject({ isActive: false, productionSendingEnabled: false });

      const email = `germany-postal-${randomUUID()}@example.org`;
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
      const denied = await page.request.get("/admin/brokers/germany");
      expect(denied.status()).toBe(404);
      expect(await denied.text()).not.toContain("Matching details, reply and sources");
      const user = await db.user.update({
        where: { emailBi: accountEmailIndex(email) },
        data: { role: "INSTANCE_ADMIN" },
      });
      const jurisdiction = await db.jurisdiction.findUniqueOrThrow({
        where: { code: "DE" },
      });
      const syntheticSource = "https://example.org/verified-postal-fixture";
      const ordinary = await db.broker.create({
        data: {
          slug: `postal-fixture-${randomUUID()}`,
          legalName: "Synthetic ordinary reviewed broker",
          category: "MARKETING_LIST_PROVIDER",
          isActive: true,
          isDemoData: false,
          sourceUrl: syntheticSource,
          verificationStatus: "REQUEST_METHOD_VERIFIED",
          lastVerifiedAt: new Date(),
          jurisdictionCoverage: {
            create: {
              jurisdictionId: jurisdiction.id,
              coverageType: "STATUTORY",
              supportedRequestTypes: [scenario.type],
            },
          },
          contactMethods: {
            create: {
              type: "POSTAL",
              value: "Only a synthetic destination",
              sourceUrl: syntheticSource,
              isVerified: true,
              verifiedAt: new Date(),
              verificationNote: "Synthetic directory fixture",
            },
          },
        },
      });
      ordinaryId = ordinary.id;
      await page.goto("/admin/brokers");
      await page
        .getByRole("link", { name: "Germany postal routes", exact: true })
        .click();
      const entry = page.locator(`#${scenario.slug}`);
      await expect(entry).toContainText("Installed · Inactive");
      const sources = entry.locator("summary");
      await sources.focus();
      await page.keyboard.press("Enter");
      await expect(entry.getByText("Reply instructions", { exact: true })).toBeVisible();
      await expect(entry).toContainText("Reviewed");
      await entry.getByRole("link", { name: /Inspect letter v/ }).click();
      await expect(page.locator("#preview")).toContainText(scenario.article);
      await expect(page.locator("#preview")).not.toContainText("California");
      await expect(page.locator("#preview")).toContainText(scenario.matchingLabel);

      await page.goto(`/admin/brokers/${broker.id}`);
      await page.getByRole("radio", { name: "List in directory", exact: true }).check();
      activatedId = broker.id;
      await page
        .locator("#details")
        .getByRole("button", { name: "Save changes" })
        .click();
      await expect(page.getByRole("status")).toContainText("Broker sending is disabled");
      await page.goto("/admin/brokers/germany");
      await expect(entry.getByText("Available", { exact: true })).toBeVisible();
      await expect(entry).toContainText("Installed · Active");

      await page.goto(
        `/requests/new?brokers=${broker.id},${ordinary.id}&type=${scenario.type}`
      );
      await expect(page.getByText("Select this postal broker by itself.")).toBeVisible();
      const scopedBroker = page.getByRole("checkbox", { name: broker.legalName });
      const ordinaryBroker = page.getByRole("checkbox", { name: ordinary.legalName });
      await expect(scopedBroker).not.toBeChecked();
      await expect(ordinaryBroker).not.toBeChecked();
      await page.goto(`/brokers/${broker.id}`);
      await page.getByRole("link", { name: "Check request options" }).click();
      await expect(
        page.getByRole("radio", { name: scenario.label, exact: true })
      ).toBeChecked();
      await expect(scopedBroker).toBeChecked();
      await expect(ordinaryBroker).toBeDisabled();
      const workflowUrl = page.url();
      const matching = page.getByLabel(scenario.matchingField);
      const reply = page.getByLabel("Letter reply contact", { exact: true });
      await expect(matching).toHaveCount(0);
      if (scenario.type === "DELETION") await expect(reply).toHaveCount(0);
      else await expect(reply).toHaveValue("");
      const generate = page.getByRole("button", { name: "Generate drafts" });
      await expect(generate).toBeDisabled();
      const add = page.getByRole("button", {
        name: "Add " + scenario.matchingLabel.toLowerCase(),
        exact: true,
      });
      await add.focus();
      await page.keyboard.press("Enter");
      const editor = page.getByRole("dialog");
      await expect(editor).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(add).toBeFocused();
      await add.click();
      await editor.locator("#detail-value").fill(scenario.matching);
      await editor.getByLabel("Private label (optional)").fill("Matching fixture");
      await editor.getByRole("button", { name: "Save in vault" }).click();
      await expect(editor).toBeHidden();
      await expect(page).toHaveURL(workflowUrl);
      await expect(scopedBroker).toBeChecked();
      await expect(matching).toBeFocused();
      await expect(matching).toHaveValue("");
      await expect(reply).toHaveValue("");
      await expect(generate).toBeEnabled();
      await generate.click();
      await expect(matching).toBeFocused();
      await matching.selectOption({ index: 1 });
      await generate.click();
      await expect(reply).toBeFocused();
      expect(await db.removalRequest.count({ where: { userId: user.id } })).toBe(0);
      await saveIdentifier(
        page,
        scenario.replyType,
        scenario.wrongReply,
        "Alternate fixture"
      );
      await saveIdentifier(
        page,
        scenario.replyType,
        scenario.reply,
        "Selected reply fixture"
      );
      const aliasCase =
        scenario.type === "ACCESS" && Boolean(process.env.RESEND_RECEIVING_DOMAIN);
      // Simulate a slow script load while a user can already use the HTML form.
      const scripts = "**/_next/static/**/*.js";
      let releaseScripts!: () => void;
      const scriptGate = new Promise<void>((resolve) => {
        releaseScripts = resolve;
      });
      const delayScript = async (route: Route) => {
        await scriptGate;
        await route.fallback();
      };
      await page.route(scripts, delayScript);
      let matchingId: string[];
      let replyId: string[];
      try {
        await page.goto(workflowUrl, { waitUntil: "commit" });
        matchingId = await matching.selectOption({
          label: `Matching fixture · ${scenario.matchingLabel} — ${maskIdentifier(scenario.matchingType, scenario.matching)}`,
        });
        await expect(reply).toHaveValue("");
        replyId = await reply.selectOption({
          label: aliasCase
            ? "Private receiving address"
            : `Selected reply fixture · ${scenario.replyLabel} — ${maskIdentifier(scenario.replyType, scenario.reply)}`,
        });
        if (!aliasCase)
          await expect(
            page.getByRole("button", { name: "Show selected reply contact" })
          ).toHaveCount(0);
      } finally {
        releaseScripts();
        await page.unroute(scripts, delayScript);
      }
      await page.waitForLoadState("load");
      if (!aliasCase)
        await expect(
          page.getByRole("button", { name: "Show selected reply contact" })
        ).toBeVisible();
      await expect(matching).toHaveValue(matchingId.join(""));
      await expect(reply).toHaveValue(replyId.join(""));
      await generate.click();
      await expect(page).toHaveURL(/\/requests\/[a-z\d-]+\/review$/i);
      await page.getByRole("link", { name: "Return to request", exact: true }).click();
      await expect(page).toHaveURL(/\/requests\/[a-z\d-]+$/i);
      const id = new URL(page.url()).pathname.split("/").at(-1)!;
      await page.getByRole("link", { name: "Review", exact: true }).click();
      await page.getByRole("button", { name: "Back to draft", exact: true }).click();
      await page.getByRole("button", { name: "Regenerate from profile" }).click();
      await expect(page).toHaveURL(/\/review\?saved=1/);

      if (scenario.type === "ACCESS") {
        const version = await db.requestTemplateVersion.findFirstOrThrow({
          where: {
            template: { key: "de.postal-address-publisher-access" },
            status: "PUBLISHED",
          },
        });
        const toggle = (isActive: boolean) =>
          db.requestTemplate.update({
            where: { id: version.templateId },
            data: { isActive },
          });
        await toggle(false);
        try {
          await page.goto(`/requests/${id}/review`);
          await expect(page.getByText("This message needs a fresh review")).toBeVisible();
          await expect(
            page.getByRole("button", { name: "Approve for manual submission" })
          ).toHaveCount(0);
          await expect(page.getByRole("button", { name: "Back to draft" })).toBeVisible();
        } finally {
          await toggle(true);
        }
        await page.reload();
      }
      const summary = page.getByRole("region", { name: "Message summary" });
      await expect(summary).toContainText("Full name");
      await expect(summary).toContainText(scenario.matchingLabel);
      await expect(summary).toContainText(scenario.destination);
      await expect(summary).toContainText("Post — you send it yourself");
      const replyToggle = summary.getByRole("button", {
        name: "Show letter reply contact",
        exact: true,
      });
      await expect(replyToggle).toBeVisible();
      await expect(summary.locator('[data-slot="masked-value"]')).toHaveAttribute(
        "data-revealed",
        "false"
      );
      await expect(summary.getByText(scenario.reply, { exact: true })).toHaveCount(0);
      await replyToggle.click();
      const revealed = aliasCase
        ? summary.getByText(/^bm-[a-f0-9]+@replies\.example\.org$/)
        : summary.getByText(scenario.reply, { exact: true });
      await expect(revealed).toBeVisible();
      const replyValue = (await revealed.textContent())!;
      await expect(summary.getByText(scenario.wrongReply, { exact: true })).toHaveCount(
        0
      );
      const preview = page.getByRole("region", { name: "Exact message" });
      await preview
        .getByText("Reveal the exact message (contains personal data)")
        .click();
      const message = preview.getByText(scenario.article);
      await expect(message).toHaveAttribute("lang", "en");
      await expect(message).toContainText(
        `${scenario.matchingLabel}: ${scenario.matching}`
      );
      await expect(message).toContainText(scenario.replyOption(replyValue));
      await expect(message).not.toContainText(scenario.wrongReply);
      await expect(message).not.toContainText(email);
      const body = await message.textContent();
      const subject = await preview.getByText(scenario.subject).textContent();

      await page.getByRole("checkbox").check();
      await page.getByRole("button", { name: "Approve for manual submission" }).click();
      await expect(page.getByText(/Nothing has been submitted yet/i)).toBeVisible();
      await page.getByRole("link", { name: "Submit manually", exact: true }).click();
      await expect(page).toHaveURL(`/requests/${id}/submit`);
      await expect(
        page.getByRole("heading", { name: "Submit your approved request" })
      ).toBeVisible();
      await expect(page.getByText(scenario.destination)).toBeVisible();
      if (scenario.type === "ACCESS") {
        const method = await db.brokerContactMethod.findFirstOrThrow({
          where: { brokerId: broker.id, type: "POSTAL", isActive: true },
        });
        const toggle = (isActive: boolean) =>
          db.brokerContactMethod.update({
            where: { id: method.id },
            data: { isActive },
          });
        await toggle(false);
        try {
          await page.reload();
          await expect(page.getByText("This message needs a fresh review")).toBeVisible();
          await expect(
            page.getByRole("link", { name: "Download approved text" })
          ).toHaveCount(0);
          await expect(page.getByText(scenario.destination)).toHaveCount(0);
          await expect(page.getByLabel("Submission date", { exact: true })).toHaveValue(
            ""
          );
        } finally {
          await toggle(true);
        }
        await page.reload();
      }
      const evidence = page.getByRole("button", {
        name: "Choose evidence Submission evidence (optional)",
      });
      await evidence.focus();
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("dialog", { name: "Choose request evidence" })
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(evidence).toBeFocused();
      const download = page.waitForEvent("download");
      await page.getByRole("link", { name: "Download approved text" }).click();
      expect(await readFile(await (await download).path(), "utf8")).toBe(
        `${subject}\n\n${body}\n`
      );
      const pdfLink = page.getByRole("link", { name: "Download A4 PDF" });
      const href = (await pdfLink.getAttribute("href"))!;
      const wrong = new URL(href, baseURL);
      wrong.searchParams.set("snapshot", "different-version");
      expect((await page.request.get(wrong.href)).status()).toBe(409);
      const pdf = page.waitForEvent("download");
      await pdfLink.click();
      const artifact = await pdf;
      expect(artifact.suggestedFilename()).toBe("approved-request.pdf");
      const bytes = await readFile(await artifact.path());
      expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
      expect(bytes.toString("latin1")).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
      expect(await db.manualSubmission.count({ where: { removalRequestId: id } })).toBe(
        0
      );
      const submitted = page.getByLabel("Submission date", { exact: true });
      await expect(submitted).toHaveValue("");
      const date = (await submitted.getAttribute("max"))!;
      await submitted.fill(date);
      const access = scenario.type === "ACCESS";
      try {
        if (access) {
          // Simulate retiring the reviewed route after posting, before recording.
          await db.broker.update({
            where: { id: broker.id },
            data: { verificationStatus: "CONTACT_VERIFIED" },
          });
          await page.reload();
          await expect(page.getByText("This message needs a fresh review")).toBeVisible();
          await expect(
            page.getByRole("link", { name: "Download approved text" })
          ).toHaveCount(0);
          await expect(
            page.getByRole("heading", { name: "Record a past submission" })
          ).toBeVisible();
          const denied = await page.request.get(`/api/requests/${id}/download`);
          expect(denied.status()).toBe(409);
          expect((await page.request.get(href)).status()).toBe(409);
          expect(await denied.json()).toEqual({
            error: "CONFLICT",
            message:
              "The recipient or its verification changed. Regenerate and review the new draft.",
          });
          const submissionDate = page.getByLabel("Submission date", { exact: true });
          await expect(submissionDate).toHaveValue("");
          await submissionDate.fill(date);
        }
        await page.getByLabel("Confirmed receipt date (optional)").fill(date);
        await page
          .getByLabel(
            "I submitted this exact approved message myself, and these dates are accurate."
          )
          .check();
        await page
          .getByRole("button", { name: "Record submission", exact: true })
          .click();
        await expect(page).toHaveURL(/saved=submission/);
      } finally {
        if (access) {
          await db.broker.update({
            where: { id: broker.id },
            data: { verificationStatus: broker.verificationStatus },
          });
        }
      }
      expect(
        await db.removalRequest.findUniqueOrThrow({
          where: { id },
          include: { manualSubmissions: true },
        })
      ).toMatchObject({
        status: "WAITING_FOR_BROKER",
        channel: "POSTAL",
        requestType: scenario.type,
        deadlineBasis: "RECORDED_RECEIPT",
        manualSubmissions: [{ snapshotId: expect.any(String) }],
      });
      expect((await page.request.get(href)).status()).toBe(409);
      expect(await db.outboundEmail.count({ where: { removalRequestId: id } })).toBe(0);
      expect(
        await db.backgroundJob.count({
          where: { relatedRequestId: id, type: "SEND_REQUEST" },
        })
      ).toBe(0);
      expect(await db.removalRequest.count({ where: { userId: user.id } })).toBe(1);
      if (scenario.type === "ACCESS") {
        await expect(
          page.getByRole("heading", { name: "Waiting for a reply" })
        ).toBeVisible();
        const original = await db.removalRequest.findUniqueOrThrow({ where: { id } });
        await page
          .getByRole("button", { name: "Prepare follow-up", exact: true })
          .click();
        await expect(
          page.getByRole("heading", { name: "Follow-up being prepared" })
        ).toBeVisible();
        await runRequestJob(db, id, "PREPARE_FOLLOW_UP");
        await page.reload();
        await page.getByRole("link", { name: "Review", exact: true }).click();
        await expect(summary).toContainText(scenario.destination);
        await expect(summary).toContainText("Post — you send it yourself");
        await replyToggle.click();
        await expect(revealed).toHaveText(replyValue);
        await preview
          .getByText("Reveal the exact message (contains personal data)")
          .click();
        await expect(preview).toContainText(scenario.matching);
        await expect(preview).toContainText(replyValue);
        await expect(preview).not.toContainText(scenario.wrongReply);
        const approve = page.getByRole("button", {
          name: "Approve for manual submission",
        });
        await expect(approve).toBeDisabled();
        await page.getByRole("checkbox").check();
        await approve.click();
        await expect(
          page.getByRole("link", { name: "Submit manually", exact: true })
        ).toBeVisible();
        expect(
          await db.removalRequest.findUniqueOrThrow({ where: { id } })
        ).toMatchObject({
          deadlineAt: original.deadlineAt,
          deadlineSnapshotId: original.deadlineSnapshotId,
          deadlineBasis: "RECORDED_RECEIPT",
          followUpCount: 1,
        });
        expect(await db.manualSubmission.count({ where: { removalRequestId: id } })).toBe(
          1
        );
        expect(
          await db.backgroundJob.count({
            where: { relatedRequestId: id, type: "SEND_REQUEST" },
          })
        ).toBe(0);
      }
    } finally {
      try {
        await db.broker.updateMany({
          where: {
            id: { in: [activatedId, ordinaryId].filter((id) => id !== undefined) },
          },
          data: { isActive: false },
        });
      } finally {
        await db.$disconnect();
      }
    }
  });
}
