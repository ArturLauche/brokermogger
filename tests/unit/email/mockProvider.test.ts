/**
 * The mock provider is the guarantee that a development instance never sends a
 * real email. These tests check the outbox, the written file and the fact that
 * the result is reported as not dispatched.
 */
import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearMockOutbox, getMockOutbox, MockEmailProvider } from "@/lib/email";

const provider = new MockEmailProvider();

beforeEach(() => {
  clearMockOutbox();
});

afterEach(async () => {
  // Other test files can be writing their own local mail at the same time.
  await Promise.all(
    getMockOutbox().map((entry) =>
      entry.filePath ? rm(entry.filePath, { force: true }) : Promise.resolve()
    )
  );
});

describe("mock email provider", () => {
  it("captures both sign-in formats in the outbox without dispatching them", async () => {
    const url =
      "https://brokermogger.example.invalid/api/auth/callback/magic-link?callbackUrl=%2Fbrokers%3Fsearch%3DSynthetic%26page%3D2&token=preview-only&email=reader%40example.invalid";
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    const result = await provider.sendMagicLinkEmail({
      to: { address: "reader@example.invalid" },
      url,
      expiresAt,
      requestIpHint: 'Test <location> & "browser"',
    });

    expect(result.provider).toBe("MOCK");
    expect(result.dispatched).toBe(false);
    expect(result.suppressionReason).toBe("mock_provider");
    expect(result.providerMessageId).toBeNull();

    const outbox = getMockOutbox();
    expect(outbox).toHaveLength(1);
    const { message, filePath } = outbox[0]!;
    expect(message).toMatchObject({
      purpose: "MAGIC_LINK",
      to: { address: "reader@example.invalid" },
      subject: "Your Brokermogger sign in link",
      idempotencyKey: `magic-link-${createHash("sha256").update(url).digest("hex").slice(0, 32)}`,
      tags: { purpose: "magic_link" },
    });
    expect(message.text).toContain(`Sign in to Brokermogger:\n${url}\n`);
    expect(message.text).toContain('Requested from: Test <location> & "browser"');
    expect(message.html).toContain("Sign in to Brokermogger</a>");
    expect(message.html).toContain("copy and paste this link");
    expect(message.html).toContain(
      "Requested from: Test &lt;location&gt; &amp; &quot;browser&quot;"
    );
    expect(message.html).not.toMatch(/<img\b|\b(?:src|srcset)=/i);
    const expiry = `This link works once and expires in about 15 minutes (${expiresAt
      .toISOString()
      .slice(0, 16)
      .replace("T", " ")} UTC).`;
    for (const body of [message.text, message.html]) {
      expect(body).toContain(expiry);
      expect(body).toContain(
        "If you did not request this link, you can ignore this email."
      );
    }
    expect(await readFile(filePath ?? "", "utf8")).toContain(
      `${message.text}\n\n--- html part ---\n${message.html}`
    );
  });

  it("writes a readable file into MOCK_EMAIL_DIR", async () => {
    await provider.sendNotificationEmail({
      to: { address: "ada@example.org" },
      subject: "A broker answered",
      text: "One of your requests received a response.",
      notificationId: "notification-1",
    });

    const entry = getMockOutbox()[0];
    expect(entry?.filePath).toBeTruthy();

    const content = await readFile(entry?.filePath ?? "", "utf8");
    expect(content).toContain("Subject: A broker answered");
    expect(content).toContain("To: ada@example.org");
    expect(content).toContain("X-Brokermogger-Purpose: NOTIFICATION");
    expect(content).toContain("One of your requests received a response.");
  });

  it("clears the outbox on request", async () => {
    await provider.sendNotificationEmail({
      to: { address: "ada@example.org" },
      subject: "A broker answered",
      text: "One of your requests received a response.",
      notificationId: "notification-2",
    });

    expect(getMockOutbox()).toHaveLength(1);
    const file = getMockOutbox()[0]?.filePath;
    clearMockOutbox();
    expect(getMockOutbox()).toHaveLength(0);
    if (file) await rm(file, { force: true });
  });

  it("refuses a magic link for an invalid address", async () => {
    await expect(
      provider.sendMagicLinkEmail({
        to: { address: "not-an-address" },
        url: "http://localhost:3000/api/auth/callback/magic-link?token=abc",
        expiresAt: new Date(Date.now() + 60_000),
      })
    ).rejects.toMatchObject({ code: "UNSAFE_INPUT" });

    expect(getMockOutbox()).toHaveLength(0);
  });
});
