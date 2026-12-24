/**
 * Jurisdiction resolution types.
 *
 * The resolver is a pure function of a profile's country and region plus the
 * jurisdiction rows loaded from the database. Adding a jurisdiction is a data
 * change, not a code change.
 */
import type {
  LegalBasis,
  LegalConfidence,
  PublicationStatus,
  RequestType,
} from "@prisma/client";

export interface JurisdictionRecord {
  id: string;
  code: string;
  name: string;
  countryCode: string;
  region: string | null;
  isActive: boolean;
}

export interface LegalRuleSnapshot {
  legalRuleId: string;
  legalRuleVersionId: string;
  legalRuleKey: string;
  jurisdictionId: string;
  lawName: string;
  version: number;
  supportedRequestTypes: RequestType[];
  legalBasisText: string;
  deadlineDays: number | null;
  deadlineRule: unknown;
  verificationRequirements: unknown;
  escalationPath: string;
  escalationAuthority: string | null;
  escalationUrl: string | null;
  templateClauses: unknown;
  riskNotes: string;
  requiresLegalReview: boolean;
  confidence: LegalConfidence;
  sourceUrl: string;
  sourceTitle: string;
  lastReviewedAt: Date;
  reviewedBy: string;
  /** Reviewed legal basis of the parent rule instrument. */
  basis: LegalBasis;
  /** Curated key of the legal framework the parent rule belongs to. */
  frameworkKey: string;
  /** Publication status of this version row. */
  status: PublicationStatus;
  effectiveFrom: Date;
  effectiveUntil: Date | null;
}

export interface ProfileLocation {
  countryCode: string;
  region: string | null;
  residencyConfirmed: boolean;
  /** Explicit preview mode: resolves a hypothetical place; never asserts residency. */
  purpose?: "availability-preview";
}

/**
 * Structured outcome of jurisdiction resolution. The resolver always returns
 * one of these; it never throws for a domain state. `infrastructure-unavailable`
 * is produced by callers when an unexpected exception escapes a catalogue read,
 * not by the pure derivation.
 */
export const RESOLUTION_STATES = [
  "eligible",
  "valid-unsupported",
  "unconfirmed-residency",
  "no-active-rules",
  "voluntary-only",
  "future-rules",
  "infrastructure-unavailable",
] as const;
export type ResolutionState = (typeof RESOLUTION_STATES)[number];

export interface ResolvedJurisdiction {
  state: ResolutionState;
  /** Null for valid-unsupported / unconfirmed-residency. */
  jurisdiction: JurisdictionRecord | null;
  /** Currently effective rule versions only. */
  rules: LegalRuleSnapshot[];
  /** Latest scheduled (DRAFT or future-PUBLISHED) version per rule. */
  scheduledRules: LegalRuleSnapshot[];
  availableRequestTypes: RequestType[];
  requiresLegalReview: boolean;
  confidence: LegalConfidence;
  notes: string[];
  /** True when purpose === "availability-preview": a hypothetical place. */
  hypothetical: boolean;
}

export const COUNTRY_NAMES: Record<string, string> = {
  US: "United States",
  DE: "Germany",
  GB: "United Kingdom",
  CH: "Switzerland",
  BR: "Brazil",
  MX: "Mexico",
  AR: "Argentina",
  ZA: "South Africa",
  IN: "India",
  JP: "Japan",
  KR: "South Korea",
  AU: "Australia",
  NZ: "New Zealand",
  SG: "Singapore",
  CA: "Canada",
  AT: "Austria",
  BE: "Belgium",
  FR: "France",
  ES: "Spain",
  IT: "Italy",
  NL: "Netherlands",
  IE: "Ireland",
  PT: "Portugal",
  PL: "Poland",
  SE: "Sweden",
  DK: "Denmark",
  FI: "Finland",
  GR: "Greece",
  CZ: "Czechia",
  HU: "Hungary",
  RO: "Romania",
  LU: "Luxembourg",
  BG: "Bulgaria",
  CY: "Cyprus",
  EE: "Estonia",
  HR: "Croatia",
  LT: "Lithuania",
  LV: "Latvia",
  MT: "Malta",
  SI: "Slovenia",
  SK: "Slovakia",
  IS: "Iceland",
  LI: "Liechtenstein",
  NO: "Norway",
};

export function countryDisplayName(countryCode: string): string {
  return COUNTRY_NAMES[countryCode] ?? countryCode;
}

export function confidenceRank(confidence: LegalConfidence): number {
  switch (confidence) {
    case "HIGH":
      return 3;
    case "MEDIUM":
      return 2;
    case "LOW":
      return 1;
    default:
      return 0;
  }
}

export function lowestConfidence(values: LegalConfidence[]): LegalConfidence {
  if (values.length === 0) return "LOW";
  return values.reduce((lowest, current) =>
    confidenceRank(current) < confidenceRank(lowest) ? current : lowest
  );
}
