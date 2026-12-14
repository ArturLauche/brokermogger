import type { RequestChannel, RequestType } from "@prisma/client";
import { BROKER_REVIEW_INTERVAL_DAYS, reviewAge } from "@/lib/catalogue/reviewAge";
import { isValidEmailAddress } from "@/lib/security/sanitize";
import { publicUrlSchema } from "@/lib/validation/publicUrl";
import { confirmedRequestCoverage, requestCoverage } from "./coverage";
import { contactVerificationComplete, type BrokerReadinessInput } from "./readiness";
import {
  allowsGermanyPostalRight,
  germanyPostalRight,
  germanyPostalSuppressionRoute,
  type GermanyPostalRight,
} from "./requirements";
import {
  evaluateBrokerSendable,
  preferredContact,
  requestChannelForContact,
} from "./sendable";

export type BrokerChoiceMode = "recommended" | "practice";
export type BrokerChoiceContext = {
  jurisdictionId: string;
  jurisdictionCode: string;
  requestType: RequestType;
  channels: readonly RequestChannel[];
  pilotPostalTemplateAvailable: boolean;
  postalRightTemplateAvailable: boolean;
  emailEnabled: boolean;
};
export type BrokerChoice = {
  route: "manual" | "email" | "practice";
  sourceReviewDue: boolean;
  postalMatchingAddressRequired?: boolean;
  postalRightMatchingDetail?: GermanyPostalRight["matchingDetail"] | undefined;
};

type ChoiceBroker = BrokerReadinessInput & {
  seedSources: readonly { sourceUrl: string | null }[];
  jurisdictionCoverage: readonly (BrokerReadinessInput["jurisdictionCoverage"][number] & {
    jurisdictionId: string;
  })[];
};

/** A recommendation for draft preparation, independent of submission approval. */
export function brokerChoice(
  broker: ChoiceBroker,
  context: BrokerChoiceContext,
  mode: BrokerChoiceMode,
  now: Date
): BrokerChoice | null {
  if (!broker.isActive || broker.deletedAt || broker.isDemoData !== (mode === "practice"))
    return null;
  if (
    broker.verificationStatus === "INACTIVE" ||
    broker.verificationStatus === "DEPRECATED"
  )
    return null;

  const coverage = requestCoverage(broker.jurisdictionCoverage, context.jurisdictionId);
  // Draft generation uses this exact preference order. A different contact on
  // the same broker cannot make the destination of a new draft eligible.
  const contact = preferredContact(broker);
  const channel = contact ? requestChannelForContact(contact.type) : "EMAIL";
  const route = {
    jurisdictionCode: context.jurisdictionCode,
    requestType: context.requestType,
    channel,
  };
  const suppression = germanyPostalSuppressionRoute(broker, route, now);
  if (suppression === "unverified") return null;
  const germanyPostalSuppressionPilot = suppression === "reviewed";
  const postalRight = germanyPostalRight(broker);
  const templateAvailable = postalRight
    ? context.postalRightTemplateAvailable &&
      allowsGermanyPostalRight(broker, postalRight, route, now)
    : context.channels.includes(channel) ||
      (context.pilotPostalTemplateAvailable && germanyPostalSuppressionPilot);
  if (!templateAvailable) return null;

  if (mode === "practice") {
    if (
      coverage?.supportedRequestTypes.length &&
      !coverage.supportedRequestTypes.includes(context.requestType)
    )
      return null;
    return { route: "practice", sourceReviewDue: false };
  }

  if (!contact || !contactVerificationComplete(contact, now)) return null;
  if (
    channel === "EMAIL" &&
    (!context.emailEnabled || !isValidEmailAddress(contact.value))
  )
    return null;
  if (
    channel !== "EMAIL" &&
    channel !== "POSTAL" &&
    !publicUrlSchema.safeParse(contact.value).success
  )
    return null;

  const sendable = evaluateBrokerSendable(
    {
      ...broker,
      // The broker's email switch is irrelevant to a self-submitted method.
      productionSendingEnabled: channel !== "EMAIL" || broker.productionSendingEnabled,
      contactMethods: [contact],
      hasJurisdictionCoverage:
        coverage?.jurisdiction.isActive === true &&
        confirmedRequestCoverage(coverage, context.requestType),
    },
    now
  );
  if (!sendable.sendable) return null;

  return {
    route: channel === "EMAIL" ? "email" : "manual",
    postalMatchingAddressRequired:
      germanyPostalSuppressionPilot || postalRight?.matchingDetail === "postalAddress",
    postalRightMatchingDetail: postalRight?.matchingDetail,
    sourceReviewDue: [broker.lastVerifiedAt, contact.verifiedAt].some(
      (reviewedAt) =>
        reviewAge(reviewedAt, BROKER_REVIEW_INTERVAL_DAYS, now).state === "stale"
    ),
  };
}
