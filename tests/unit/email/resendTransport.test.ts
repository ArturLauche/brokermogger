import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";

import { resetEnvCacheForTests } from "@/lib/config/env";
import { ResendEmailProvider } from "@/lib/email/providers/resend";
import {
  dispatchThroughResend,
  resetResendClientForTests,
} from "@/lib/email/providers/resendTransport";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetEnvCacheForTests();
  resetResendClientForTests();
});

it("posts both magic-link alternatives with the original idempotency key and purpose", async () => {
  vi.stubEnv("RESEND_API_KEY", "test-provider-key");
  resetEnvCacheForTests();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(Response.json({ id: "synthetic-message" }));
  vi.stubGlobal("fetch", fetch);

  const address = "reader@example.invalid";
  const url =
    "https://brokermogger.example.invalid/api/auth/callback/magic-link?token=preview-only&email=reader%40example.invalid";
  await expect(
    new ResendEmailProvider().sendMagicLinkEmail({
      to: { address },
      url,
      expiresAt: new Date(Date.now() + 15 * 60_000),
    })
  ).resolves.toMatchObject({
    provider: "RESEND",
    providerMessageId: "synthetic-message",
  });

  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/\/emails$/),
    expect.objectContaining({ method: "POST" })
  );
  const request = fetch.mock.calls[0]?.[1];
  const digest = createHash("sha256").update(url).digest("hex").slice(0, 32);
  expect(new Headers(request?.headers).get("Idempotency-Key")).toBe(
    `magic-link-${digest}`
  );
  expect(JSON.parse(String(request?.body))).toMatchObject({
    to: address,
    text: expect.stringContaining(`\n${url}\n`),
    html: expect.stringContaining(">Sign in to Brokermogger</a>"),
    headers: { "X-Brokermogger-Purpose": "MAGIC_LINK" },
    tags: expect.arrayContaining([{ name: "purpose", value: "magic_link" }]),
  });
});

it("aborts the SDK HTTP request at the send deadline and preserves its idempotency key", async () => {
  vi.stubEnv("RESEND_API_KEY", "test-provider-key");
  const controller = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
  const fetch = vi.fn(async (_url: string, { signal }: RequestInit) => {
    if (!signal) throw new Error("Missing request abort signal");
    signal.throwIfAborted();
    return new Promise<Response>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });
  vi.stubGlobal("fetch", fetch);

  const send = dispatchThroughResend({
    from: "privacy@example.invalid",
    message: {
      to: { address: "recipient@example.invalid" },
      subject: "Notification",
      text: "A broker answered your request.",
      purpose: "NOTIFICATION",
      idempotencyKey: "notification-test-key",
    },
  });
  controller.abort(new DOMException("The operation timed out", "TimeoutError"));

  await expect(send).rejects.toMatchObject({
    code: "EMAIL_FAILED",
    message: "The email provider did not respond before the send timed out.",
  });
  expect(timeout).toHaveBeenCalledWith(30_000);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/\/emails$/),
    expect.objectContaining({ method: "POST", signal: controller.signal })
  );
  const headers = new Headers(fetch.mock.calls[0]?.[1].headers);
  expect(headers.get("Idempotency-Key")).toBe("notification-test-key");
});
