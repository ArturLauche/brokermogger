import type {
  BrokerVerificationStatus,
  IdentifierType,
  RequestChannel,
  RequestType,
} from "@prisma/client";
import { requiresReviewedCoverage } from "./coverage";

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
export const COMPANY_NAME_IDENTIFIER_LABEL = "Company name";

export function isCompanyNameIdentifier({
  type,
  label,
}: {
  type: IdentifierType;
  label: string | null;
}) {
  return (
    type === "OTHER" &&
    label?.trim().toLowerCase() === COMPANY_NAME_IDENTIFIER_LABEL.toLowerCase()
  );
}

type ReviewedBroker = {
  isDemoData: boolean;
  verificationStatus: BrokerVerificationStatus;
  seedSources: readonly { sourceUrl: string | null }[];
};

type RequestRoute = {
  jurisdictionCode: string;
  requestType: RequestType;
  channel: RequestChannel;
};

export function germanyPostalRight(
  broker: ReviewedBroker,
  { jurisdictionCode, requestType, channel }: RequestRoute
): GermanyPostalRight | undefined {
  if (
    jurisdictionCode !== "DE" ||
    channel !== "POSTAL" ||
    !requiresReviewedCoverage(broker)
  )
    return undefined;
  return Object.values(GERMANY_POSTAL_RIGHTS).find(
    (route) =>
      route.requestType === requestType &&
      broker.seedSources.some(({ sourceUrl }) => sourceUrl === route.sourceUrl)
  );
}

/** The source provenance survives directory activation and template changes. */
export function isGermanyPostalSuppressionPilot(
  broker: ReviewedBroker,
  { jurisdictionCode, requestType, channel }: RequestRoute
) {
  return (
    jurisdictionCode === "DE" &&
    requestType === "SUPPRESSION" &&
    channel === "POSTAL" &&
    broker.seedSources.some(({ sourceUrl }) =>
      Object.values(GERMANY_POSTAL_SUPPRESSION_SOURCES).some((url) => url === sourceUrl)
    ) &&
    requiresReviewedCoverage(broker)
  );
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
