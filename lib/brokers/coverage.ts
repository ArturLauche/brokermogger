import type { BrokerVerificationStatus, CoverageType, RequestType } from "@prisma/client";
import { AppError } from "@/lib/core/errors";

export interface RequestCoverage {
  jurisdictionId: string;
  isActive: boolean;
  coverageType: CoverageType;
  supportedRequestTypes: readonly RequestType[];
}

export function confirmedRequestCoverage(
  row: RequestCoverage | undefined,
  type: RequestType
) {
  return (
    !!row &&
    row.isActive &&
    row.coverageType !== "UNKNOWN" &&
    row.supportedRequestTypes.includes(type)
  );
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
