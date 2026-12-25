/**
 * Route-level identity domain contract (D2): one verified destination per
 * (broker, jurisdiction, request type, channel).
 *
 * Framework-free per AGENTS.md: no Next imports, no database client. Route
 * creation is gated by assertRouteCreationStatus (creation has no from-state);
 * every later status write must go through assertRouteTransition — the table
 * below is the single source of truth for the lifecycle.
 *
 * Semantics: preparation (draft generation) requires REVIEWED or ACTIVE;
 * any outbound email leaving the instance additionally requires ACTIVE plus
 * all existing broker-level gates (evaluateBrokerSendable, ALLOW_EXTERNAL_SENDING).
 */
import type {
  ContactMethodType,
  PublicationStatus,
  RequestChannel,
  RequestType,
} from "@prisma/client";
import { z } from "zod";
import { AppError } from "@/lib/core/errors";
import { requestChannelForContact, type RequestDelivery } from "./sendable";

export const brokerRouteStatuses = [
  "UNVERIFIED",
  "REVIEWED",
  "ACTIVE",
  "RETIRED",
] as const;
export type BrokerRouteStatus = (typeof brokerRouteStatuses)[number];

/**
 * Structured matching/verification requirements for a route. Strict: unknown
 * keys and bad enum values are rejected at the boundary instead of being
 * silently dropped.
 */
export const routeMatchingRequirementsSchema = z
  .object({
    identityDocument: z.boolean().default(false),
    accountRequired: z.boolean().default(false),
    notarised: z.boolean().default(false),
    matchingDetail: z.enum(["none", "companyName", "postalAddress"]).default("none"),
    notes: z.string().max(4000).default(""),
  })
  .strict();
export type RouteMatchingRequirements = z.infer<typeof routeMatchingRequirementsSchema>;

/** Invalid stored requirements must never be treated as an unrestricted route. */
export function parseRouteMatchingRequirements(raw: unknown): RouteMatchingRequirements {
  const parsed = routeMatchingRequirementsSchema.safeParse(raw);
  if (!parsed.success)
    throw new AppError({
      code: "VALIDATION_FAILED",
      message:
        "This route has invalid matching requirements. Ask a maintainer to review it.",
    });
  return parsed.data;
}

export interface BrokerRouteIdentity {
  brokerId: string;
  jurisdictionId: string;
  requestType: RequestType;
  channel: RequestChannel;
}

/** The subset of a LegalRuleVersion row (with its parent rule) that the reviewed in-force predicate needs. */
export interface LegalRuleVersionRow {
  status: PublicationStatus;
  supportedRequestTypes: readonly RequestType[];
  effectiveFrom: Date;
  effectiveUntil: Date | null;
  lastReviewedAt: Date;
  legalRule: {
    jurisdictionId: string;
    isActive: boolean;
    deletedAt?: Date | null;
  };
}

/**
 * A STATUTORY coverage or route claim may only bind a version that is
 * PUBLISHED, belongs to an active rule in the same jurisdiction, covers the
 * request type, is currently in force, and was reviewed in the past.
 *
 * The version's own requiresLegalReview flag is deliberately NOT part of this
 * predicate (orchestrator ruling Q1): that flag governs counsel review of the
 * rule text, not the broker-specific claim. It is surfaced separately as an
 * advisory via routeLegalReviewAdvisory.
 */
export function isReviewedInForceVersion(
  version: LegalRuleVersionRow | null | undefined,
  jurisdictionId: string,
  type: RequestType,
  now: Date
): boolean {
  return (
    !!version &&
    version.status === "PUBLISHED" &&
    version.legalRule.jurisdictionId === jurisdictionId &&
    version.legalRule.isActive &&
    !version.legalRule.deletedAt &&
    version.supportedRequestTypes.includes(type) &&
    version.effectiveFrom.getTime() <= now.getTime() &&
    (version.effectiveUntil === null ||
      version.effectiveUntil.getTime() > now.getTime()) &&
    version.lastReviewedAt.getTime() <= now.getTime()
  );
}

/**
 * Pick the deterministic binding for a claim from pre-filtered candidates
 * (PUBLISHED only, highest version first). The binding must be a reviewed
 * in-force version for the jurisdiction and support EVERY listed request
 * type. Returns null when nothing binds — callers must stay fail-closed
 * (never clear a STATUTORY review or create a REVIEWED route on a null
 * binding) instead of guessing a link.
 */
export function selectBindableVersion<T extends LegalRuleVersionRow>(
  candidates: readonly T[],
  jurisdictionId: string,
  types: readonly RequestType[],
  now: Date
): T | null {
  if (!types.length) return null;
  for (const candidate of candidates) {
    if (
      types.every((type) =>
        isReviewedInForceVersion(candidate, jurisdictionId, type, now)
      )
    ) {
      return candidate;
    }
  }
  return null;
}

/**
 * Ruling Q1: when the bound version itself carries requiresLegalReview=true,
 * the route surfaces it as an advisory flag, never as a blocker for the
 * broker-specific claim.
 */
export function routeLegalReviewAdvisory(route: {
  legalRuleVersion?: { requiresLegalReview: boolean } | null;
}): boolean {
  return route.legalRuleVersion?.requiresLegalReview === true;
}

export type RouteTransitionActor = "USER" | "SYSTEM" | "ADMIN";

export interface RouteTransitionRule {
  to: BrokerRouteStatus;
  /** Who may trigger this transition. */
  actors: readonly RouteTransitionActor[];
  /** Short machine readable reason, mirrored into audit metadata. */
  description: string;
}

/**
 * Allowed route transitions. Anything not listed here is rejected.
 *
 * - UNVERIFIED -> REVIEWED -> ACTIVE is the forward chain; activation never
 *   skips human review.
 * - Any non-retired status can be RETIRED (superseded/withdrawn); RETIRED is
 *   terminal — RETIRED -> UNVERIFIED is forbidden, so a withdrawn destination
 *   is replaced by a new route row instead of being revived.
 * - ACTIVE -> REVIEWED is operator deactivation.
 * - REVIEWED/ACTIVE -> UNVERIFIED is the catalogue-edit reset: editing the
 *   broker record, a contact method or the coverage invalidates the review
 *   (mirrors the existing "every catalogue edit disables sending until
 *   review" rule in adminBrokers.ts).
 */
export const ROUTE_TRANSITIONS: Readonly<
  Record<BrokerRouteStatus, readonly RouteTransitionRule[]>
> = {
  UNVERIFIED: [
    {
      to: "REVIEWED",
      actors: ["ADMIN", "SYSTEM"],
      description: "Evidence reviewed by a human",
    },
    {
      to: "RETIRED",
      actors: ["ADMIN", "SYSTEM"],
      description: "Route withdrawn before review",
    },
  ],
  REVIEWED: [
    { to: "ACTIVE", actors: ["ADMIN"], description: "Operator activated the route" },
    {
      to: "UNVERIFIED",
      actors: ["ADMIN", "SYSTEM"],
      description: "Catalogue edit invalidated the review",
    },
    {
      to: "RETIRED",
      actors: ["ADMIN", "SYSTEM"],
      description: "Route superseded or withdrawn",
    },
  ],
  ACTIVE: [
    { to: "REVIEWED", actors: ["ADMIN"], description: "Operator deactivated the route" },
    {
      to: "UNVERIFIED",
      actors: ["ADMIN", "SYSTEM"],
      description: "Catalogue edit invalidated the activation",
    },
    {
      to: "RETIRED",
      actors: ["ADMIN", "SYSTEM"],
      description: "Route superseded or withdrawn",
    },
  ],
  RETIRED: [],
};

export function allowedRouteTransitions(
  from: BrokerRouteStatus
): readonly RouteTransitionRule[] {
  return ROUTE_TRANSITIONS[from];
}

export function canTransitionRoute(
  from: BrokerRouteStatus,
  to: BrokerRouteStatus,
  actor: RouteTransitionActor
): boolean {
  return ROUTE_TRANSITIONS[from].some(
    (rule) => rule.to === to && rule.actors.includes(actor)
  );
}

/**
 * The single gate for every route status write. Throws AppError with the
 * stable INVALID_STATE_TRANSITION code when the transition or actor is not
 * allowed; returns the matched rule otherwise.
 */
export function assertRouteTransition(
  from: BrokerRouteStatus,
  to: BrokerRouteStatus,
  actor: RouteTransitionActor
): RouteTransitionRule {
  const rule = ROUTE_TRANSITIONS[from].find((candidate) => candidate.to === to);
  if (!rule) {
    throw new AppError({
      code: "INVALID_STATE_TRANSITION",
      message: `A broker route cannot move from ${from} to ${to}.`,
      details: { from, to, reason: "transition_not_allowed" },
    });
  }
  if (!rule.actors.includes(actor)) {
    throw new AppError({
      code: "INVALID_STATE_TRANSITION",
      message: `A broker route cannot move from ${from} to ${to} by ${actor.toLowerCase()}.`,
      details: { from, to, reason: `actor_${actor.toLowerCase()}_not_allowed` },
    });
  }
  return rule;
}

/** Preparation (draft generation) requires a human-reviewed route. */
export function routeAllowsPreparation(status: BrokerRouteStatus): boolean {
  return status === "REVIEWED" || status === "ACTIVE";
}

/**
 * Creation is not a transition (there is no from-state), but it is still a
 * status write, so it is gated here. A route may enter life as UNVERIFIED, or
 * as REVIEWED when its human review evidence is recorded on the row. Direct
 * ACTIVE or RETIRED creation is forbidden: both would bypass the transition
 * table (activation requires the operator-activation workflow with
 * activatedAt/activatedBy and audit evidence; retiring happens through
 * assertRouteTransition). Every later status change must use
 * assertRouteTransition.
 */
export function assertRouteCreationStatus(
  status: BrokerRouteStatus,
  evidence: { reviewedAt: Date | null; reviewedBy: string | null }
): void {
  if (status === "ACTIVE" || status === "RETIRED") {
    throw new AppError({
      code: "INVALID_STATE_TRANSITION",
      message: `A broker route cannot be created ${status}; that status is only reachable through assertRouteTransition.`,
      details: { status, reason: "direct_creation_forbidden" },
    });
  }
  if (status === "REVIEWED" && (!evidence.reviewedAt || !evidence.reviewedBy)) {
    throw new AppError({
      code: "VALIDATION_FAILED",
      message:
        "A REVIEWED broker route requires recorded review evidence (reviewedAt and reviewedBy).",
      details: { status, reason: "missing_review_evidence" },
    });
  }
}

/** Instance sending additionally requires operator activation. */
export function routeAllowsInstanceSending(status: BrokerRouteStatus): boolean {
  return status === "ACTIVE";
}

export interface BrokerRouteRecord extends BrokerRouteIdentity {
  id: string;
  deletedAt: Date | null;
  status: BrokerRouteStatus;
  templateKey: string | null;
  contactMethodId: string | null;
  matchingRequirements: unknown;
}

export interface RouteContactMethod {
  id: string;
  brokerId: string;
  isVerified: boolean;
  type: ContactMethodType;
  value: string;
  isActive: boolean;
  deletedAt: Date | null;
}

/**
 * Delivery selection for a route-bound draft: the route's own verified
 * contact, never the broker-level preferred-contact heuristic. Returns null
 * when the route is retired or its contact is missing/inactive — callers
 * treat null as "no deliverable destination".
 */
export function selectRouteDelivery(
  route: BrokerRouteRecord & { contactMethod: RouteContactMethod | null }
): RequestDelivery | null {
  if (route.deletedAt !== null || !routeAllowsPreparation(route.status)) return null;
  const contact = route.contactMethod;
  if (
    !contact ||
    contact.id !== route.contactMethodId ||
    contact.brokerId !== route.brokerId ||
    contact.deletedAt !== null ||
    !contact.isActive ||
    !contact.isVerified ||
    !contact.value.trim() ||
    requestChannelForContact(contact.type) !== route.channel
  ) {
    return null;
  }
  return {
    channel: requestChannelForContact(contact.type),
    destinationType: contact.type,
    destinationValue: contact.value,
  };
}
