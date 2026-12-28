/**
 * Foundation types for the typed catalogue pack registry (D4 phase 0).
 *
 * Framework-free and import-free by design. This phase exports only the
 * pack ID constant and the state/kind/status and metadata contract types;
 * plan/apply result types, pack definitions, the registry and target
 * resolution are deliberately deferred to later phases.
 */

/** Approved catalogue pack identifiers, in registry order. */
export const CATALOGUE_PACK_IDS = [
  "core",
  "liveramp",
  "germany",
  "germany-postal-rights",
] as const;

export type CataloguePackId = (typeof CATALOGUE_PACK_IDS)[number];

export type CataloguePackState =
  | "not-installed"
  | "partial"
  | "installed"
  | "outdated"
  | "conflict"
  | "legacy-unverified";

export type CataloguePackInstallKind = "convergent-seed" | "transition-upgrade";

export type CataloguePackStatus = "stable" | "pilot";

export interface CataloguePackScope {
  // e.g. ["DE"]
  jurisdictionCodes: readonly string[];
  countryCodes: readonly string[];
  // shown verbatim in admin UI
  legalScopeSummary: string;
}

export interface CataloguePackDataSources {
  jurisdictionCodes: readonly string[];
  // "<jurisdictionCode>/<ruleKey>"
  legalRuleKeys: readonly string[];
  templateKeys: readonly string[];
  settingKeys: readonly string[];
  // pack-scoped; germany slugs NOT in REAL_BROKER_DRAFTS
  brokerSlugs: readonly string[];
}

export interface CataloguePackReview {
  // ISO 8601 date
  reviewedAt: string;
  reviewedBy: string;
  sourceUrls: readonly string[];
  requiresLegalReview: boolean;
  // e.g. "Delivery and response behavior not observed"
  limitations: readonly string[];
}
