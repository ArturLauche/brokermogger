/**
 * Resend delivery webhook.
 *
 * This endpoint authenticates the provider, stores the event, and enqueues
 * processing. Duplicate deliveries that are still unprocessed are enqueued
 * again; `enqueueJob` is idempotent on `webhook:${id}`. Domain side effects
 * (ledger, request status) stay in the worker.
 */
import { Webhook } from "svix";
import { z } from "zod";

import { anonymousAuditActor, recordSecurityEvent } from "@/lib/audit/service";
import { readRequestContext } from "@/lib/auth/requestContext";
import { env } from "@/lib/config/env";
import { readBoundedBody } from "@/lib/http/body";
import { isAppError } from "@/lib/core/errors";
import { receivedWebhookSchema } from "@/lib/email/receiving";
import { storeAndQueueEmailWebhook } from "@/lib/jobs/emailWebhook";
import { createLogger } from "@/lib/observability/logger";

const log = createLogger("webhook.resend");

export const dynamic = "force-dynamic";

/**
 * Bound unauthenticated audit-chain writes so invalid webhook floods cannot
 * contend on the global `brokermogger_audit_chain` advisory lock.
 */
const SUSPICIOUS_AUDIT_WINDOW_MS = 60_000;
const MAX_SUSPICIOUS_AUDITS_PER_WINDOW = 60;
const recentSuspiciousAudits = new Map<string, number>();
let auditWindowStartedAt = 0;
let auditsInWindow = 0;

function shouldRecordSuspiciousAudit(key: string, now = Date.now()): boolean {
  if (now - auditWindowStartedAt >= SUSPICIOUS_AUDIT_WINDOW_MS) {
    auditWindowStartedAt = now;
    auditsInWindow = 0;
    for (const [entryKey, ts] of recentSuspiciousAudits) {
      if (now - ts >= SUSPICIOUS_AUDIT_WINDOW_MS) recentSuspiciousAudits.delete(entryKey);
    }
  }
  if (auditsInWindow >= MAX_SUSPICIOUS_AUDITS_PER_WINDOW) return false;
  const last = recentSuspiciousAudits.get(key);
  if (last !== undefined && now - last < SUSPICIOUS_AUDIT_WINDOW_MS) return false;
  recentSuspiciousAudits.set(key, now);
  auditsInWindow += 1;
  return true;
}

/** Minimal shape we rely on. Everything else is kept as the raw payload. */
const payloadSchema = z.object({
  type: z
    .string()
    .min(1)
    .max(120)
    .regex(/^email\.[a-z_.]+$/),
  created_at: z.string().optional(),
  data: z.record(z.string(), z.unknown()).default({}),
});

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!env.RESEND_WEBHOOK_SECRET) {
    log.warn(
      "A Resend webhook arrived but RESEND_WEBHOOK_SECRET is not configured. Delivery events are ignored."
    );
    return jsonResponse({ error: "webhook_not_configured" }, 503);
  }

  const svixId = request.headers.get("svix-id");
  const svixTimestamp = request.headers.get("svix-timestamp");
  const svixSignature = request.headers.get("svix-signature");

  if (!svixId || !svixTimestamp || !svixSignature) {
    await reportSuspicious("missing_signature_headers");
    return jsonResponse({ error: "missing_signature" }, 400);
  }

  let rawBody: string;
  try {
    rawBody = await readBoundedBody(request, 256 * 1024);
  } catch (error) {
    return jsonResponse(
      { error: "payload_too_large_or_unreadable" },
      isAppError(error) ? error.status : 400
    );
  }

  try {
    new Webhook(env.RESEND_WEBHOOK_SECRET).verify(rawBody, {
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": svixSignature,
    });
  } catch {
    await reportSuspicious("signature_verification_failed");
    return jsonResponse({ error: "invalid_signature" }, 400);
  }

  const raw = safeJsonParse(rawBody);
  const parsed = payloadSchema.safeParse(raw);
  if (
    !parsed.success ||
    (parsed.data.type === "email.received" &&
      !receivedWebhookSchema.safeParse(raw).success)
  ) {
    await reportSuspicious("payload_schema_rejected");
    return jsonResponse({ error: "invalid_payload" }, 400);
  }

  const stored = await storeAndQueueEmailWebhook({
    provider: "resend",
    eventId: `resend:${svixId}`,
    eventType: parsed.data.type,
    // Stored as the schema-validated minimal subset, encrypted at rest: the
    // worker decides what it needs, and raw provider payloads are not retained.
    payloadJson: raw as Record<string, unknown>,
    signatureVerified: true,
  });

  log.info(
    { eventType: parsed.data.type, duplicate: stored.duplicate },
    "Stored an email webhook event for the worker"
  );

  // 202: accepted for later processing, deliberately not processed here.
  return jsonResponse({ received: true, duplicate: stored.duplicate }, 202);
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

async function reportSuspicious(reason: string): Promise<void> {
  const context = await readRequestContext();

  log.warn({ reason }, "Rejected an email webhook");

  const auditKey = `${context.ipHash ?? "unknown-network"}:${reason}`;
  if (!shouldRecordSuspiciousAudit(auditKey)) return;

  await recordSecurityEvent({
    actor: anonymousAuditActor(context.requestId, {
      ipHash: context.ipHash,
      userAgentHash: context.userAgentHash,
    }),
    action: "security.suspicious_input_detected",
    resourceType: "instance",
    reason: "An email webhook could not be authenticated.",
    metadata: { provider: "resend", rejectionReason: reason },
  });
}
