import { expect, test, type APIRequestContext } from "@playwright/test";

import { renderBrandIcon } from "../app/_icons/render-brand-icon";

async function expectedIcon(size: number) {
  return Buffer.from(await renderBrandIcon({ width: size, height: size }).arrayBuffer());
}

async function getIcon(request: APIRequestContext, href: string, type: string) {
  const response = await request.get(href, { maxRedirects: 0 });
  expect(response.status(), href).toBe(200);
  expect(response.headers()["content-type"], href).toBe(type);
  expect(response.headers()["cache-control"], href).toMatch(
    /^(public, max-age=0, must-revalidate|no-cache, no-store)$/
  );
  return response.body();
}

function pngSize(bytes: Buffer) {
  expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

test("the landing page serves matching favicon artwork and a touch icon", async ({
  page,
  request,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  const landing = await page.goto("/");
  expect(landing?.status()).toBe(200);

  const links = await page
    .locator('head link[rel="icon"], head link[rel="apple-touch-icon"]')
    .evaluateAll((icons: HTMLLinkElement[]) =>
      icons.map((icon) => [
        icon.rel,
        icon.getAttribute("href"),
        icon.type,
        icon.sizes.value,
      ])
    );
  expect(links).toEqual([
    [
      "icon",
      expect.stringMatching(/^\/favicon\.ico\?.+$/),
      "image/x-icon",
      expect.stringMatching(/^(16x16|32x32|48x48|128x128)$/),
    ],
    ["icon", expect.stringMatching(/^\/icon\?.+$/), "image/png", "128x128"],
    [
      "apple-touch-icon",
      expect.stringMatching(/^\/apple-icon\?.+$/),
      "image/png",
      "180x180",
    ],
  ]);

  const [ico, linkedIco, png, applePng] = await Promise.all([
    getIcon(request, "/favicon.ico", "image/x-icon"),
    getIcon(request, links[0]![1]!, "image/x-icon"),
    getIcon(request, links[1]![1]!, "image/png"),
    getIcon(request, links[2]![1]!, "image/png"),
  ]);
  expect(linkedIco.equals(ico)).toBe(true);
  expect(ico.readUInt16LE(0)).toBe(0);
  expect(ico.readUInt16LE(2)).toBe(1);
  const sizes = [16, 32, 48, 128];
  expect(ico.readUInt16LE(4)).toBe(sizes.length);

  // An ICO directory starts after a six-byte header and uses 16 bytes per frame.
  for (const [index, size] of sizes.entries()) {
    const entry = 6 + index * 16;
    expect([ico[entry], ico[entry + 1]]).toEqual([size, size]);
    const offset = ico.readUInt32LE(entry + 12);
    const length = ico.readUInt32LE(entry + 8);
    const frame = ico.subarray(offset, offset + length);
    expect(pngSize(frame)).toEqual([size, size]);
    expect(frame.equals(await expectedIcon(size)), "ICO frame " + size).toBe(true);
    if (size === 128) expect(png.equals(frame)).toBe(true);
  }
  expect(pngSize(applePng)).toEqual([180, 180]);
  expect(applePng.equals(await expectedIcon(180))).toBe(true);

  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  const darkLinks = await page
    .locator('head link[rel="icon"], head link[rel="apple-touch-icon"]')
    .evaluateAll((icons: HTMLLinkElement[]) =>
      icons.map((icon) => icon.getAttribute("href"))
    );
  expect(darkLinks).toEqual(links.map((link) => link[1]));
  expect((await getIcon(request, darkLinks[1]!, "image/png")).equals(png)).toBe(true);
});
