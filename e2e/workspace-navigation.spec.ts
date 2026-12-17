import { randomUUID } from "node:crypto";
import { expect, test } from "./fixtures";
import { fillProfile, resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.beforeAll(resetBrowserAuthenticationLimit);

test("keyboard navigation gives stable pending feedback without changing history or HTTP errors", async ({
  page,
  request,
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
  await expect(page.getByRole("searchbox")).toBeVisible();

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
  await expect(primary.getByRole("status")).toBeEmpty();
  const before = await primary.boundingBox();
  expect(before).not.toBeNull();
  const activate = primary.press("Enter");
  try {
    await expect(primary.getByRole("status")).toHaveText("Loading screen");
    expect(await primary.boundingBox()).toEqual(before);
  } finally {
    release();
    await activate;
  }
  await expect(
    page.getByRole("heading", { name: "Start a privacy request" })
  ).toBeVisible();
  await expect(page.getByText("Loading screen", { exact: true })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("searchbox")).toBeVisible();
  await page.goForward();
  await expect(
    page.getByRole("heading", { name: "Start a privacy request" })
  ).toBeVisible();
  await page.goto("/requests?cursor=not-a-valid-cursor");
  await expect(page.getByText("Invalid filters or page link")).toBeVisible();
  await page
    .getByRole("link", { name: "Reset filters and open first page" })
    .press("Enter");
  await expect(page.getByRole("searchbox")).toBeVisible();
  expect((await page.goto("/requests/" + randomUUID()))?.status()).toBe(404);
  const signedOut = await request.get("/requests/new", { maxRedirects: 0 });
  expect([302, 303, 307, 308]).toContain(signedOut.status());
  expect(new URL(signedOut.headers().location!, page.url()).pathname).toBe("/login");
});
