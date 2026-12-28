import { GERMANY_POSTAL_RIGHTS } from "@/lib/brokers/requirements";
import type { ReviewedPostalBrokerSeed } from "./real-brokers";

const reviewedAt = "2026-12-10T00:00:00.000Z";
const common = {
  tradingNames: [],
  category: "MARKETING_LIST_PROVIDER",
  countriesServed: ["DE"],
  coverageCodes: ["DE"],
  accountRequired: false,
} satisfies Pick<
  ReviewedPostalBrokerSeed,
  "tradingNames" | "category" | "countriesServed" | "coverageCodes" | "accountRequired"
>;
const review = {
  reviewedAt,
  reviewedBy: "Brokermogger source review",
  coverageType: "STATUTORY",
  coverageConfidence: "MEDIUM",
  responseBehaviorNotes:
    "Public instructions reviewed. Delivery, matching, further verification, languages accepted in practice, response and outcome have not been observed.",
  // D2 ruling Q1 with the orchestrator's R4 amendment: the broker-specific
  // claim was human-reviewed on 2026-12-10; the bound version's own
  // requiresLegalReview=true stays an advisory flag on the route, not a
  // blocker. Route status REVIEWED per the R4 amendment (the existing
  // 2026-12-09/10 human reviews plus R3 first-party re-verification are the
  // review evidence; no fresh legal review is implied), preserving the
  // manual flow.
  coverageRequiresLegalReview: false,
  legalRuleKey: "gdpr-access-rectification-erasure",
} as const;

export const GERMANY_POSTAL_RIGHTS_BROKERS = [
  {
    ...common,
    slug: "jannausch-dialogmarketing",
    legalName: "Jannausch Dialogmarketing GmbH",
    websiteUrl: "https://www.jannausch.de/",
    sourceUrl: GERMANY_POSTAL_RIGHTS.access.sourceUrl,
    sourceTitle:
      "Jannausch address publisher privacy notice (12 sections, Stand: Oktober 2026), sections 1–3 and 9",
    postalAddress:
      "Jannausch Dialogmarketing GmbH\nValdorfer Straße 91\n32602 Vlotho\nGermany",
    additionalSources: [
      { title: "Jannausch company imprint", url: "https://www.jannausch.de/impressum/" },
    ],
    supportedRequestTypes: [GERMANY_POSTAL_RIGHTS.access.requestType],
    routeSeed: {
      jurisdictionCode: "DE",
      requestType: GERMANY_POSTAL_RIGHTS.access.requestType,
      channel: "POSTAL",
      status: "REVIEWED",
      templateKey: GERMANY_POSTAL_RIGHTS.access.templateKey,
      legalRuleKey: "gdpr-access-rectification-erasure",
      matchingDetail: "companyName",
    },
    instructions:
      "Use Access if your business contact details may be in Jannausch’s German address catalogue of people in advertising-relevant roles. Jannausch accepts a free-form postal request. Select the employer of the person named in the request so Jannausch can match their name and business record. Separately choose a contact for a secure reply, including the private receiving address where available. Review and approve the letter, then print and post it yourself.",
    verifiedManualRoute: {
      ...review,
      verificationNote:
        "Sections 1–3 name the controller, give its postal address and describe the German business contact population. Section 9 accepts free-form requests by post, explicitly describes access and a copy under Article 15, and asks for name and company. It allows case-specific identity checks. An account, date of birth and identity document are not listed for initial submission. The notice (restructured to 12 sections, Stand: Oktober 2026) names the Landesbeauftragte für Datenschutz und Informationsfreiheit Nordrhein-Westfalen (LDI NRW), Kavalleriestraße 2-4, 40213 Düsseldorf, as the competent supervisory authority.",
      coverageNotes:
        "GDPR Article 15 access to personal business contact data in this address catalogue for confirmed Germany profiles. Company-only data and other processing are outside the reviewed scope. The controller may need further information to verify identity before releasing data.",
    },
  },
  {
    ...common,
    slug: "media-information-systems-deutschland",
    legalName: "Media Information Systems Deutschland GmbH",
    websiteUrl: "https://www.mediainformationsystems.de/",
    sourceUrl: GERMANY_POSTAL_RIGHTS.erasure.sourceUrl,
    sourceTitle:
      "Media Information Systems FAQ for recipients of advertising (Stand: 25.07.2025; page modified 2026-11-18), sections 5–8",
    postalAddress:
      "Media Information Systems Deutschland GmbH\nFritz-Kneidl-Str. 5a\n82031 Grünwald\nGermany",
    additionalSources: [
      {
        title:
          "Media Information Systems privacy notice, controller contact and section 7",
        url: "https://www.mediainformationsystems.de/datenschutzerklaerung/",
      },
      {
        title: "Media Information Systems Deutschland company imprint",
        url: "https://www.mediainformationsystems.de/impressum/",
      },
    ],
    supportedRequestTypes: [GERMANY_POSTAL_RIGHTS.erasure.requestType],
    routeSeed: {
      jurisdictionCode: "DE",
      requestType: GERMANY_POSTAL_RIGHTS.erasure.requestType,
      channel: "POSTAL",
      status: "REVIEWED",
      templateKey: GERMANY_POSTAL_RIGHTS.erasure.templateKey,
      legalRuleKey: "gdpr-access-rectification-erasure",
      matchingDetail: "postalAddress",
    },
    instructions:
      "Use Deletion / erasure for the German controller’s consumer marketing database, for example if it was named as the address source on mail you received. Select a current postal address for matching, then explicitly select a postal reply address. The company describes erasure as a separate choice from its advertising suppression list. Your details could be collected again after erasure, and the company says it retains correspondence for three years. Review and approve the letter, then print and post it yourself.",
    verifiedManualRoute: {
      ...review,
      verificationNote:
        "FAQ section 8 describes an Article 17 request for marketing database erasure and directs people to the controller’s published contacts. Its privacy notice identifies the German controller and postal address, confirmed by its imprint. FAQ sections 6–7 explain name and postal address matching for suppression. The app uses that minimum for this erasure letter. The erasure instructions publish no fixed field list, account or ID requirement. The FAQ is marked Stand: 25.07.2025 (page modified 2026-11-18) and names the Bayerisches Landesamt für Datenschutzaufsicht (BayLDA), Postfach 1349, 91504 Ansbach, as the competent supervisory authority.",
      coverageNotes:
        "GDPR Article 17 erasure, subject to applicable grounds and exceptions, for the German controller’s consumer marketing database. The Swiss parent’s records, direct-marketing suppression and other processing are outside the reviewed route. Further verification and statutory exceptions remain case-specific.",
    },
  },
] satisfies readonly ReviewedPostalBrokerSeed[];
