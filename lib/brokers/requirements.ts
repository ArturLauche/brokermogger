import type {
  BrokerVerificationStatus,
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

/** The source provenance survives directory activation and template changes. */
export function isGermanyPostalSuppressionPilot(
  broker: {
    isDemoData: boolean;
    verificationStatus: BrokerVerificationStatus;
    seedSources: readonly { sourceUrl: string | null }[];
  },
  {
    jurisdictionCode,
    requestType,
    channel,
  }: {
    jurisdictionCode: string;
    requestType: RequestType;
    channel: RequestChannel;
  }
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
