import {
  GERMANY_POSTAL_SUPPRESSION_SOURCES,
  GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY,
} from "@/lib/brokers/requirements";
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
  | "routeSeed"
> & {
  instructions: string;
  evidence: string;
  coverageScope?: string;
};

const reviewedAt = "2026-12-09T00:00:00.000Z";
/**
 * D2 ruling Q1 with the orchestrator's R4 amendment: the suppression pilot
 * keeps its STATUTORY claim. The coverage-review satellite records the
 * 2026-12-09 maintainer review (requiresLegalReview false) and binds the
 * in-force DE GDPR objection version; the bound version's own
 * requiresLegalReview=true stays an advisory flag on the route, not a
 * blocker. Route status REVIEWED per the R4 amendment: the existing
 * 2026-12-09/10 human reviews (Q1) plus R3 first-party re-verification are
 * the review evidence, so the manual pilot flow is preserved. No fresh legal
 * review is implied.
 */
const suppressionRouteSeed = {
  jurisdictionCode: "DE",
  requestType: "SUPPRESSION",
  channel: "POSTAL",
  status: "REVIEWED",
  templateKey: GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY,
  legalRuleKey: "gdpr-objection-and-consent-withdrawal",
  matchingDetail: "postalAddress",
} as const;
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
      "The database notice identifies the German controller, explains consumer address processing and lists a free-form postal objection in section 7. It gives no fixed list of required matching fields for that letter. The page names the Hessische Beauftragte für Datenschutz und Informationsfreiheit (HBDI), Postfach 3163, 65021 Wiesbaden, as the competent supervisory authority.",
    routeSeed: suppressionRouteSeed,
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
      "Use this route for AZ Direct’s German postal advertising data. Include your name and full current postal address. AZ Direct accepts an ordinary letter and says it generally replies by post. It describes marking existing records or keeping a suppression entry when it has no matching record. Mail already selected may still arrive. AZ Direct says processing typically takes 1–2 weeks (at most 4) and presents datenschutz@az-direct.com as the easiest channel; postal mail is still accepted.",
    evidence:
      "The postal advertising FAQ gives the mailing address, asks for a full postal address for matching and describes the steps for a direct-marketing objection. The Direct Mail product page describes German address coverage. The FAQ names datenschutz@az-direct.com as the easiest contact channel (post remains accepted) and states a typical processing time of 1–2 weeks, at most 4.",
    routeSeed: suppressionRouteSeed,
  },
  {
    slug: "deutsche-post-direkt",
    legalName: "Deutsche Post Direkt GmbH",
    websiteUrl: "https://www.deutschepost.de/de/d/deutsche-post-direkt.html",
    sourceUrl: GERMANY_POSTAL_SUPPRESSION_SOURCES.deutschePostDirekt,
    sourceTitle:
      "Deutsche Post Direkt, address leasing and matching privacy notice, sections 1, 2, 7 and 8",
    postalAddress: "Deutsche Post Direkt GmbH\nJunkersring 57\n53844 Troisdorf\nGermany",
    additionalSources: [
      {
        title: "Deutsche Post Direkt, privacy page and linked consumer notice",
        url: "https://www.deutschepost.de/de/d/deutsche-post-direkt/deutsche-post-direkt-datenschutz.html",
      },
      {
        title: "Deutsche Post Direkt, company imprint",
        url: "https://www.deutschepost.de/de/d/deutsche-post-direkt/deutsche-post-direkt-impressum.html",
      },
    ],
    instructions:
      "Use this route only to object to Deutsche Post Direkt’s use of consumer address-leasing data for postal direct marketing. Include your name and current mailing address to help match the record. Leave identity documents and date of birth out of the initial letter. The company describes keeping your address on its advertising suppression list. Mail already selected or prepared may still arrive. Requests about erasure, address matching, delivery or forwarding are separate.",
    evidence:
      "Section 1 names the controller and postal contact. Sections 2, 7 and 8 explain consumer address leasing, the objection through that contact, and the advertising suppression list. The company imprint confirms the postal address. The notice gives no fixed mandatory matching fields for the postal objection. The PDF is marked Stand: 06.12.2021; it cites Art. 21(III) where the consolidated GDPR text is usually cited as Art. 21(2) — both name the same right and consequence pair for direct-marketing objections.",
    coverageScope:
      "Deutsche Post Direkt’s use of consumer address-leasing data for postal direct marketing",
    routeSeed: suppressionRouteSeed,
  },
];

export const GERMANY_BROKER_PILOT: readonly ReviewedPostalBrokerSeed[] = routes.map(
  ({
    instructions,
    evidence,
    coverageScope = "the controller’s consumer postal direct marketing",
    ...route
  }) => ({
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
      coverageNotes: `Germany pilot for ${coverageScope} under GDPR Article 21(2). Only suppression for this use was reviewed. Whether the controller has a matching record, other processing and case-specific verification or authority competence require review.`,
      responseBehaviorNotes:
        "Public instructions reviewed. Delivery, matching, response time and outcome have not been observed.",
      // D2 ruling Q1: the broker-specific claim was human-reviewed on
      // 2026-12-09; the bound version's own flag stays advisory on the route.
      coverageRequiresLegalReview: false,
      legalRuleKey: "gdpr-objection-and-consent-withdrawal",
    },
  })
);
