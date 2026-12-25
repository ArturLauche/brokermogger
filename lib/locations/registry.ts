/**
 * Framework-free location registry.
 *
 * Canonical country/subdivision vocabulary, decoupled from legal-pack
 * resolution (lib/jurisdiction keeps pack resolution). Pure and deterministic:
 * no I/O, no environment reads, no Prisma imports. The dataset lives in
 * ./data/registry.data.ts and is the only file touched to add a country,
 * subdivision or alias; `version` is bumped in the same commit as any data
 * change (MAJOR = code removed/renamed, MINOR = additions, PATCH = label fix).
 */
import { LOCATION_REGISTRY } from "./data/registry.data";

/** Provenance of one source behind the registry dataset. */
export interface LocationProvenance {
  /** Human-readable description of the source and the exact artifact used. */
  source: string;
  /** URL of the exact artifact (pinned commit/tag where the source is versioned). */
  sourceUrl: string;
  /** License identifier, e.g. "AGPL-3.0", "CC0-1.0" or "Public domain". */
  license: string;
  /** URL of the license text or terms of use. */
  licenseUrl: string;
  /** ISO 8601 UTC timestamp of when the source was retrieved. */
  retrievedAt: string;
  /** sha256 of the downloaded artifact; required for downloaded sources. */
  contentSha256?: string;
  /** Role of the source, e.g. "primary-vocabulary" or "alpha3-cross-reference". */
  role?: string;
}

export interface SubdivisionEntry {
  /** ISO 3166-2 prefix-stripped code, UPPER-CASE, e.g. "CA", "QC", "DC". */
  code: string;
  /** English display name. */
  name: string;
  /** "state" | "district" | "province" | "territory" | … */
  category: string;
  /** Extra accepted spellings, compared case-insensitive + accent-folded. */
  aliases: readonly string[];
}

export interface CountryEntry {
  /** ISO 3166-1 alpha-2, UPPER-CASE (canonical key). */
  code: string;
  /** English short name = display label. */
  name: string;
  /** ISO 3166-1 alpha-3 (provenance/cross-reference; accepted as input). */
  alpha3: string;
  /** Extra accepted spellings, compared case-insensitive + accent-folded. */
  aliases: readonly string[];
  /** Modelled subdivisions; only where legal applicability materially depends. */
  subdivisions: readonly SubdivisionEntry[];
  /** True only where a subdivision is required (US today; CA false). */
  subdivisionRequired: boolean;
}

export interface LocationRegistry {
  /** Semver of the dataset; bumped in the same commit as any data change. */
  version: string;
  /** Edition description of the underlying source data. */
  sourceEdition: string;
  /** Primary source of the vocabulary. */
  provenance: LocationProvenance;
  /**
   * Additional sources (cross-references, supplements). Downloaded artifacts
   * must carry contentSha256; every source must carry complete provenance.
   */
  additionalSources?: readonly LocationProvenance[];
  countries: readonly CountryEntry[];
}

export interface LocationValue {
  countryCode: string;
  region: string | null;
}

export type NormalizeIssueCode =
  "unknown-country" | "region-required" | "unknown-region" | "empty-country";

export interface NormalizeIssue {
  code: NormalizeIssueCode;
  field: "countryCode" | "region";
}

export interface NormalizedLocation extends LocationValue {
  /** Derived display label, never stored: "Region, Country" or "Country". */
  displayLabel: string;
  /** Copied from the country entry so callers can render requirement hints. */
  subdivisionRequired: boolean;
  /**
   * True when region is a canonical subdivision code; false only for preserved
   * non-canonical free text; omitted when region is null.
   */
  regionCanonical?: boolean;
}

export type NormalizeResult =
  { ok: true; value: NormalizedLocation } | { ok: false; issues: NormalizeIssue[] };

/** The frozen registry singleton. Same reference on every call. */
export function getRegistry(): LocationRegistry {
  return LOCATION_REGISTRY;
}

export function listCountries(): readonly CountryEntry[] {
  return LOCATION_REGISTRY.countries;
}

/**
 * Finds a country by ISO alpha-2 or alpha-3 code, case-insensitive.
 * Name/alias matching lives in normalizeLocation (lib/locations/normalize.ts).
 */
export function findCountry(code: string): CountryEntry | null {
  const upper = code.trim().toUpperCase();
  return (
    LOCATION_REGISTRY.countries.find(
      (country) => country.code === upper || country.alpha3 === upper
    ) ?? null
  );
}

export function listSubdivisions(countryCode: string): readonly SubdivisionEntry[] {
  return findCountry(countryCode)?.subdivisions ?? [];
}

/** Display name for a country code; falls back to the raw code when unknown. */
export function countryLabel(code: string): string {
  return findCountry(code)?.name ?? code;
}

/**
 * Display name for a subdivision code within a country, or null when the
 * country or subdivision is unknown. Free-text regions are not matched here;
 * use normalizeLocation for input matching.
 */
export function subdivisionLabel(countryCode: string, region: string): string | null {
  const country = findCountry(countryCode);
  if (country === null) return null;
  const upper = region.trim().toUpperCase();
  return (
    country.subdivisions.find((subdivision) => subdivision.code === upper)?.name ?? null
  );
}
