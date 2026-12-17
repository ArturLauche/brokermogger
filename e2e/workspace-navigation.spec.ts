import { randomUUID } from "node:crypto";
import { expect, test } from "./fixtures";
import { fillProfile, resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

test("keyboard navigation gives stable pending feedback and preserves request history", async ({
  page,
}) => {
  const email = "navigate-" + randomUUID() + "@example.org";
  await signIn(page, email);
  await page.goto("/onboarding");
  await fillProfile(page, email, "Alex Navigation");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page
    .getByRole("navigation", { name: "Main", exact: true })
    .getByRole("link", { name: "Requests", exact: true })
    .press("Enter");
  const requestFilter = page.getByRole("searchbox", {
    name: "Broker name or request reference",
    exact: true,
  });
  const brokerSearch = page.getByRole("searchbox", {
    name: "Find a broker",
    exact: true,
  });
  const expectRequestList = async () => {
    await expect(page).toHaveURL("/requests");
    await expect(requestFilter).toBeVisible();
    await expect(requestFilter).toBeEditable();
  };
  const expectComposer = async () => {
    await expect(page).toHaveURL("/requests/new");
    await expect(brokerSearch).toBeVisible();
    await expect(brokerSearch).toBeEditable();
  };
  await expectRequestList();

  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === "/requests/new",
    async (route) => {
      await gate;
      await route.continue();
    }
  );
  const primary = page.locator("main [data-slot=page-header] a[href='/requests/new']");
  const announcement = page.locator(
    '[data-slot="navigation-announcement"][aria-live="polite"]'
  );
  const spinner = primary.locator('[data-slot="link-pending-indicator"]');
  await expect(announcement).toBeEmpty();
  await expect(spinner).toHaveCount(0);
  const before = await primary.boundingBox();
  expect(before).not.toBeNull();
  const activate = primary.press("Enter");
  try {
    await expect(spinner).toBeVisible();
    await expect(announcement).toHaveText("Loading screen");
    await expect(primary).toHaveAccessibleName("Start a new request");
    expect(await primary.boundingBox()).toEqual(before);
  } finally {
    release();
    await activate;
  }
  await expectComposer();
  await expect(announcement).toBeEmpty();
  await page.goBack();
  await expectRequestList();
  await page.goForward();
  await expectComposer();
  await page.goto("/requests?cursor=not-a-valid-cursor");
  await expect(page.getByText("Invalid filters or page link")).toBeVisible();
  await page
    .getByRole("link", { name: "Reset filters and open first page" })
    .press("Enter");
  await expectRequestList();
  expect((await page.goto("/requests/" + randomUUID()))?.status()).toBe(404);
});

test("signed-out navigation temporarily redirects to login with the full return destination", async ({
  request,
  baseURL,
}) => {
  const destination = "/requests/new?mode=practice";
  const expectedLogin = new URL("/login", baseURL);
  expectedLogin.searchParams.set("next", destination);
  const signedOut = await request.get(destination, { maxRedirects: 0 });
  expect(signedOut.status()).toBe(307);
  expect(new URL(signedOut.headers().location!, signedOut.url()).href).toBe(
    expectedLogin.href
  );
});
