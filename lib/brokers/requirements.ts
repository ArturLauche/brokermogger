import type {
  BrokerVerificationStatus,
  IdentifierType,
  Prisma,
  RequestChannel,
  RequestType,
} from "@prisma/client";
import { requiresReviewedCoverage } from "./coverage";
import { contactVerificationComplete, type ReadinessContact } from "./readiness";
import {
  brokerSourceIssues,
  preferredContact,
  type BrokerSendableInput,
} from "./sendable";

export const GERMANY_POSTAL_SUPPRESSION_SOURCES = {
  acxiom:
    "https://www.acxiom.de/datenschutz/datenschutzinformationen-fuer-verbraucher-und-firmendatenbank/",
  azDirect: "https://www.az-direct.com/site/faq",
  deutschePostDirekt:
    "https://www.deutschepost.de/dam/jcr%3Ad2c20ba5-1b40-45c3-ab68-5ab2373b4119/dp-ddp-informationen-zur-dv-fuer-av-und-adressabgleich.pdf",
};
export const GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY = "de.postal-suppression";

export const GERMANY_POSTAL_RIGHTS = {
  access: {
    sourceUrl: "https://www.jannausch.de/datenschutz-adressenverlag/",
    requestType: "ACCESS",
    templateKey: "de.postal-address-publisher-access",
    fallbackKeys: ["de.access", "generic.access"],
    matchingDetail: "companyName",
  },
  erasure: {
    sourceUrl: "https://www.mediainformationsystems.de/datenschutz-faq-fuer-beworbene/",
    requestType: "DELETION",
    templateKey: "de.postal-marketing-erasure",
    fallbackKeys: ["de.deletion", "generic.deletion"],
    matchingDetail: "postalAddress",
  },
} as const;
export type GermanyPostalRight =
  (typeof GERMANY_POSTAL_RIGHTS)[keyof typeof GERMANY_POSTAL_RIGHTS];

export function isCompanyNameIdentifier({
  type,
  label,
}: {
  type: IdentifierType;
  label: string | null;
}) {
  return (
    type === "EMPLOYER" ||
    (type === "OTHER" && label?.trim().toLowerCase() === "company name")
  );
}

type ReviewedBroker = {
  isDemoData: boolean;
  verificationStatus: BrokerVerificationStatus;
  seedSources: readonly { sourceUrl: string | null }[];
};

type PostalBroker = ReviewedBroker &
  Pick<BrokerSendableInput, "lastVerifiedAt" | "sourceUrl" | "productionUnsafeFlag"> & {
    contactMethods: readonly ReadinessContact[];
  };

/** A broker-level review does not certify a replaced or withdrawn destination. */
function hasReviewedPostalMethod(broker: PostalBroker, now: Date) {
  const contact = preferredContact(broker);
  return (
    requiresReviewedCoverage(broker) &&
    !broker.productionUnsafeFlag &&
    !brokerSourceIssues(broker, now).length &&
    contact?.type === "POSTAL" &&
    contactVerificationComplete(contact, now)
  );
}

type RequestRoute = {
  jurisdictionCode: string;
  requestType: RequestType;
  channel: RequestChannel;
};

export function germanyPostalRight(
  broker: ReviewedBroker
): GermanyPostalRight | undefined {
  if (broker.isDemoData) return undefined;
  return Object.values(GERMANY_POSTAL_RIGHTS).find((route) =>
    broker.seedSources.some(({ sourceUrl }) => sourceUrl === route.sourceUrl)
  );
}

export function allowsGermanyPostalRight(
  broker: PostalBroker,
  right: GermanyPostalRight,
  { jurisdictionCode, requestType, channel }: RequestRoute,
  now = new Date()
) {
  return (
    jurisdictionCode === "DE" &&
    requestType === right.requestType &&
    channel === "POSTAL" &&
    hasReviewedPostalMethod(broker, now)
  );
}

/** Downgrading a pilot method must not turn it into a generic suppression letter. */
export function germanyPostalSuppressionRoute(
  broker: PostalBroker,
  { jurisdictionCode, requestType, channel }: RequestRoute,
  now = new Date()
) {
  if (
    broker.isDemoData ||
    jurisdictionCode !== "DE" ||
    requestType !== "SUPPRESSION" ||
    !broker.seedSources.some(({ sourceUrl }) =>
      Object.values(GERMANY_POSTAL_SUPPRESSION_SOURCES).some((url) => url === sourceUrl)
    )
  )
    return null;
  return channel === "POSTAL" && hasReviewedPostalMethod(broker, now)
    ? "reviewed"
    : "unverified";
}

/** Public catalogue instructions; unknown legacy properties are not rendered as HTML. */
export function brokerRequirements(raw: unknown) {
  const value =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    identityDocument: value.identityDocument === true,
    accountRequired: value.accountRequired === true,
    notarised: value.notarised === true,
    notes: typeof value.notes === "string" ? value.notes.slice(0, 4000) : "",
  };
}

export const POSTAL_MATCHING_PROVENANCE = {
  where: {
    sourceType: "OFFICIAL_PRIVACY_PAGE",
    isDemo: false,
    sourceUrl: {
      in: [
        ...Object.values(GERMANY_POSTAL_SUPPRESSION_SOURCES),
        ...Object.values(GERMANY_POSTAL_RIGHTS).map(({ sourceUrl }) => sourceUrl),
      ],
    },
  },
  select: { sourceUrl: true },
} satisfies Prisma.Broker$seedSourcesArgs;
