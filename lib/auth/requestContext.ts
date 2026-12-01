/**
 * Request context for actors and audit entries.
 *
 * This is one of the few modules under `lib/**` that touches `next/*`: building
 * an `ActorContext` requires the incoming request headers, and only the
 * framework can provide them. ESLint allows `next/*` only inside `lib/auth/**`
 * for that reason. Everything derived from a header is hashed immediately, so
 * no raw IP address or user agent string is ever passed on.
 */
import { headers } from "next/headers";
import { isIP } from "node:net";

import type { UserRole } from "@prisma/client";

import { createLogger } from "@/lib/observability/logger";
import { env } from "@/lib/config/env";
import type { ActorContext } from "@/lib/permissions/actor";
import { blindIndex, hashContextValue } from "@/lib/security/crypto";
import { currentMagicLinkContext } from "./magicLinkContext";

const log = createLogger("auth.context");

/** Blind index scope for account email addresses, shared with the audit trail. */
export const USER_EMAIL_INDEX_SCOPE = "user:email";

export interface HashedRequestContext {
  requestId: string;
  ipHash: string | null;
  userAgentHash: string | null;
}

/**
 * Opt-in trust in one ingress-overwritten header. An appended forwarding chain
 * cannot prove which hop is the client, so it uses the shared unknown bucket.
 * The operator must prevent direct ingress and overwrite this header at the
 * trusted proxy; AUTH_TRUST_HOST does not establish that IP trust boundary.
 */
function expandIpv6Groups(canonical: string): string[] | null {
  const [leftRaw, rightRaw, extra] = canonical.split("::");
  if (extra !== undefined) return null;
  const left = leftRaw ? leftRaw.split(":") : [];
  const right = rightRaw ? rightRaw.split(":") : [];
  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;
  if (rightRaw === undefined && missing !== 0) return null;
  return [...left, ...Array<string>(missing).fill("0"), ...right].map((g) =>
    g.padStart(4, "0")
  );
}

export function clientIpFromHeaders(
  headerList: Headers,
  trustedHeader = env.TRUSTED_PROXY_IP_HEADER
): string | null {
  if (trustedHeader === "none") return null;
  const value = headerList.get(trustedHeader)?.trim();
  if (!value || !isIP(value)) return null;
  if (isIP(value) === 4) return value;
  try {
    // URL parsing canonicalises equivalent IPv6 spellings before hashing.
    const canonical = new URL(`http://[${value}]/`).hostname.slice(1, -1);
    // Normalise IPv4-mapped IPv6 addresses (::ffff:a.b.c.d -> a.b.c.d) so both
    // share one rate-limit bucket.
    const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(canonical);
    if (mapped) {
      const hi = Number.parseInt(mapped[1]!, 16);
      const lo = Number.parseInt(mapped[2]!, 16);
      return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
    // Bucket IPv6 callers by /64 prefix to prevent lower-64-bit address rotation.
    const groups = expandIpv6Groups(canonical);
    if (!groups) return canonical;
    return `${groups.slice(0, 4).join(":")}::/64`;
  } catch {
    return null;
  }
}

export function requestContextFromHeaders(headerList: Headers): HashedRequestContext {
  return {
    requestId: crypto.randomUUID(),
    ipHash: hashContextValue(clientIpFromHeaders(headerList)),
    userAgentHash: hashContextValue(headerList.get("user-agent")),
  };
}

/**
 * Reads and hashes the request context. Returns null hashes when there is no
 * request scope, for example inside a background job, so callers never have to
 * special case the worker.
 */
export async function readRequestContext(): Promise<HashedRequestContext> {
  const context = currentMagicLinkContext();
  if (context) return context;
  const requestId = crypto.randomUUID();

  try {
    const headerList = await headers();
    return requestContextFromHeaders(headerList);
  } catch {
    log.debug("No request scope available, continuing without request context");
    return { requestId, ipHash: null, userAgentHash: null };
  }
}

export function emailIndexFor(email: string | null | undefined): string | null {
  if (!email) {
    return null;
  }
  return blindIndex(email, USER_EMAIL_INDEX_SCOPE, "email");
}

/**
 * Builds an `ActorContext` for a signed in user. Never carries a raw email
 * address or IP: only the blind index and the hashed request context.
 */
export function buildUserActor(input: {
  userId: string;
  role: UserRole;
  email: string | null;
  sessionId: string | null;
  context: HashedRequestContext;
}): ActorContext {
  return {
    userId: input.userId,
    role: input.role,
    emailIndex: emailIndexFor(input.email),
    sessionId: input.sessionId,
    requestId: input.context.requestId,
    ipHash: input.context.ipHash,
    userAgentHash: input.context.userAgentHash,
    adminGrant: null,
    isSystem: false,
  };
}
