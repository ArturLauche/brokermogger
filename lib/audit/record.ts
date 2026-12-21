/**
 * Mandatory audit entry writer. The caller supplies the append port so one-shot
 * database jobs use the same scrubbed, hash-chained format without loading the
 * application's database singleton or configured logger.
 */
import type { ActorType, AuditOutcome, UserRole } from "@prisma/client";

import { AppError } from "@/lib/core/errors";
import type { AuditLogAppender } from "@/lib/db/repositories/auditAppend";
import type { ActorContext } from "@/lib/permissions/actor";
import { chainHash } from "@/lib/security/crypto";
import { isAuditAction, type AuditAction, type AuditResourceType } from "./actions";
import { auditCanonicalPayload } from "./hash";

/**
 * Actor for events that happen before or without a session, for example a
 * magic link request. `userId` stays null so that the row cannot be mistaken
 * for an authenticated action.
 */
export interface AnonymousAuditActor {
  kind: "anonymous";
  requestId: string;
  ipHash: string | null;
  userAgentHash: string | null;
  /** Optional blind index of the address the request was made for. */
  emailIndex: string | null;
  /** Known user the event relates to, if the lookup already happened. */
  subjectUserId: string | null;
}

export type AuditActor = ActorContext | AnonymousAuditActor;

export function anonymousAuditActor(
  requestId: string,
  context: {
    ipHash?: string | null;
    userAgentHash?: string | null;
    emailIndex?: string | null;
    subjectUserId?: string | null;
  } = {}
): AnonymousAuditActor {
  return {
    kind: "anonymous",
    requestId,
    ipHash: context.ipHash ?? null,
    userAgentHash: context.userAgentHash ?? null,
    emailIndex: context.emailIndex ?? null,
    subjectUserId: context.subjectUserId ?? null,
  };
}

export interface RecordAuditInput {
  actor: AuditActor;
  action: AuditAction;
  resourceType: AuditResourceType;
  resourceId?: string | null;
  targetUserId?: string | null;
  outcome?: AuditOutcome;
  /** Short, non-sensitive explanation shown in the admin console. */
  reason?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AuditEntry {
  id: string;
  sequence: bigint;
  hash: string;
  prevHash: string | null;
  createdAt: Date;
}

// ---------------------------------------------------------------------------
// Metadata scrubbing
// ---------------------------------------------------------------------------

/**
 * Key fragments that must never appear in audit metadata. Matching is done on
 * the lowercased key, so `contactEmail` and `invited_email` are both caught.
 */
const DENIED_KEY_FRAGMENTS = [
  "email",
  "mail",
  "address",
  "phone",
  "name",
  "token",
  "secret",
  "password",
  "credential",
  "authorization",
  "cookie",
  "apikey",
  "identifier",
  "value",
  "plaintext",
  "body",
  "subject",
  "ip",
  "useragent",
  "signature",
  "dob",
  "birth",
] as const;

/**
 * Keys that are safe even though they contain a denied fragment, because they
 * only ever carry a masked preview, a blind index or an enum value.
 */
const ALLOWED_KEYS = new Set(
  [
    "maskedEmail",
    "maskedRecipient",
    "maskedPhone",
    "maskedName",
    "maskedPreview",
    "emailIndex",
    "emailPurpose",
    "emailProvider",
    "emailStatus",
    "identifierType",
    "identifierCount",
    "resourceName",
    "settingKey",
    "subjectHash",
    "bodyHash",
    "tokenHash",
    "ipHash",
    "userAgentHash",
    "signatureVerified",
  ].map((key) => key.toLowerCase())
);

/** Values shaped like an identifier are dropped regardless of their key. */
const EMAIL_LIKE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/;
const PHONE_LIKE = /(?:\+|\b00)\d[\d\s()-]{6,}/;
const LONG_OPAQUE_TOKEN = /^[A-Za-z0-9_-]{40,}$/;

const MAX_METADATA_KEYS = 30;
const MAX_STRING_LENGTH = 200;

export interface ScrubResult {
  metadata: Record<string, unknown>;
  /** Keys that were removed, so the audit row documents the redaction. */
  redactedKeys: string[];
}

function isDeniedKey(key: string): boolean {
  const normalised = key.toLowerCase();
  if (ALLOWED_KEYS.has(normalised)) {
    return false;
  }
  return DENIED_KEY_FRAGMENTS.some((fragment) => normalised.includes(fragment));
}

function looksSensitive(value: string): boolean {
  return (
    EMAIL_LIKE.test(value) || PHONE_LIKE.test(value) || LONG_OPAQUE_TOKEN.test(value)
  );
}

/**
 * `safeMeta()` style allow listing for audit metadata: only primitives, dates
 * and short string arrays survive, denied keys are dropped and any value that
 * looks like personal data is dropped even when its key looks harmless.
 */
export function scrubAuditMetadata(input: Record<string, unknown>): ScrubResult {
  const metadata: Record<string, unknown> = {};
  const redactedKeys: string[] = [];

  for (const [key, value] of Object.entries(input)) {
    if (Object.keys(metadata).length >= MAX_METADATA_KEYS) {
      redactedKeys.push(key);
      continue;
    }

    if (value === undefined || value === null) {
      continue;
    }

    if (isDeniedKey(key)) {
      redactedKeys.push(key);
      continue;
    }

    if (typeof value === "string") {
      if (looksSensitive(value)) {
        redactedKeys.push(key);
        continue;
      }
      metadata[key] =
        value.length > MAX_STRING_LENGTH
          ? `${value.slice(0, MAX_STRING_LENGTH)}...`
          : value;
      continue;
    }

    if (typeof value === "number" || typeof value === "boolean") {
      metadata[key] = value;
      continue;
    }

    if (value instanceof Date) {
      metadata[key] = value.toISOString();
      continue;
    }

    if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
      const strings = value.slice(0, 20);
      if (strings.some((item) => looksSensitive(item))) {
        redactedKeys.push(key);
        continue;
      }
      metadata[key] = strings.map((item) =>
        item.length > MAX_STRING_LENGTH ? `${item.slice(0, MAX_STRING_LENGTH)}...` : item
      );
      continue;
    }

    // Objects, functions and everything else is structurally unsafe.
    redactedKeys.push(key);
  }

  if (redactedKeys.length > 0) {
    metadata.redactedKeys = redactedKeys.slice(0, 20);
  }

  return { metadata, redactedKeys };
}

// ---------------------------------------------------------------------------
// Actor normalisation and canonical payload
// ---------------------------------------------------------------------------

interface NormalisedActor {
  actorType: ActorType;
  actorUserId: string | null;
  actorRole: UserRole | null;
  requestId: string;
  ipHash: string | null;
  userAgentHash: string | null;
  fallbackTargetUserId: string | null;
}

function isAnonymousActor(actor: AuditActor): actor is AnonymousAuditActor {
  return "kind" in actor && actor.kind === "anonymous";
}

function normaliseActor(actor: AuditActor): NormalisedActor {
  if (isAnonymousActor(actor)) {
    return {
      actorType: "SYSTEM",
      actorUserId: null,
      actorRole: null,
      requestId: actor.requestId,
      ipHash: actor.ipHash,
      userAgentHash: actor.userAgentHash,
      fallbackTargetUserId: actor.subjectUserId,
    };
  }

  const actorType: ActorType = actor.isSystem
    ? "SYSTEM"
    : actor.role === "INSTANCE_ADMIN"
      ? "ADMIN"
      : "USER";

  return {
    actorType,
    actorUserId: actor.isSystem ? null : actor.userId,
    actorRole: actor.role,
    requestId: actor.requestId,
    ipHash: actor.ipHash,
    userAgentHash: actor.userAgentHash,
    fallbackTargetUserId: null,
  };
}

export async function writeAuditEntry(
  input: RecordAuditInput,
  append: AuditLogAppender
): Promise<AuditEntry> {
  if (!isAuditAction(input.action)) {
    throw new Error(
      `Unknown audit action "${String(input.action)}". Add it to lib/audit/actions.ts first.`
    );
  }

  const actor = normaliseActor(input.actor);
  const { metadata } = scrubAuditMetadata(input.metadata ?? {});
  const createdAt = new Date();
  const outcome: AuditOutcome = input.outcome ?? "SUCCESS";
  const resourceId = input.resourceId ?? null;
  const targetUserId =
    input.targetUserId ?? actor.fallbackTargetUserId ?? actor.actorUserId ?? null;

  const entry = await append(
    {
      actorType: actor.actorType,
      actorUserId: actor.actorUserId,
      actorRole: actor.actorRole,
      action: input.action,
      resourceType: input.resourceType,
      resourceId,
      targetUserId,
      outcome,
      reason: input.reason ?? null,
      ipHash: actor.ipHash,
      userAgentHash: actor.userAgentHash,
      requestId: actor.requestId,
      metadata,
      createdAt,
    },
    (previousHash) =>
      chainHash(
        previousHash,
        auditCanonicalPayload({
          action: input.action,
          resourceType: input.resourceType,
          resourceId,
          actorUserId: actor.actorUserId,
          targetUserId,
          outcome,
          createdAt,
          metadata,
        })
      )
  );

  if (!entry) {
    throw new AppError({
      code: "INTERNAL_ERROR",
      message: "The audit entry could not be recorded.",
    });
  }

  return entry;
}
