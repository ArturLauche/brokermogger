import { GERMANY_POSTAL_SUPPRESSION_SOURCES } from "@/lib/brokers/requirements";
import type { ReviewedPostalBrokerSeed } from "./real-brokers";

type Route = Pick<
  ReviewedPostalBrokerSeed,
  | "slug"
  | "legalName"
  | "websiteUrl"
  | "sourceUrl"
  | "sourceTitle"
  | "postalAddress"
  | "additionalSources"
> & {
  instructions: string;
  evidence: string;
};

const reviewedAt = "2026-12-09T00:00:00.000Z";
const routes: Route[] = [
  {
    slug: "acxiom-deutschland",
    legalName: "Acxiom Deutschland GmbH",
    websiteUrl: "https://www.acxiom.de/",
    sourceUrl: GERMANY_POSTAL_SUPPRESSION_SOURCES.acxiom,
    sourceTitle:
      "Acxiom Deutschland, consumer and business address database, sections 3 and 7",
    postalAddress:
      "Acxiom Deutschland GmbH\nDatenschutz\nSpeicherstraße 57-59\n60327 Frankfurt am Main\nGermany",
    additionalSources: [
      {
        title: "Acxiom Deutschland, consumer marketing and address data",
        url: "https://www.acxiom.de/b2c-marketing/",
      },
    ],
    instructions:
      "Use this route if your details may be in Acxiom Deutschland’s consumer address database. Acxiom accepts a free-form objection by post. Include the name and postal address to match. Acxiom describes a suppression marker and says it shares the objection with recipients of the affected data. Mail already in progress may still arrive.",
    evidence:
      "The database notice identifies the German controller, explains consumer address processing and lists a free-form postal objection in section 7. It gives no fixed list of required matching fields for that letter.",
  },
  {
    slug: "az-direct",
    legalName: "AZ Direct GmbH",
    websiteUrl: "https://www.az-direct.com/",
    sourceUrl: GERMANY_POSTAL_SUPPRESSION_SOURCES.azDirect,
    sourceTitle: "AZ Direct, FAQ on postal advertising and data subject requests",
    postalAddress: "AZ Direct GmbH\nCarl-Bertelsmann-Str. 161s\n33311 Gütersloh\nGermany",
    additionalSources: [
      {
        title: "AZ Direct, privacy notice for dialog marketing",
        url: "https://www.az-direct.com/site/dm",
      },
      {
        title: "AZ Direct, postal marketing and consumer addresses in Germany",
        url: "https://www.az-direct.com/site/multichannel-marketing-produkte/postalische-werbung/direct-mail",
      },
    ],
    instructions:
      "Use this route for AZ Direct’s German postal advertising data. Include your name and full current postal address. AZ Direct accepts an ordinary letter and says it generally replies by post. It describes marking existing records or keeping a suppression entry when it has no matching record. Mail already selected may still arrive.",
    evidence:
      "The postal advertising FAQ gives the mailing address, asks for a full postal address for matching and describes the steps for a direct-marketing objection. The Direct Mail product page describes German address coverage.",
  },
];

export const GERMANY_BROKER_PILOT: readonly ReviewedPostalBrokerSeed[] = routes.map(
  ({ instructions, evidence, ...route }) => ({
    ...route,
    tradingNames: [],
    category: "MARKETING_LIST_PROVIDER",
    countriesServed: ["DE"],
    coverageCodes: ["DE"],
    supportedRequestTypes: ["SUPPRESSION"],
    accountRequired: false,
    instructions: `${instructions}\n\nSelect Suppression and select a current postal address for matching. Add it in Vault → Addresses if you have not saved it. Review the objection to postal direct marketing before approving it. Print and post the approved letter yourself and keep a copy. The route may leave a limited suppression record.`,
    verifiedManualRoute: {
      reviewedAt,
      reviewedBy: "Brokermogger source review",
      verificationNote: `${evidence} The postal instructions do not prescribe an account or an ID document for the objection.`,
      coverageType: "STATUTORY",
      coverageConfidence: "MEDIUM",
      coverageNotes:
        "Germany pilot for the controller’s consumer postal direct marketing under GDPR Article 21(2). Only suppression for this use was reviewed. Whether the controller has a matching record, other processing and case-specific verification or authority competence require review.",
      responseBehaviorNotes:
        "Public instructions reviewed. Delivery, matching, response time and outcome have not been observed.",
    },
  })
);
