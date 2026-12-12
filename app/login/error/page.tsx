/**
 * Sign in error screen.
 *
 * Auth.js redirects here with `?error=`. Each case gets an explanation in plain
 * language and a way forward. The copy never mentions whether an account
 * exists, so the page cannot be used to probe addresses.
 */
import type { Metadata } from "next";
import Link from "next/link";

import { SignInFrame } from "@/components/layout/sign-in";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { anonymousAuditActor, recordAudit } from "@/lib/audit/service";
import { readRequestContext } from "@/lib/auth/requestContext";
import { env } from "@/lib/config/env";
import { isPlaceholderSecurityContact } from "@/lib/config/site";
import { createLogger } from "@/lib/observability/logger";
import { consumePolicy, loginErrorPerIp } from "@/lib/rateLimit";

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

export const metadata: Metadata = {
  title: "Sign in did not work",
  description: "Explanation of why a sign in link could not be used.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

interface ErrorExplanation {
  title: string;
  detail: string;
  next: string;
}

/**
 * `Verification` covers all three token cases: already used, expired, or never
 * valid. Auth.js deletes the token when a link is opened, so a second click on
 * the same link is indistinguishable from an expired one.
 */
function explain(code: string | undefined): ErrorExplanation {
  switch (code) {
    case "Verification":
      return {
        title: "This sign in link no longer works",
        detail:
          "A sign-in link works once. This one may have expired or already been used.",
        next: "Request a new link and open it on the device you want to use.",
      };
    case "AccessDenied":
      return {
        title: "This account cannot be used to sign in",
        detail:
          "The account is suspended or scheduled for deletion, so no new session can be created for it.",
        next: isPlaceholderSecurityContact(env.SECURITY_CONTACT_EMAIL)
          ? "If you think this is a mistake, contact the operator of this instance."
          : `If you think this is a mistake, contact the operator of this instance at ${env.SECURITY_CONTACT_EMAIL}.`,
      };
    case "Configuration":
      return {
        title: "This instance is not configured correctly",
        detail:
          "A server configuration problem stopped sign-in before the link could be checked.",
        next: "The operator of this instance needs to check the server logs and the email configuration.",
      };
    default:
      return {
        title: "Signing in did not work",
        detail:
          "Something went wrong while checking the sign in link. The incident was written to the instance log.",
        next: "Request a new link. If it keeps failing, contact the operator of this instance.",
      };
  }
}

/**
 * Counts a failed sign in attempt per network. Repeated invalid tokens all land
 * on this page, so this is the cheapest place to slow down guessing. Returns
 * true when the network is over the limit.
 */
const KNOWN_AUTH_ERROR_CODES = new Set(["Verification", "AccessDenied", "Configuration"]);

function normalizeAuthErrorCode(code: unknown): string {
  return typeof code === "string" && KNOWN_AUTH_ERROR_CODES.has(code) ? code : "unknown";
}

async function countFailedAttempt(code: string | undefined): Promise<boolean> {
  const safeCode = normalizeAuthErrorCode(code);
  const context = await readRequestContext();
  const decision = await consumePolicy(
    loginErrorPerIp,
    context.ipHash ?? "unknown-network"
  );

  if (decision.allowed) {
    return false;
  }

  const subject = context.ipHash ?? "unknown-network";
  log.warn(
    { policy: loginErrorPerIp.name, authErrorCode: safeCode },
    "Login error page rate limit exceeded"
  );
  if (shouldAuditLoginErrorLimit(subject)) {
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
        authErrorCode: safeCode,
        retryAfterSeconds: decision.retryAfterSeconds,
      },
    });
  }

  return true;
}

export default async function LoginErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const { error: rawError } = await searchParams;
  const error = typeof rawError === "string" ? rawError : undefined;
  const explanation = explain(error);
  const throttled = await countFailedAttempt(error);

  return (
    <SignInFrame title={explanation.title} description={explanation.detail}>
      {throttled ? (
        <Alert variant="destructive">
          <AlertTitle>Too many failed attempts from this network</AlertTitle>
          <AlertDescription>Wait about an hour before trying again.</AlertDescription>
        </Alert>
      ) : (
        <div className="space-y-4">
          <p className="border-l-2 border-foreground/30 pl-4 text-sm leading-6 [overflow-wrap:anywhere]">
            {explanation.next}
          </p>
          {error !== "AccessDenied" && error !== "Configuration" && (
            <Button asChild className="w-full">
              <Link href="/login">Request a new link</Link>
            </Button>
          )}
        </div>
      )}
    </SignInFrame>
  );
}
