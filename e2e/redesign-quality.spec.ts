import AxeBuilder from "@axe-core/playwright";

import { expect, test } from "./fixtures";
import { resetBrowserAuthenticationLimit } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

test.describe("theme, focus, touch targets and no-JS resilience", () => {
  test("explicit theme overrides OS preference, syncs theme-color and broadcasts across tabs", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      ...(baseURL ? { baseURL } : {}),
      colorScheme: "dark",
      viewport: { width: 1280, height: 900 },
    });
    try {
      const tab1 = await context.newPage();
      const tab2 = await context.newPage();

      await tab1.goto("/");
      await tab2.goto("/login");

      // Default system preference follows dark OS colorScheme
      await expect(tab1.locator("html")).toHaveAttribute("data-theme", "system");
      await expect(tab1.locator("html")).toHaveClass(/\bdark\b/);
      await expect(tab1.locator('meta[name="theme-color"]').first()).toHaveAttribute(
        "content",
        "#0a0a0a"
      );

      // Cycle System -> Light in tab 1; tab 2 updates via cross-tab sync
      await tab1.getByRole("button", { name: /Appearance: System/i }).click();
      await expect(tab1.locator("html")).toHaveAttribute("data-theme", "light");
      await expect(tab1.locator("html")).not.toHaveClass(/\bdark\b/);
      await expect(tab1.locator('meta[name="theme-color"]').first()).toHaveAttribute(
        "content",
        "#fafafa"
      );
      await expect(tab2.locator("html")).toHaveAttribute("data-theme", "light");
      await expect(tab2.locator("html")).not.toHaveClass(/\bdark\b/);
      await expect(tab2.locator('meta[name="theme-color"]').first()).toHaveAttribute(
        "content",
        "#fafafa"
      );

      // Reload preserves explicit Light override even while OS remains dark
      await tab1.reload();
      await expect(tab1.locator("html")).toHaveAttribute("data-theme", "light");
      await expect(tab1.locator("html")).not.toHaveClass(/\bdark\b/);
      await expect(tab1.locator('meta[name="theme-color"]').first()).toHaveAttribute(
        "content",
        "#fafafa"
      );

      // Cycle Light -> Dark -> System and verify live OS switch propagates
      await tab1.getByRole("button", { name: /Appearance: Light/i }).click();
      await expect(tab1.locator("html")).toHaveAttribute("data-theme", "dark");
      await expect(tab2.locator("html")).toHaveAttribute("data-theme", "dark");

      await tab1.getByRole("button", { name: /Appearance: Dark/i }).click();
      await expect(tab1.locator("html")).toHaveAttribute("data-theme", "system");
      await tab1.emulateMedia({ colorScheme: "light" });
      await expect(tab1.locator("html")).not.toHaveClass(/\bdark\b/);
      await expect(tab1.locator('meta[name="theme-color"]').first()).toHaveAttribute(
        "content",
        "#fafafa"
      );
    } finally {
      await context.close();
    }
  });

  test("JS-disabled pages hide inert theme toggle and respect server cookie and CSS system dark", async ({
    browser,
    baseURL,
  }) => {
    const originHost = new URL(baseURL!).hostname;
    const context = await browser.newContext({
      ...(baseURL ? { baseURL } : {}),
      javaScriptEnabled: false,
      colorScheme: "dark",
    });
    try {
      const page = await context.newPage();
      await page.goto("/");
      await expect(page.getByRole("button", { name: /Appearance:/i })).toHaveCount(0);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "system");
      const systemBg = await page.evaluate(
        () => getComputedStyle(document.body).backgroundColor
      );

      // Explicit light cookie overrides dark OS even without JavaScript
      await context.addCookies([
        { name: "bm_theme", value: "light", domain: originHost, path: "/" },
      ]);
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute(
        "content",
        "#fafafa"
      );
      const lightBg = await page.evaluate(
        () => getComputedStyle(document.body).backgroundColor
      );
      expect(lightBg).not.toBe(systemBg);
    } finally {
      await context.close();
    }
  });

  test("keyboard focus renders an opaque offset outline and both themes pass axe", async ({
    browser,
    baseURL,
  }) => {
    for (const theme of ["light", "dark"] as const) {
      const context = await browser.newContext({
        ...(baseURL ? { baseURL } : {}),
        colorScheme: theme,
        viewport: { width: 1440, height: 900 },
      });
      try {
        const page = await context.newPage();
        await page.goto("/login");
        const emailInput = page.getByLabel(/your email address/i);
        await emailInput.focus();
        await page.keyboard.press("Tab");
        const submit = page.getByRole("button", { name: /send me a sign in link/i });
        await expect(submit).toBeFocused();
        const outline = await submit.evaluate((el) => {
          const style = getComputedStyle(el);
          return {
            style: style.outlineStyle,
            width: parseFloat(style.outlineWidth),
            offset: parseFloat(style.outlineOffset),
          };
        });
        expect(outline.style).toBe("solid");
        expect(outline.width).toBeGreaterThanOrEqual(2);
        expect(outline.offset).toBeGreaterThanOrEqual(2);

        const axe = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(axe.violations).toEqual([]);
      } finally {
        await context.close();
      }
    }
  });

  test("touch-emulated viewports keep >= 44px targets and zero overflow at 320px and 375px", async ({
    browser,
    baseURL,
  }) => {
    for (const width of [320, 375]) {
      const context = await browser.newContext({
        ...(baseURL ? { baseURL } : {}),
        hasTouch: true,
        isMobile: true,
        viewport: { width, height: 844 },
      });
      try {
        const page = await context.newPage();
        await page.goto("/");
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(overflow).toBe(false);

        const toggle = page.getByRole("button", { name: /Appearance:/i });
        await expect(toggle).toBeVisible();
        const box = await toggle.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);

        const headerSignIn = page
          .locator("header")
          .getByRole("link", { name: "Sign in", exact: true });
        const headerSignInBox = await headerSignIn.boundingBox();
        expect(headerSignInBox).not.toBeNull();
        expect(headerSignInBox!.height).toBeGreaterThanOrEqual(44);

        const heroSignIn = page
          .getByRole("link", { name: /sign in with email/i })
          .first();
        const heroSignInBox = await heroSignIn.boundingBox();
        expect(heroSignInBox).not.toBeNull();
        expect(heroSignInBox!.height).toBeGreaterThanOrEqual(44);

        const axe = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(axe.violations).toEqual([]);
      } finally {
        await context.close();
      }
    }
  });
});
