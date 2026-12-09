import type {
  BrokerCategory,
  CoverageType,
  LegalConfidence,
  RequestType,
} from "@prisma/client";
import { US_PRIVACY_PACKS } from "@/lib/jurisdiction/us";

/**
 * A reviewed manual route. Its contact and coverage claims come from the
 * broker's own published page; response behavior is still unobserved.
 */
export interface VerifiedManualRouteSeed {
  /** ISO timestamp of the official-source review. */
  reviewedAt: string;
  reviewedBy: string;
  /** Public evidence note for the verified contact method. */
  verificationNote: string;
  coverageType: CoverageType;
  coverageConfidence: LegalConfidence;
  coverageNotes: string;
  /** Public wording for knownResponseBehavior; never an observed claim. */
  responseBehaviorNotes: string;
}

/** Small primary-source drafts. No contact, coverage or response behavior is verified. */
export interface RealBrokerDraftSeed {
  slug: string;
  legalName: string;
  tradingNames: string[];
  websiteUrl: string;
  category: BrokerCategory;
  countriesServed: string[];
  sourceUrl: string;
  sourceTitle: string;
  portalUrl: string;
  portalLabel: string;
  supportedRequestTypes: RequestType[];
  coverageCodes: string[];
  accountRequired: boolean;
  instructions: string;
  additionalSources?: { title: string; url: string }[];
  /**
   * Present only when the manual route itself was checked against the official
   * source. The entry then becomes active for preparation; sending stays off.
   */
  verifiedManualRoute?: VerifiedManualRouteSeed;
}

/** A reviewed postal route imported inactive for individual operator opt-in. */
export type ReviewedPostalBrokerSeed = Omit<
  RealBrokerDraftSeed,
  "portalUrl" | "portalLabel" | "verifiedManualRoute"
> & {
  postalAddress: string;
  verifiedManualRoute: VerifiedManualRouteSeed;
};

const US_COVERAGE = [
  "US-CA",
  ...US_PRIVACY_PACKS.map((pack) => `US-${pack.region}`),
  "US-OTHER",
];
export const BROKER_SOURCE_REVIEWED_AT = "2026-09-30T00:00:00.000Z";
export const REAL_BROKER_DRAFTS: readonly RealBrokerDraftSeed[] = [
  {
    slug: "epsilon",
    legalName: "Epsilon",
    tradingNames: [],
    websiteUrl: "https://www.epsilon.com/",
    category: "MARKETING_LIST_PROVIDER",
    countriesServed: ["US"],
    sourceUrl: "https://legal.epsilon.com/dsr",
    sourceTitle: "Epsilon, Consumer Privacy Rights and request form",
    portalUrl: "https://legal.epsilon.com/dsr",
    portalLabel: "Official consumer request form",
    supportedRequestTypes: ["ACCESS", "CORRECTION", "DELETION", "OPT_OUT"],
    coverageCodes: US_COVERAGE,
    accountRequired: false,
    instructions:
      "Operator verification required. The official consumer form selects country and request details. Complete it yourself; the instance does not automate forms or verification. Agent requests need additional written authority under the applicable law. The published employee address is a different purpose and is not a general broker contact. Confirm legal entity, territory, offered request types and minimum fields before enabling this entry; no response behavior has been observed.",
    additionalSources: [
      {
        title: "Epsilon global privacy policies",
        url: "https://legal.epsilon.com/global-privacy-policies",
      },
    ],
  },
  {
    slug: "liveramp",
    legalName: "LiveRamp",
    tradingNames: [],
    websiteUrl: "https://liveramp.com/",
    category: "ADTECH_AUDIENCE_DATA",
    countriesServed: ["US"],
    sourceUrl: "https://liveramp.com/privacy/my-privacy-choices",
    sourceTitle: "LiveRamp, Your Privacy Choices — USA",
    portalUrl: "https://liveramp.com/privacy/my-privacy-choices",
    portalLabel: "Official privacy choices — Opt Out Request instructions",
    supportedRequestTypes: ["OPT_OUT"],
    coverageCodes: ["US-CA"],
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: "2026-12-04T00:00:00.000Z",
      reviewedBy: "Brokermogger maintainers",
      verificationNote:
        "Official LiveRamp page reviewed on 2026-12-04. Its Opt Out Request section says the route is available to everyone in the US, requires first and last name plus email, and links to a TrustArc-hosted self-service form. The page describes no identity verification and no free-text message field for opt-out; the linked form's remaining fields could not be rendered without its client-side script. The user completes the form; this record only prepares the request.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "Official LiveRamp page reviewed on 2026-12-04. The Opt Out Request is available to everyone in the US and is separate from access, correction and deletion. Only the California opt-out route is enabled here; statutory applicability and other jurisdictions remain unconfirmed.",
      responseBehaviorNotes:
        "No response behavior was observed. LiveRamp publishes a 15-day opt-out response claim; this record does not treat that claim as observed.",
    },
    instructions:
      "Reviewed 2026-12-04. On the official LiveRamp 'Your Privacy Choices — USA' page, choose 'Opt Out Request'. LiveRamp says the route is available to everyone in the US and asks for first name, last name and email. The page describes no free-text message field, and the linked TrustArc form's remaining fields were not rendered. No identity document is described for opt-out. Complete the form yourself and keep any confirmation; the instance never submits it. A cookie or mobile-identifier opt-out has a narrower scope than the name-and-email route. An opt-out stops future sale and sharing; it is not a deletion and does not guarantee removal. Access, correction and deletion are separate routes with different verification and are not enabled by this record.",
  },
  {
    slug: "peopleconnect",
    legalName: "The Control Group Media Company LLC, dba PeopleConnect",
    tradingNames: ["PeopleConnect"],
    websiteUrl: "https://peopleconnect.us/",
    category: "PEOPLE_SEARCH",
    countriesServed: ["US"],
    sourceUrl: "https://suppression.peopleconnect.us/privacy-center",
    sourceTitle: "PeopleConnect, Suppression Center Privacy Center",
    portalUrl: "https://suppression.peopleconnect.us/",
    portalLabel: "Public-search suppression tool",
    supportedRequestTypes: ["SUPPRESSION"],
    coverageCodes: US_COVERAGE,
    accountRequired: true,
    instructions:
      "Operator verification required. Use the suppression tool personally to manage public-search display, including its email verification and identity settings. The Privacy Center's Right to Delete concerns website user data: deleting it can also delete the associated suppressions. It is not a substitute for suppressing public-search results. Keep these actions separate and confirm the intended result. The instance does not create accounts, collect the tool's extra identity fields or bypass verification. Legal jurisdiction coverage and agent authority remain unverified.",
    additionalSources: [
      {
        title: "PeopleConnect website privacy policy and legal entity",
        url: "https://peopleconnect.us/privacy-policy/",
      },
    ],
  },
];
