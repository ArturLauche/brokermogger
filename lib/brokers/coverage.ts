import type { BrokerVerificationStatus, CoverageType, RequestType } from "@prisma/client";
import { AppError } from "@/lib/core/errors";
import { isReviewedInForceVersion, type LegalRuleVersionRow } from "./routes";

/**
 * D2 foundation: the one-to-one coverage-review satellite row
 * (BrokerJurisdictionCoverageReview) as read by strict consumers.
 */
export interface CoverageReviewRow {
  requiresLegalReview: boolean;
  /** Bound legal-rule version; null while unbound. Strict reads fail closed on NULL. */
  legalRuleVersion?: LegalRuleVersionRow | null;
  reviewedAt?: Date | null;
  reviewedBy?: string | null;
  sourceUrl?: string | null;
}

export interface RequestCoverage {
  jurisdictionId: string;
  isActive: boolean;
  coverageType: CoverageType;
  supportedRequestTypes: readonly RequestType[];
  /**
   * D2 review satellite. Select the relation together with
   * `enforceLegalReview` to activate the stricter confirmation contract:
   * `undefined` means the caller did not select the relation (fail-closed
   * when opted in), `null` means no satellite row exists (the fail-closed
   * default). Payloads that do not opt in keep the legacy semantics below
   * until their rollout wave adds the select.
   */
  review?: CoverageReviewRow | null;
}

export interface ConfirmedCoverageOptions {
  now?: Date;
  /**
   * Opt-in strict contract (D2): a row counts as confirmed only when a
   * satellite row exists, a human review cleared requiresLegalReview and —
   * for STATUTORY claims — the bound legalRuleVersion is a reviewed in-force
   * version for this jurisdiction and request type. Default false preserves
   * the legacy behavior for every existing caller; rollout waves opt in
   * together with their relation selects.
   */
  enforceLegalReview?: boolean;
}

export function confirmedRequestCoverage(
  row: RequestCoverage | undefined,
  type: RequestType,
  options: ConfirmedCoverageOptions = {}
) {
  const legacy =
    !!row &&
    row.isActive &&
    row.coverageType !== "UNKNOWN" &&
    row.supportedRequestTypes.includes(type);
  if (!legacy || !options.enforceLegalReview || !row) return legacy;
  // Fail-closed: an opted-in payload that did not select the review relation,
  // a coverage row with no satellite row, or a flag that is not explicitly
  // cleared cannot prove a human review of the broker-specific claim.
  const review = row.review;
  if (!review || review.requiresLegalReview !== false) return false;
  if (row.coverageType === "STATUTORY") {
    // A STATUTORY claim requires a bound, reviewed in-force version. A null
    // binding — or a payload that opted in but did not select the nested
    // relation — cannot prove the binding and fails closed.
    return isReviewedInForceVersion(
      review.legalRuleVersion,
      row.jurisdictionId,
      type,
      options.now ?? new Date()
    );
  }
  return true;
}

export function requestCoverage<T extends RequestCoverage>(
  rows: readonly T[],
  jurisdictionId: string
) {
  return rows.find((row) => row.jurisdictionId === jurisdictionId && row.isActive);
}

/**
 * A reviewed real route is scoped to the coverage an operator confirmed.
 * Demo entries and legacy source drafts keep the fallback below.
 */
export function requiresReviewedCoverage(broker: {
  isDemoData: boolean;
  verificationStatus: BrokerVerificationStatus;
}) {
  return (
    !broker.isDemoData &&
    (broker.verificationStatus === "REQUEST_METHOD_VERIFIED" ||
      broker.verificationStatus === "RESPONSE_BEHAVIOR_VERIFIED")
  );
}

/** Unspecified legacy coverage permits preparation with review, never real dispatch. */
export function assertBrokerRequestCompatible(
  broker: {
    isActive: boolean;
    deletedAt: Date | null;
    isDemoData: boolean;
    verificationStatus: BrokerVerificationStatus;
    jurisdictionCoverage: readonly RequestCoverage[];
  },
  jurisdictionId: string,
  requestType: RequestType
) {
  if (!broker.isActive || broker.deletedAt)
    throw new AppError({
      code: "BROKER_NOT_SENDABLE",
      message:
        "A selected broker is inactive. Choose an active broker or ask a maintainer to review it.",
    });
  const coverage = requestCoverage(broker.jurisdictionCoverage, jurisdictionId);
  if (
    requiresReviewedCoverage(broker) &&
    !confirmedRequestCoverage(coverage, requestType)
  )
    throw new AppError({
      code: "BROKER_NOT_SENDABLE",
      message:
        "This broker’s reviewed route does not cover this profile’s jurisdiction and request type. Review its confirmed coverage or choose another broker.",
    });
  if (
    coverage?.supportedRequestTypes.length &&
    !coverage.supportedRequestTypes.includes(requestType)
  )
    throw new AppError({
      code: "BROKER_NOT_SENDABLE",
      message:
        "The broker does not list this request type for the profile’s jurisdiction. Review its supported methods and choose a compatible type.",
    });
  return coverage;
}
