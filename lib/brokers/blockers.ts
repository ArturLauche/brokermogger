/**
 * D6 phase-0 blocker taxonomy for privacy request routing.
 *
 * `BLOCKER_CODES` is the canonical vocabulary of issues that can block a
 * request route or attach an advisory caveat to it. Routing consumers use the
 * severity helper and issue shape to return structured, honest negative states.
 */
import type { RequestChannel } from "@prisma/client";

export const BLOCKER_CODES = [
  // Location and jurisdiction resolution
  "LOCATION_UNRESOLVED",
  "LOCATION_UNCONFIRMED",
  // Legal basis and rule state
  "NO_EFFECTIVE_LEGAL_BASIS",
  "NO_APPLICABLE_STATUTORY_RIGHT",
  "VOLUNTARY_ONLY",
  "RULE_NOT_YET_EFFECTIVE",
  "RULE_EXPIRED",
  "RULE_WITHDRAWN",
  "NO_REVIEWED_CONTROLLER_ROUTE",
  // Jurisdiction coverage
  "COVERAGE_UNCONFIRMED",
  // Contact method and destination
  "CONTACT_MISSING",
  "CONTACT_INACTIVE",
  "CONTACT_UNVERIFIED",
  "CONTACT_INVALID_VALUE",
  "METHOD_INCOMPATIBLE",
  "DESTINATION_WITHDRAWN",
  // Broker state
  "BROKER_INACTIVE",
  "BROKER_UNSAFE",
  "BROKER_ARCHIVED",
  "BROKER_DEMO_DATA",
  // Matching identifiers, templates and locale
  "MISSING_MATCHING_IDENTIFIER",
  "TEMPLATE_MISSING",
  "TEMPLATE_NOT_PUBLISHED",
  "LOCALE_UNSUPPORTED",
  "LOCALE_FALLBACK_USED",
  // Review and instance operations
  "SOURCE_REVIEW_DUE",
  "EXTERNAL_EMAIL_DISABLED",
  "OPERATOR_REVIEW_REQUIRED",
  "BACKEND_UNAVAILABLE",
] as const;

export type BlockerCode = (typeof BLOCKER_CODES)[number];

export type BlockerSeverity = "blocking" | "advisory";

/**
 * The exact advisory set. Advisory codes attach a caveat without blocking
 * the route; every other code is blocking.
 */
export const ADVISORY_BLOCKER_CODES = [
  "SOURCE_REVIEW_DUE",
  "LOCALE_FALLBACK_USED",
  "COVERAGE_UNCONFIRMED",
] as const satisfies readonly BlockerCode[];

const ADVISORY_SET: ReadonlySet<BlockerCode> = new Set(ADVISORY_BLOCKER_CODES);

/** Severity for a code. Unlisted runtime input fails closed to "blocking". */
export function blockerSeverity(code: BlockerCode): BlockerSeverity {
  return ADVISORY_SET.has(code) ? "advisory" : "blocking";
}

/** Severity for every code, derived from {@link ADVISORY_BLOCKER_CODES}. */
export const BLOCKER_SEVERITIES: Record<BlockerCode, BlockerSeverity> =
  Object.fromEntries(
    BLOCKER_CODES.map((code) => [code, blockerSeverity(code)])
  ) as Record<BlockerCode, BlockerSeverity>;

/** A single routing issue: a blocking reason or an advisory caveat. */
export type BlockerIssue = {
  code: BlockerCode;
  severity: BlockerSeverity;
  channel?: RequestChannel;
  contactMethodId?: string;
  message: string;
  details?: Record<string, unknown>;
};
