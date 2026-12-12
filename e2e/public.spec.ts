import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { countMockMagicLinkEmails, resetBrowserAuthenticationLimit } from "./helpers";
import AxeBuilder from "@axe-core/playwright";
import { PrismaClient } from "./db";
import { expect, test } from "./fixtures";
import { PUBLIC_FAQ_ITEMS } from "@/lib/content/faq";
import { magicLinkPerEmail } from "@/lib/rateLimit/policies";

test.beforeAll(resetBrowserAuthenticationLimit);

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * The expiry sentence must state a whole number of minutes with matching
 * singular/plural agreement. This deliberately knows nothing about the
 * server TTL: the page is rendered by whatever server the suite was pointed
 * at, so an exact duration would couple the browser test to the test
 * worker shell. Boundary values are pinned by the formatter unit tests.
 */
async function expectSemanticExpiryCopy(page: Page): Promise<string> {
  const text = normalizeWhitespace(await page.locator("main").innerText());
  const match = text.match(/expires after about (\d+) (minute|minutes)\b/);
  expect(match, "expiry copy should state a minute duration").not.toBeNull();
  const minutes = Number(match![1]);
  expect(minutes).toBeGreaterThanOrEqual(1);
  // Agreement is checked on the parsed number, so valid durations such as
  // "11 minutes" pass while a buggy "1 minutes" still fails here.
  expect(match![2]).toBe(minutes === 1 ? "minute" : "minutes");
  return text;
}

async function expectNoindex(page: Page): Promise<void> {
  expect(
    await page.locator('meta[name="robots"]').first().getAttribute("content")
  ).toContain("noindex");
}

/** Focus the disclosure summary and toggle it with the keyboard only. */
async function toggleDisclosureWithKeyboard(page: Page) {
  const summary = page
    .locator("summary")
    .filter({ hasText: "Privacy and sign in limits" });
  await expect(summary).toBeVisible();
  await expect(page.locator("details")).not.toHaveAttribute("open", "");
  await summary.focus();
  await expect(summary).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(summary).toBeFocused();
  return summary;
}

async function expectDisclosureCopyVisible(page: Page): Promise<void> {
  await expect(page.locator("details")).toHaveAttribute("open", "");
  await expect(
    page.getByText(/This page looks the same whether an address has an account/)
  ).toBeVisible();
  await expect(
    page.getByText(/Up to three sign in links per address every 15 minutes/)
  ).toBeVisible();
  await expect(
    page.getByText(/Up to ten sign in links per network per hour/)
  ).toBeVisible();
}

test.describe("public screens", () => {
  test("FAQ answers remain available without JavaScript", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      await page.goto(`${baseURL}/#faq`);
      const item = PUBLIC_FAQ_ITEMS[0]!;
      await expect(page.getByText(item.answer, { exact: true })).toBeHidden();
      await page.locator("summary").filter({ hasText: item.question }).click();
      await expect(page.getByText(item.answer, { exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
  });
  test("landing explains the product without a paywall and hands off cleanly to /login", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/data broker/i);
    await expect(page.getByText(/not a law firm/i).first()).toBeVisible();
    await expect(page.getByText(/Draft · Not sent/i)).toBeVisible();

    for (const anchor of ["how-it-works", "coverage", "limitations", "security", "faq"]) {
      await expect(page.locator(`#${anchor}`)).toBeAttached();
    }

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations).toEqual([]);

    const primaryCta = page.getByRole("link", { name: /sign in with email/i }).first();
    await expect(primaryCta).toBeVisible();
    await primaryCta.click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(
      page.getByRole("heading", { name: /sign in to brokermogger/i })
    ).toBeVisible();
  });

  test("sign in form is labelled and does not enumerate accounts", async ({ page }) => {
    await page.goto("/login");
    await expect(
      page.getByRole("heading", { name: /sign in to brokermogger/i })
    ).toBeVisible();
    // The form states the same semantic expiry as the confirmation screen.
    await expectSemanticExpiryCopy(page);
    await page.getByLabel(/your email address/i).fill("unknown@example.org");
    await page.getByRole("button", { name: /send me a sign in link/i }).click();
    await expect(page).toHaveURL(/\/login\/check-email/);
    await expect(page.getByRole("heading", { name: /check your email/i })).toBeVisible();
    await expectNoindex(page);
    // The confirmation must never echo the entered address.
    await expect(page.getByText("unknown@example.org")).toHaveCount(0);
    await expectSemanticExpiryCopy(page);
    // The privacy disclosure starts closed, opens from the keyboard, shows
    // its copy, and closes again without losing focus on the summary.
    const summary = await toggleDisclosureWithKeyboard(page);
    await expectDisclosureCopyVisible(page);
    await page.keyboard.press("Enter");
    await expect(page.locator("details")).not.toHaveAttribute("open", "");
    await expect(summary).toBeFocused();
    // The recovery link returns to the sign in form, activated by keyboard.
    const returnLink = page.getByRole("link", { name: "Try another address" });
    await expect(returnLink).toHaveAttribute("href", "/login");
    await returnLink.focus();
    await expect(returnLink).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/login$/);
    await expect(
      page.getByRole("heading", { name: /sign in to brokermogger/i })
    ).toBeVisible();
    await expect(page.getByLabel(/your email address/i)).toBeVisible();
  });

  test("check email renders identically for known, unknown and throttled requests", async ({
    page,
  }) => {
    const db = new PrismaClient();
    const knownEmail = `known-${randomUUID()}@example.org`;
    const unknownEmail = `unknown-${randomUUID()}@example.org`;
    const throttledEmail = `throttled-${randomUUID()}@example.org`;
    try {
      // Fresh network bucket so this journey cannot be throttled by earlier
      // tests in this file; the per-address budget is exercised on purpose.
      await resetBrowserAuthenticationLimit();
      await db.user.create({ data: { email: knownEmail } });

      async function submit(email: string): Promise<void> {
        await page.goto("/login");
        await page.getByLabel(/your email address/i).fill(email);
        await page.getByRole("button", { name: /send me a sign in link/i }).click();
        await expect(page).toHaveURL(/\/login\/check-email/);
      }

      async function captureVisibleUi(email: string) {
        await submit(email);
        await expect(
          page.getByRole("heading", { name: /check your email/i })
        ).toBeVisible();
        await expectNoindex(page);
        // No outcome may echo the submitted address back to the browser.
        await expect(page.getByText(email)).toHaveCount(0);
        const closedText = normalizeWhitespace(await page.locator("main").innerText());
        const links = await page.locator("main a").evaluateAll((anchors) =>
          anchors.map((anchor) => ({
            text: (anchor.textContent ?? "").replace(/\s+/g, " ").trim(),
            href: (anchor as HTMLAnchorElement).href,
          }))
        );
        await toggleDisclosureWithKeyboard(page);
        await expectDisclosureCopyVisible(page);
        const openedText = normalizeWhitespace(await page.locator("main").innerText());
        return { closedText, openedText, links };
      }

      const known = await captureVisibleUi(knownEmail);
      const unknown = await captureVisibleUi(unknownEmail);
      expect(unknown).toEqual(known);

      // The per-address policy limit is admitted; the next request is
      // throttled server side but must look exactly the same in public.
      for (let attempt = 0; attempt < magicLinkPerEmail.limit; attempt += 1) {
        await submit(throttledEmail);
      }
      const throttled = await captureVisibleUi(throttledEmail);
      expect(throttled).toEqual(known);
      // Issuance itself stays invisible in the UI, so prove the outcomes
      // server side through the mock mailbox the fixture actually writes:
      // one link for the known address, one for the unknown address, and
      // exactly the policy limit for the throttled address.
      await expect
        .poll(() => countMockMagicLinkEmails(knownEmail), { timeout: 20_000 })
        .toBe(1);
      await expect
        .poll(() => countMockMagicLinkEmails(unknownEmail), { timeout: 20_000 })
        .toBe(1);
      await expect
        .poll(() => countMockMagicLinkEmails(throttledEmail), { timeout: 20_000 })
        .toBe(magicLinkPerEmail.limit);
    } finally {
      await db.user.deleteMany({ where: { email: knownEmail } });
      await db.$disconnect();
    }
  });

  test("missing routes return a private 404 with runtime metadata and fresh script nonces", async ({
    page,
    baseURL,
  }) => {
    const privateRedirect = await page.request.get("/dashboard", { maxRedirects: 0 });
    expect(privateRedirect.status()).toBe(307);
    expect(privateRedirect.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    let previousNonce: string | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await page.goto("/this-page-does-not-exist");
      expect(response?.status()).toBe(404);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "This page does not exist"
      );
      expect(await page.locator("html").getAttribute("lang")).toBe("en");
      expect(
        await page.locator('meta[name="robots"]').first().getAttribute("content")
      ).toContain("noindex");
      const nonce = (await response!.headerValue("content-security-policy"))?.match(
        /'nonce-([^']+)'/
      )?.[1];
      expect(nonce).toBeTruthy();
      expect(nonce).not.toBe(previousNonce);
      previousNonce = nonce;
      expect(
        await page
          .locator("script")
          .evaluateAll((scripts) =>
            scripts.every((script) => Boolean(script.nonce?.length))
          )
      ).toBe(true);
      const image = await page
        .locator('meta[property="og:image"]')
        .first()
        .getAttribute("content");
      expect(image && new URL(image).origin).toBe(new URL(baseURL!).origin);
      await page.getByRole("link", { name: "Go to the start page" }).click();
      await expect(page).toHaveURL(`${baseURL}/`);
    }
    const sitemap = await page.request.get("/sitemap.xml");
    expect(await sitemap.text()).not.toContain("<lastmod>");
  });
});

test("narrow keyboard access to coverage and sign-in recovery without scripts", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    ...(baseURL ? { baseURL } : {}),
    javaScriptEnabled: false,
    viewport: { width: 320, height: 740 },
    colorScheme: "dark",
    locale: "de-DE",
  });
  try {
    const page = await context.newPage();
    await page.goto("/#coverage");
    const coverage = page
      .locator("#coverage summary")
      .filter({ hasText: "European Union" });
    await coverage.press("Enter");
    await expect(coverage).toBeFocused();
    await expect(page.getByText(/GDPR requests across 27 EU states/)).toBeVisible();
    await coverage.press("Space");
    await expect(page.getByText(/GDPR requests across 27 EU states/)).toBeHidden();
    await page.goto("/login?next=%2Frequests");
    await page.getByLabel("Your email address").fill("invalid");
    await page.getByRole("button", { name: "Send me a sign in link" }).press("Enter");
    await expect(page.locator("#email-error")).toBeVisible();
    await expect(page.locator("#email")).toHaveAccessibleDescription(/name@example.org/);
    await expect(page.locator('input[name="next"]')).toHaveValue("/requests");
    await page.goto("/login/error?error=Verification");
    await page.getByRole("link", { name: "Request a new link" }).press("Enter");
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/login/error?error=AccessDenied");
    await expect(page.getByText(/contact the operator of this instance/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Request a new link" })).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Back to the start page" })
    ).toBeVisible();
  } finally {
    await context.close();
  }
});
