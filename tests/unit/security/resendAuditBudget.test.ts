import { afterEach, expect, it, vi } from "vitest";

const { context, audit } = vi.hoisted(() => ({ context: vi.fn(), audit: vi.fn() }));

vi.mock("@/lib/config/env", () => ({
  env: { RESEND_WEBHOOK_SECRET: "synthetic-webhook-secret", LOG_LEVEL: "silent" },
}));
vi.mock("@/lib/auth/requestContext", () => ({ readRequestContext: context }));
vi.mock("@/lib/audit/service", () => ({
  anonymousAuditActor: vi.fn(),
  recordSecurityEvent: audit,
}));
vi.mock("@/lib/jobs/emailWebhook", () => ({ storeAndQueueEmailWebhook: vi.fn() }));

import { POST } from "@/app/api/webhooks/resend/route";

afterEach(() => vi.restoreAllMocks());

it("caps audit writes across distinct networks and resumes in the next window", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(120_000);
  const request = new Request("https://example.invalid/api/webhooks/resend", {
    method: "POST",
  });
  for (let index = 0; index < 1100; index += 1) {
    context.mockResolvedValue({ ipHash: `network-${index}` });
    expect((await POST(request)).status).toBe(400);
  }
  expect(audit).toHaveBeenCalledTimes(60);
  clock.mockReturnValue(180_000);
  await POST(request);
  expect(audit).toHaveBeenCalledTimes(61);
});
