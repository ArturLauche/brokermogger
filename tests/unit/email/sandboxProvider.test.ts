import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_SUBJECT_LENGTH } from "@/lib/security/sanitize";

const mocks = vi.hoisted(() => ({
  dispatchThroughResend: vi.fn(),
  env: {
    ALLOW_EXTERNAL_SENDING: true,
    EMAIL_PROVIDER: "sandbox",
    EMAIL_FROM: "Brokermogger <privacy@example.org>",
    EMAIL_REPLY_TO: "privacy@example.org",
    EMAIL_SANDBOX_REDIRECT_TO: "sandbox@example.org",
    RESEND_RECEIVING_DOMAIN: undefined,
    APP_ENV: "test",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  },
}));

vi.mock("@/lib/config/env", () => ({ env: mocks.env }));
vi.mock("@/lib/email/providers/resendTransport", () => ({
  dispatchThroughResend: mocks.dispatchThroughResend,
}));

const { SandboxEmailProvider, SANDBOX_SUBJECT_PREFIX } =
  await import("@/lib/email/providers/sandbox");

beforeEach(() => {
  vi.resetAllMocks();
  mocks.dispatchThroughResend.mockResolvedValue("re_sandbox_123");
});

describe("SandboxEmailProvider", () => {
  it("accepts a valid 200-character subject after adding the sandbox prefix", async () => {
    const provider = new SandboxEmailProvider();
    const maxSubject = "A".repeat(MAX_SUBJECT_LENGTH);

    const result = await provider.sendEmail({
      to: { address: "broker@example.org" },
      subject: maxSubject,
      text: "Please delete my personal data.",
      purpose: "BROKER_REQUEST",
      idempotencyKey: "sandbox-max-subject-test",
    });

    expect(result.dispatched).toBe(true);
    expect(result.provider).toBe("SANDBOX");
    expect(mocks.dispatchThroughResend).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient: "sandbox@example.org",
        subject: `${SANDBOX_SUBJECT_PREFIX} ${maxSubject}`,
      })
    );
  });
});
