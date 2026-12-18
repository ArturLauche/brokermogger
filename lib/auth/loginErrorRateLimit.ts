/**
 * Failed sign-in verification throttle.
 *
 * The network bucket is consumed on the actual failure event — the Auth.js
 * callback redirecting to the error page with `error=Verification` — never on
 * error page views. Link spam therefore cannot burn another visitor's budget,
 * and guessing attempts are counted whether or not the redirect is followed.
 * The error page only reads the bucket to explain an active throttle.
 */
import { anonymousAuditActor, recordAudit } from "@/lib/audit/service";
import { createLogger } from "@/lib/observability/logger";
import { checkPolicy, consumePolicy, loginErrorPerIp } from "@/lib/rateLimit";

import { readRequestContext } from "./requestContext";

const log = createLogger("auth.login_error");

const LOGIN_ERROR_AUDIT_WINDOW_MS = 60_000;
const MAX_LOGIN_ERROR_AUDIT_KEYS = 1_000;
const recentLoginErrorAudits = new Map<string, number>();

function shouldAuditLoginErrorLimit(key: string, now = Date.now()): boolean {
  const last = recentLoginErrorAudits.get(key);
  if (last !== undefined && now - last < LOGIN_ERROR_AUDIT_WINDOW_MS) return false;
  if (recentLoginErrorAudits.size >= MAX_LOGIN_ERROR_AUDIT_KEYS) {
    const oldest = recentLoginErrorAudits.keys().next().value;
    if (oldest !== undefined) recentLoginErrorAudits.delete(oldest);
  }
  recentLoginErrorAudits.set(key, now);
  return true;
}

/**
 * Counts one failed token verification against the network budget. Never
 * throws: throttling must not break the sign-in response itself.
 */
export async function consumeFailedVerificationAttempt(): Promise<void> {
  try {
    const context = await readRequestContext();
    const subject = context.ipHash ?? "unknown-network";
    const decision = await consumePolicy(loginErrorPerIp, subject);
    if (decision.allowed) return;
    log.warn({ policy: loginErrorPerIp.name }, "Failed sign in rate limit exceeded");
    if (!shouldAuditLoginErrorLimit(subject)) return;
    await recordAudit({
      actor: anonymousAuditActor(context.requestId, {
        ipHash: context.ipHash,
        userAgentHash: context.userAgentHash,
      }),
      action: "system.rate_limit_hit",
      resourceType: "instance",
      outcome: "DENIED",
      reason: "Too many failed sign in attempts from one network.",
      metadata: {
        policy: loginErrorPerIp.name,
        authErrorCode: "Verification",
        retryAfterSeconds: decision.retryAfterSeconds,
      },
    });
  } catch (error) {
    log.warn({ err: error }, "Could not count a failed sign in attempt");
  }
}

/** Read-only bucket state for the error page explanation. Never throws. */
export async function isLoginErrorThrottled(): Promise<boolean> {
  try {
    const context = await readRequestContext();
    const decision = await checkPolicy(
      loginErrorPerIp,
      context.ipHash ?? "unknown-network"
    );
    return !decision.allowed;
  } catch {
    return false;
  }
}
