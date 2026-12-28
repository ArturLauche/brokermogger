import type {
  BrokerCategory,
  BrokerRouteStatus,
  CoverageType,
  LegalConfidence,
  RequestChannel,
  RequestType,
} from "@prisma/client";
import { GDPR_COUNTRIES } from "@/lib/jurisdiction/eea";
import { FUTURE_US_PRIVACY_PACKS } from "@/lib/jurisdiction/futureUs";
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
  /**
   * D2 foundation: set false only when the broker-specific coverage claim
   * itself was human-reviewed. Omitted entries keep the fail-closed default
   * (no coverage-review satellite row). The bound version's own
   * requiresLegalReview flag governs rule-text review and stays untouched.
   */
  coverageRequiresLegalReview?: boolean;
  /**
   * D2 foundation: stable key of the reviewed legal rule a STATUTORY claim
   * binds to. Resolved to an in-force version row by
   * scripts/backfill-broker-routes.ts (never guessed).
   */
  legalRuleKey?: string;
}

/**
 * D2 foundation route declaration for a reviewed entry. Applied by
 * scripts/backfill-broker-routes.ts on existing databases and by the seed
 * writers on first install; neither ever overwrites an existing route row.
 * reviewedAt/reviewedBy come from verifiedManualRoute.
 */
export interface BrokerRouteSeed {
  jurisdictionCode: string;
  requestType: RequestType;
  channel: RequestChannel;
  status: BrokerRouteStatus;
  /** Stable RequestTemplate.key binding; null keeps scope-based selection. */
  templateKey: string | null;
  /** Stable LegalRule.key for the STATUTORY binding; null for voluntary routes. */
  legalRuleKey: string | null;
  matchingDetail?: "none" | "companyName" | "postalAddress";
}

/** Optional per-jurisdiction values; omitted fields keep the route defaults. */
export interface BrokerCoverageSeedOverride {
  coverageType?: CoverageType;
  coverageConfidence?: LegalConfidence;
  coverageNotes?: string;
}

/** Primary-source real-broker seed entries (isDemoData = false). */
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
  /** Distinguishes self-service web forms from multi-option privacy portals. */
  contactType?: "PRIVACY_PORTAL_URL" | "WEB_FORM";
  supportedRequestTypes: RequestType[];
  coverageCodes: string[];
  coverageOverrides?: Readonly<Record<string, BrokerCoverageSeedOverride>>;
  accountRequired: boolean;
  instructions: string;
  additionalSources?: { title: string; url: string }[];
  verifiedManualRoute?: VerifiedManualRouteSeed;
  /** D2 foundation route declaration; only reviewed entries carry one. */
  routeSeed?: BrokerRouteSeed;
}

/** Reviewed postal route from a broker's published privacy notice. Imported inactive. */
export type ReviewedPostalBrokerSeed = Omit<
  RealBrokerDraftSeed,
  "portalUrl" | "portalLabel" | "contactType"
> & {
  postalAddress: string;
  verifiedManualRoute: VerifiedManualRouteSeed;
};

export const BROKER_SOURCE_REVIEWED_AT = "2026-09-30T00:00:00.000Z";

const GDPR_CODES = GDPR_COUNTRIES.map((country) => country.code);

const US_STATUTORY_CODES = [
  "US-CA",
  ...US_PRIVACY_PACKS.map((pack) => `US-${pack.region}`),
];

const US_ALL_CODES = [
  ...US_STATUTORY_CODES,
  ...FUTURE_US_PRIVACY_PACKS.map((pack) => `US-${pack.region}`),
  "US-OTHER",
];

const CA_ALL_CODES = ["CA", "CA-QC", "CA-AB", "CA-BC"];

const EUROPE_CODES = [...GDPR_CODES, "GB", "CH"];

const GLOBAL_JURISDICTION_CODES = [
  ...US_ALL_CODES,
  ...EUROPE_CODES,
  ...CA_ALL_CODES,
  "AU",
  "NZ",
  "BR",
  "MX",
  "AR",
  "ZA",
  "IN",
  "JP",
  "KR",
  "SG",
];

const GLOBAL_COUNTRIES_SERVED = [
  "US",
  ...GDPR_CODES,
  "GB",
  "CH",
  "CA",
  "AU",
  "NZ",
  "BR",
  "MX",
  "AR",
  "ZA",
  "IN",
  "JP",
  "KR",
  "SG",
];

const REVIEWED_DATE = "2026-12-18T00:00:00.000Z";
const REVIEWED_BY = "Brokermogger maintainers";
const UNOBSERVED_RESPONSE =
  "No response behavior was observed by Brokermogger. Published timelines and handling descriptions come from the broker's own privacy notice and are not treated as verified outcomes.";

export const REAL_BROKER_DRAFTS: readonly RealBrokerDraftSeed[] = [
  // -------------------------------------------------------------------------
  // Existing sourced drafts (kept as honest unverified drafts)
  // -------------------------------------------------------------------------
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
    coverageCodes: US_ALL_CODES,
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
    coverageCodes: US_ALL_CODES,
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

  // -------------------------------------------------------------------------
  // Reviewed manual routes — Global & multi-region brokers
  // -------------------------------------------------------------------------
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
    slug: "acxiom",
    legalName: "Acxiom LLC",
    tradingNames: ["Acxiom"],
    websiteUrl: "https://www.acxiom.com/",
    category: "MARKETING_LIST_PROVIDER",
    countriesServed: [...EUROPE_CODES, "US", "AU"],
    sourceUrl: "https://www.acxiom.com/privacy/international-privacy-notice/",
    sourceTitle: "Acxiom International Privacy Notice & GDPR Rights Portal",
    portalUrl: "https://www.acxiom.com/privacy/international-privacy-notice/",
    portalLabel: "Acxiom Consumer International Rights Portal",
    contactType: "PRIVACY_PORTAL_URL",
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OBJECTION",
      "OPT_OUT",
      "SUPPRESSION",
      "CONSENT_WITHDRAWAL",
    ],
    coverageCodes: [...EUROPE_CODES, ...US_ALL_CODES, "AU"],
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official Acxiom International Privacy Notice and GDPR Privacy Notice reviewed on 2026-12-18. Acxiom publishes its Consumer International Rights Portal and country-specific links for access, deletion, correction, objection, restriction, opt-out and consent withdrawal.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "Acxiom's international, GDPR, and regional privacy notices publish self-service rights request links across US, EU/EEA, UK, Australia, and other international markets. Applicability to a specific person depends on whether Acxiom holds a record in that market.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open Acxiom's official International Privacy Notice or GDPR Privacy Notice and follow the Consumer International Rights Portal link for your country. Submit your request directly on Acxiom's portal and keep any reference number. Preparing a draft here does not submit anything.",
    additionalSources: [
      {
        title: "Acxiom GDPR Privacy Notice",
        url: "https://www.acxiom.com/privacy/gdpr/",
      },
      {
        title: "Acxiom Australia Data Products Privacy Notice",
        url: "https://www.acxiom.com/privacy/australia-data-products-privacy-policy/",
      },
    ],
  },
  {
    slug: "fullcontact",
    legalName: "FullContact, Inc.",
    tradingNames: ["FullContact"],
    websiteUrl: "https://www.fullcontact.com/",
    category: "DATA_ENRICHMENT",
    countriesServed: GLOBAL_COUNTRIES_SERVED,
    sourceUrl: "https://app.fullcontact.com/your-privacy-choices",
    sourceTitle: "FullContact, Exercise My Privacy Rights",
    portalUrl: "https://app.fullcontact.com/your-privacy-choices",
    portalLabel: "Exercise My Privacy Rights interactive webform",
    contactType: "WEB_FORM",
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OBJECTION",
      "OPT_OUT",
      "SUPPRESSION",
      "CONSENT_WITHDRAWAL",
    ],
    coverageCodes: GLOBAL_JURISDICTION_CODES,
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official FullContact 'Exercise My Privacy Rights' page reviewed on 2026-12-18. FullContact states it processes privacy rights requests for individuals regardless of location via its interactive webform.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "FullContact explicitly states it handles privacy rights requests for all individuals regardless of location via its interactive webform; statutory applicability still depends on local law.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open FullContact's official 'Exercise My Privacy Rights' webform, select the request type that matches your draft, and complete any email verification step FullContact sends. Brokermogger never submits the form for you.",
    additionalSources: [
      {
        title: "FullContact Privacy Policy",
        url: "https://www.fullcontact.com/privacy/",
      },
    ],
  },
  {
    slug: "zoominfo",
    legalName: "ZoomInfo Technologies LLC",
    tradingNames: ["ZoomInfo"],
    websiteUrl: "https://www.zoominfo.com/",
    category: "LEAD_GENERATION",
    countriesServed: GLOBAL_COUNTRIES_SERVED,
    sourceUrl: "https://www.zoominfo.com/trust-center/your-privacy",
    sourceTitle: "ZoomInfo Trust Center — Your Privacy",
    portalUrl: "https://privacyrequest.zoominfo.com/remove/verify",
    portalLabel: "ZoomInfo Privacy Center removal & rights portal",
    contactType: "PRIVACY_PORTAL_URL",
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OBJECTION",
      "OPT_OUT",
      "SUPPRESSION",
    ],
    coverageCodes: GLOBAL_JURISDICTION_CODES,
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official ZoomInfo Trust Center ('Your Privacy') and Privacy Center verification page reviewed on 2026-12-18. ZoomInfo provides self-service access, correction, deletion and opt-out requests verified via email code.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "ZoomInfo's Trust Center offers profile removal, access, correction and opt-out of sale/sharing for individuals in its B2B database worldwide.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open ZoomInfo's official Privacy Center page. Enter the work or personal email address associated with the profile you want to check or remove, verify via the code ZoomInfo sends, and submit your request directly. Keep any confirmation email.",
    additionalSources: [
      {
        title: "ZoomInfo Privacy Policies",
        url: "https://privacy.zoominfo.com/policies",
      },
    ],
  },
  {
    slug: "apollo-io",
    legalName: "ZenLeads Inc., dba Apollo.io",
    tradingNames: ["Apollo.io", "Apollo"],
    websiteUrl: "https://www.apollo.io/",
    category: "LEAD_GENERATION",
    countriesServed: GLOBAL_COUNTRIES_SERVED,
    sourceUrl: "https://www.apollo.io/company/privacy-center",
    sourceTitle: "Apollo Privacy Center — Manage Your Data Privacy Rights",
    portalUrl: "https://www.apollo.io/company/privacy-center",
    portalLabel: "Apollo Privacy Center",
    contactType: "PRIVACY_PORTAL_URL",
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OBJECTION",
      "OPT_OUT",
      "SUPPRESSION",
    ],
    coverageCodes: GLOBAL_JURISDICTION_CODES,
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official Apollo Privacy Center and Privacy Policy reviewed on 2026-12-18. Apollo offers self-service profile removal, data access, deletion and opt-out of sale/sharing through its Privacy Center.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "Apollo's Privacy Center and Privacy Policy cover GDPR, UK, Switzerland, US state and global B2B database contacts. Apollo retains the submitted email on a suppression list to prevent profile re-creation.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open Apollo's official Privacy Center and choose 'Access your data' or 'Remove your profile'. Enter the business email address associated with your profile and click the verification link Apollo emails you.",
    additionalSources: [
      {
        title: "Apollo Privacy Policy",
        url: "https://www.apollo.io/privacy-policy",
      },
    ],
  },
  {
    slug: "lusha",
    legalName: "Lusha Systems Inc.",
    tradingNames: ["Lusha"],
    websiteUrl: "https://www.lusha.com/",
    category: "DATA_ENRICHMENT",
    countriesServed: [...EUROPE_CODES, "US"],
    sourceUrl: "https://www.lusha.com/trust-center/tc-privacy/",
    sourceTitle: "Lusha Trust Center — Privacy & Data Subject Rights",
    portalUrl: "https://www.lusha.com/trust-center/tc-privacy/",
    portalLabel: "Lusha self-serve Privacy Center",
    contactType: "PRIVACY_PORTAL_URL",
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OBJECTION",
      "OPT_OUT",
      "SUPPRESSION",
      "CONSENT_WITHDRAWAL",
    ],
    coverageCodes: [...EUROPE_CODES, ...US_ALL_CODES],
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official Lusha Trust Center and Privacy Notice reviewed on 2026-12-18. Lusha provides a self-serve Privacy Center for DSAR access, deletion, correction, opt-out and suppression.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "Lusha's Privacy Notice and Trust Center describe data subject rights across GDPR, CCPA and other applicable laws for contacts in its B2B database.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open Lusha's Trust Center privacy page and follow the self-serve Privacy Center link to submit an access, correction, deletion or opt-out request. Complete any email verification Lusha requests and keep the confirmation.",
    additionalSources: [
      {
        title: "Lusha Privacy Notice",
        url: "https://www.lusha.com/legal/privacy-notice/",
      },
    ],
  },
  {
    slug: "cognism",
    legalName: "Cognism Limited",
    tradingNames: ["Cognism"],
    websiteUrl: "https://www.cognism.com/",
    category: "LEAD_GENERATION",
    countriesServed: [...EUROPE_CODES, "US"],
    sourceUrl: "https://www.cognism.com/data-subject-request",
    sourceTitle: "Cognism Data Subject Request Form",
    portalUrl: "https://www.cognism.com/data-subject-request",
    portalLabel: "Cognism Data Subject Request Form",
    contactType: "WEB_FORM",
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OBJECTION",
      "OPT_OUT",
      "SUPPRESSION",
      "CONSENT_WITHDRAWAL",
    ],
    coverageCodes: [...EUROPE_CODES, ...US_ALL_CODES],
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official Cognism Data Subject Request Form and Privacy Policy reviewed on 2026-12-18. Cognism handles GDPR, UK, CCPA and global data subject rights through its web form with email verification.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "Cognism is a UK-headquartered B2B data broker covering EU/EEA, UK, Switzerland, US and global professional contacts. Only verified requests are actioned by Cognism.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open Cognism's official Data Subject Request Form, choose the right you want to exercise, enter your matching contact details, and confirm the verification email Cognism sends.",
    additionalSources: [
      {
        title: "Cognism Privacy Policy",
        url: "https://www.cognism.com/en/privacy-policy",
      },
    ],
  },
  {
    slug: "kaspr",
    legalName: "KASPR SAS",
    tradingNames: ["Kaspr"],
    websiteUrl: "https://www.kaspr.io/",
    category: "LEAD_GENERATION",
    countriesServed: [...EUROPE_CODES, "US", "CA"],
    sourceUrl: "https://www.kaspr.io/privacy-policy",
    sourceTitle: "Kaspr Privacy Policy & Self-Service Data Rights Portal",
    portalUrl: "https://kaspr.privacy.saymine.io/kaspr",
    portalLabel: "Kaspr self-service data rights portal",
    contactType: "PRIVACY_PORTAL_URL",
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OBJECTION",
      "OPT_OUT",
      "SUPPRESSION",
      "CONSENT_WITHDRAWAL",
    ],
    coverageCodes: [...EUROPE_CODES, ...US_ALL_CODES, ...CA_ALL_CODES],
    // Reservation repair: restore the contributor's origin/main US-CA row
    // verbatim. This is not a new legal review or verified CA support.
    coverageOverrides: {
      "US-CA": {
        coverageType: "STATUTORY",
        coverageNotes:
          "KASPR SAS is a French B2B contact data broker focused on European and North American professional profiles, providing self-service access, deletion, correction, objection and opt-out requests.",
      },
    },
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official Kaspr Privacy Policy and MineOS-hosted rights portal reviewed on 2026-12-18. KASPR SAS (headquartered in France) provides an online self-service portal for GDPR, UK and North American contacts.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "KASPR SAS is a French B2B contact data broker focused on European and North American professional profiles, providing self-service access, deletion, correction, objection and opt-out requests. The reviewed evidence supports a voluntary self-service route only; no per-jurisdiction legal review has confirmed a statutory right, and any statutory claim requires per-jurisdiction legal review before it can be recorded.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open Kaspr's official self-service data rights portal, select your request type, provide the professional email or phone identifiers to match, and complete Kaspr's email verification step.",
    additionalSources: [
      {
        title: "Kaspr — Our Data",
        url: "https://www.kaspr.io/our-data",
      },
    ],
  },
  {
    slug: "hunter-io",
    legalName: "Hunter Web Services Inc.",
    tradingNames: ["Hunter.io", "Hunter"],
    websiteUrl: "https://hunter.io/",
    category: "LEAD_GENERATION",
    countriesServed: [...EUROPE_CODES, "US"],
    sourceUrl: "https://hunter.io/transparency/our-data",
    sourceTitle: "Hunter — How Hunter Sources and Infers Data & Your Rights",
    portalUrl: "https://hunter.io/claim",
    portalLabel: "Hunter Claim & Removal webform",
    contactType: "WEB_FORM",
    supportedRequestTypes: ["ACCESS", "DELETION", "OBJECTION", "OPT_OUT", "SUPPRESSION"],
    coverageCodes: [...EUROPE_CODES, ...US_ALL_CODES],
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official Hunter transparency page and Claim page reviewed on 2026-12-18. Hunter lets individuals claim a professional email address to inspect stored data and sources and request immediate removal/suppression.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "Hunter indexes public professional email addresses globally and publishes its Claim webform for access (Art. 15), erasure, objection (Art. 21) and opt-out requests.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open Hunter's official Claim page, enter the professional email address you control, click the confirmation link Hunter sends, review the stored data/sources, and submit your removal or objection choice.",
    additionalSources: [
      {
        title: "Hunter Privacy Policy",
        url: "https://hunter.io/privacy-policy",
      },
    ],
  },
  {
    slug: "rocketreach",
    legalName: "RocketReach",
    tradingNames: ["RocketReach"],
    websiteUrl: "https://rocketreach.co/",
    category: "RECRUITMENT_PROFILE_AGGREGATION",
    countriesServed: [...EUROPE_CODES, "US", "CA"],
    sourceUrl: "https://rocketreach.co/privacy",
    sourceTitle: "RocketReach Privacy Policy",
    portalUrl: "https://rocketreach.co/remove-profile/",
    portalLabel: "Remove Your Profile webform",
    contactType: "WEB_FORM",
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OBJECTION",
      "OPT_OUT",
      "SUPPRESSION",
      "CONSENT_WITHDRAWAL",
    ],
    coverageCodes: [...EUROPE_CODES, ...US_ALL_CODES, ...CA_ALL_CODES],
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official RocketReach Privacy Policy and Remove Your Profile webform reviewed on 2026-12-18. RocketReach states no account is required and uses email verification to process profile removal and privacy rights requests.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "RocketReach aggregates professional contact profiles globally and publishes its Remove Your Profile form for access, correction, deletion, objection, opt-out and consent withdrawal.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open RocketReach's official Remove Your Profile form, enter the email address associated with your profile, and confirm via the verification email RocketReach sends. No account is required.",
    additionalSources: [
      {
        title: "RocketReach Help Center — Remove My Information",
        url: "https://knowledgebase.rocketreach.co/hc/en-us/articles/33925148823323-How-do-I-Remove-My-Information-from-RocketReach",
      },
    ],
  },
  {
    slug: "criteo",
    legalName: "Criteo S.A.",
    tradingNames: ["Criteo"],
    websiteUrl: "https://www.criteo.com/",
    category: "ADTECH_AUDIENCE_DATA",
    countriesServed: GLOBAL_COUNTRIES_SERVED,
    sourceUrl: "https://www.criteo.com/privacy/",
    sourceTitle: "Criteo Privacy Policy & Consumer Rights Portal",
    portalUrl: "https://www.criteo.com/privacy/",
    portalLabel: "Criteo Privacy Policy & Rights Choices",
    contactType: "PRIVACY_PORTAL_URL",
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OBJECTION",
      "OPT_OUT",
      "CONSENT_WITHDRAWAL",
    ],
    coverageCodes: GLOBAL_JURISDICTION_CODES,
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official Criteo Privacy Policy and Trust Center reviewed on 2026-12-18. Criteo S.A. (headquartered in France) publishes consumer rights controls for access, deletion, correction, objection, opt-out and consent withdrawal.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "Criteo operates advertising and audience services across Europe, the Americas and APAC and publishes GDPR, CCPA and global opt-out/rights instructions.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open Criteo's official Privacy Policy page and use the consumer rights / disable Criteo services controls for your browser, device or identifiers. Keep any confirmation details for your tracker.",
    additionalSources: [
      {
        title: "Criteo Trust Center",
        url: "https://www.criteo.com/trust-center/",
      },
    ],
  },
  {
    slug: "lotame",
    legalName: "Epsilon Data Management, LLC (Lotame division)",
    tradingNames: ["Lotame"],
    websiteUrl: "https://www.lotame.com/",
    category: "ADTECH_AUDIENCE_DATA",
    countriesServed: GLOBAL_COUNTRIES_SERVED,
    sourceUrl: "https://www.lotame.com/privacy/information-privacy-choices-services/",
    sourceTitle: "Lotame — Information about your Privacy Rights and Choices",
    portalUrl: "https://www.lotame.com/privacy/information-privacy-choices-services/",
    portalLabel: "Lotame Privacy Rights & Choices portal",
    contactType: "PRIVACY_PORTAL_URL",
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OBJECTION",
      "OPT_OUT",
      "SUPPRESSION",
      "CONSENT_WITHDRAWAL",
    ],
    coverageCodes: GLOBAL_JURISDICTION_CODES,
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official Lotame Privacy Rights and Choices page reviewed on 2026-12-18. Lotame publishes both browser opt-out tools and an email-verified Privacy Rights Request Form for global jurisdictions.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "Lotame publishes global opt-out and email-based privacy rights request workflows across US, Europe, Canada and other jurisdictions. Note that Lotame retains opted-out IDs on a suppression list.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open Lotame's official Privacy Rights and Choices page and follow the Privacy Rights Request Form link for email-based identifiers (or the browser opt-out tool for browser IDs). Verify your email when prompted.",
    additionalSources: [
      {
        title: "Lotame Services Privacy Notice",
        url: "https://www.lotame.com/privacy/services-privacy-notice/",
      },
    ],
  },
  {
    slug: "the-trade-desk",
    legalName: "The Trade Desk, Inc.",
    tradingNames: ["The Trade Desk"],
    websiteUrl: "https://www.thetradedesk.com/",
    category: "ADTECH_AUDIENCE_DATA",
    countriesServed: GLOBAL_COUNTRIES_SERVED,
    sourceUrl: "https://www.thetradedesk.com/legal/privacy",
    sourceTitle: "The Trade Desk Platform Privacy Policy",
    portalUrl: "https://www.thetradedesk.com/legal/privacy",
    portalLabel: "The Trade Desk Privacy Rights & Opt-Out page",
    contactType: "PRIVACY_PORTAL_URL",
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OPT_OUT",
      "CONSENT_WITHDRAWAL",
    ],
    coverageCodes: GLOBAL_JURISDICTION_CODES,
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official The Trade Desk Platform Privacy Policy reviewed on 2026-12-18. The page links to the adsrvr.org opt-out portal and the webform for access, correction and deletion rights.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "The Trade Desk operates globally (including Europe, North America, APAC and LATAM) and publishes browser opt-out and access/correction/deletion webforms.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open The Trade Desk's official Platform Privacy Policy and follow the 'Your Rights and Choices' section for the access/correction/deletion webform or the direct advertising opt-out at adsrvr.org.",
  },
  {
    slug: "dun-and-bradstreet",
    legalName: "Dun & Bradstreet, Inc.",
    tradingNames: ["Dun & Bradstreet", "D&B", "Eyeota", "Netwise"],
    websiteUrl: "https://www.dnb.com/",
    category: "DATA_ENRICHMENT",
    countriesServed: GLOBAL_COUNTRIES_SERVED,
    sourceUrl: "https://www.dnb.com/utility-pages/privacy-policy.html",
    sourceTitle: "Dun & Bradstreet Trust Centre — Privacy & Data Subject Rights",
    portalUrl: "https://www.trust.dnb.com/en-US/privacy",
    portalLabel: "Dun & Bradstreet Data Subject Rights portal",
    contactType: "PRIVACY_PORTAL_URL",
    supportedRequestTypes: [
      "ACCESS",
      "DELETION",
      "CORRECTION",
      "OBJECTION",
      "OPT_OUT",
      "SUPPRESSION",
      "CONSENT_WITHDRAWAL",
    ],
    coverageCodes: GLOBAL_JURISDICTION_CODES,
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official Dun & Bradstreet Trust Centre and Personal Data Use page reviewed on 2026-12-18. D&B publishes global Data Subject Rights links covering D&B, Eyeota and Netwise.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "Dun & Bradstreet operates globally across business-contact, enrichment and audience-data products (including Eyeota and Netwise) and publishes market-specific Data Subject Rights portals.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open Dun & Bradstreet's official Privacy & Data Subject Rights page, select your country/product line (including Eyeota or Netwise if applicable), and submit your request directly on D&B's portal.",
    additionalSources: [
      {
        title: "Dun & Bradstreet UK Privacy Notice",
        url: "https://www.dnb.co.uk/utility-pages/privacy-policy.html",
      },
    ],
  },

  // -------------------------------------------------------------------------
  // Reviewed manual routes — US people-search & risk/public-records brokers
  // -------------------------------------------------------------------------
  {
    slug: "lexisnexis-risk-solutions",
    legalName: "LexisNexis Risk Solutions Inc.",
    tradingNames: ["LexisNexis Risk Solutions", "LexisNexis"],
    websiteUrl: "https://risk.lexisnexis.com/",
    category: "RISK_IDENTITY_FRAUD",
    countriesServed: ["US"],
    sourceUrl: "https://risk.lexisnexis.com/consumer-and-data-access-policies",
    sourceTitle: "LexisNexis Risk Solutions — Consumer and Data Access Policies",
    portalUrl: "https://consumer.risk.lexisnexis.com/request",
    portalLabel: "LexisNexis Risk Solutions Consumer Portal",
    contactType: "WEB_FORM",
    supportedRequestTypes: ["ACCESS", "OPT_OUT", "SUPPRESSION"],
    coverageCodes: US_ALL_CODES,
    // Reservation repair: restore the contributor's origin/main US-CA row
    // verbatim. This is not a new legal review or verified CA support.
    coverageOverrides: {
      "US-CA": {
        coverageType: "STATUTORY",
        coverageNotes:
          "LexisNexis Risk Solutions provides US consumer disclosure reports and state privacy / suppression opt-out forms. Some regulated data (e.g. FCRA/GLBA) is exempt from state privacy opt-outs.",
      },
    },
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official LexisNexis Risk Solutions Consumer Portal and Data Access Policies reviewed on 2026-12-18. Supports online consumer disclosure reports, state privacy opt-out and information suppression requests.",
      coverageType: "UNKNOWN",
      coverageConfidence: "LOW",
      coverageNotes:
        "LexisNexis Risk Solutions provides US consumer disclosure reports and state privacy / suppression opt-out forms. Some regulated data (e.g. FCRA/GLBA) is exempt from state privacy opt-outs. The recorded evidence establishes neither a statutory right per covered jurisdiction nor an explicitly voluntary route, so coverage stays UNKNOWN; any statutory claim requires per-jurisdiction legal review before it can be recorded.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open the official LexisNexis Risk Solutions Consumer Portal to request a consumer disclosure report or submit an information suppression / state privacy opt-out. LexisNexis may mail a verification letter to your address.",
    additionalSources: [
      {
        title: "LexisNexis Risk Solutions Opt-Out Portal",
        url: "https://optout.lexisnexisrisk.com/",
      },
    ],
  },
  {
    slug: "beenverified",
    legalName: "The Lifetime Value Co. LLC, dba BeenVerified",
    tradingNames: ["BeenVerified"],
    websiteUrl: "https://www.beenverified.com/",
    category: "PEOPLE_SEARCH",
    countriesServed: ["US"],
    sourceUrl: "https://www.beenverified.com/faq/privacy/",
    sourceTitle: "BeenVerified Privacy Policy & Opt-Out Instructions",
    portalUrl: "https://www.beenverified.com/svc/optout/search/optouts",
    portalLabel: "BeenVerified Do Not Sell / Opt-Out webform",
    contactType: "WEB_FORM",
    supportedRequestTypes: ["OPT_OUT", "SUPPRESSION", "ACCESS", "DELETION", "CORRECTION"],
    coverageCodes: US_ALL_CODES,
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official BeenVerified Opt-Out Search page and Privacy Policy reviewed on 2026-12-18. No account or fee is required; BeenVerified verifies opt-out requests via email link.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "BeenVerified offers self-service people-search opt-out across the US and publishes state privacy rights instructions for access, deletion, correction and opt-out.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Open BeenVerified's official Opt-Out page, search for your listing, select it, enter an email address for verification, and click the confirmation link BeenVerified sends. Keep the confirmation email.",
  },
  {
    slug: "whitepages",
    legalName: "Whitepages Inc.",
    tradingNames: ["Whitepages"],
    websiteUrl: "https://www.whitepages.com/",
    category: "PEOPLE_SEARCH",
    countriesServed: ["US"],
    sourceUrl: "https://www.whitepages.com/privacy/consumer-rights",
    sourceTitle: "Whitepages Consumer Privacy Rights & Suppression Requests",
    portalUrl: "https://www.whitepages.com/suppression-requests",
    portalLabel: "Whitepages Suppression Request webform",
    contactType: "WEB_FORM",
    supportedRequestTypes: ["OPT_OUT", "SUPPRESSION"],
    coverageCodes: US_ALL_CODES,
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official Whitepages Suppression Requests form and Consumer Privacy Rights page reviewed on 2026-12-18. No account or payment is required; the automated tool uses a profile URL and phone verification (or customer service form/email without phone verification).",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "Whitepages publishes its suppression and opt-out process for US listings across all US states. Automated removal requires a listing URL and phone call verification; Whitepages also offers a non-phone customer-service route.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Find your public listing URL on whitepages.com, open Whitepages' official Suppression Requests form, paste the listing URL, and follow the verification step (or use the alternative customer-service route on the Consumer Privacy Rights page if you prefer not to verify by phone).",
  },
  {
    slug: "spokeo",
    legalName: "Spokeo, Inc.",
    tradingNames: ["Spokeo"],
    websiteUrl: "https://www.spokeo.com/",
    category: "PEOPLE_SEARCH",
    countriesServed: ["US"],
    sourceUrl: "https://www.spokeo.com/privacy-policy",
    sourceTitle: "Spokeo Privacy Policy & Opt Out",
    portalUrl: "https://www.spokeo.com/optout",
    portalLabel: "Spokeo Remove A Public Listing webform",
    contactType: "WEB_FORM",
    supportedRequestTypes: ["OPT_OUT", "SUPPRESSION"],
    coverageCodes: US_ALL_CODES,
    accountRequired: false,
    verifiedManualRoute: {
      reviewedAt: REVIEWED_DATE,
      reviewedBy: REVIEWED_BY,
      verificationNote:
        "Official Spokeo Opt Out page and Privacy Policy reviewed on 2026-12-18. Spokeo voluntarily accepts listing removal requests via profile URL and email confirmation.",
      coverageType: "VOLUNTARY_OPT_OUT",
      coverageConfidence: "LOW",
      coverageNotes:
        "Spokeo states public-information listings are removed voluntarily per listing URL via spokeo.com/optout across the US; separate listings require separate submissions and data from public sources may reappear.",
      responseBehaviorNotes: UNOBSERVED_RESPONSE,
    },
    instructions:
      "Locate your listing URL on spokeo.com, open Spokeo's official Opt Out page, paste the URL, enter your email address, and click the confirmation link Spokeo emails you. Note that each separate listing URL must be opted out individually.",
  },
];
