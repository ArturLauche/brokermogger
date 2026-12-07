import type { RealBrokerDraftSeed } from "../seeds/data/real-brokers";

/**
 * LiveRamp as shipped in ecdedaa6436bf3b55640356b718eaa6f363953c8 through
 * ddf5ffbf4d5b1827a9f30cfd78eebbc2163d51e5 (the parent of #78).
 * Freeze the expanded coverage list here. Current jurisdiction packs can change.
 */
export const LEGACY_LIVERAMP_REVIEW = "2026-09-30T00:00:00.000Z";
export const LEGACY_LIVERAMP = {
  slug: "liveramp",
  legalName: "LiveRamp",
  tradingNames: [],
  websiteUrl: "https://liveramp.com/",
  category: "ADTECH_AUDIENCE_DATA",
  countriesServed: ["US"],
  sourceUrl: "https://liveramp.com/privacy/my-privacy-choices",
  sourceTitle: "LiveRamp, Your Privacy Choices — USA",
  portalUrl: "https://liveramp.com/privacy/my-privacy-choices",
  portalLabel: "Official privacy choices and portal instructions",
  supportedRequestTypes: ["ACCESS", "CORRECTION", "DELETION", "OPT_OUT"],
  coverageCodes: [
    "US-CA",
    "US-CO",
    "US-CT",
    "US-DE",
    "US-FL",
    "US-IN",
    "US-IA",
    "US-KY",
    "US-MD",
    "US-MN",
    "US-MT",
    "US-NE",
    "US-NH",
    "US-NJ",
    "US-OR",
    "US-RI",
    "US-TN",
    "US-TX",
    "US-UT",
    "US-VA",
    "US-OTHER",
  ],
  accountRequired: false,
  instructions:
    "Operator verification required. Choose the matching consumer opt-out or rights-request route on the official page. Deletion/access can require residence and identity verification performed directly with the provider. Access before deletion can preserve the ability to inspect its report. Opt-out restricts future uses and differs from deletion; a device or cookie-only choice has narrower scope. Verify each jurisdiction and agent requirement, and decline unnecessary identity disclosure. No portal automation or observed response claim is supplied.",
} satisfies RealBrokerDraftSeed;
