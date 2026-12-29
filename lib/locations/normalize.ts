/**
 * Unified location normalization — the single entry point for profile
 * validation, public availability, onboarding, vault editing and resolve-time
 * canonicalization.
 *
 * Rules:
 * 1. Inputs are trimmed, whitespace-collapsed, NFC-normalized and stripped of
 *    invisible/control unicode (the cleaning semantics of sanitiseText in
 *    lib/security/sanitize.ts, without its throw-on-empty behavior).
 * 2. Country matches alpha-2, alpha-3, name or aliases — case-insensitive and
 *    accent-folded (NFD + combining-mark strip), so "québec", "Quebec", "QC"
 *    and "CA-QC" all resolve. Numeric codes are rejected. Unknown →
 *    "unknown-country", empty → "empty-country"; never a silent null.
 * 3. Qualified codes CC-SUB / CC SUB / CC.SUB parse when CC resolves to a
 *    registry country ("US-CA" → US/CA); a subdivision that does not belong to
 *    the resolved country → "unknown-region" ("US-QC").
 * 4. Region: countries with modelled subdivisions match code/name/aliases.
 *    subdivisionRequired countries (US) report "region-required" when the
 *    region is missing or empty and "unknown-region" when it is invalid. CA is
 *    optional: missing/empty → null. Countries without modelled subdivisions
 *    preserve free text (sanitised, max 80 characters) flagged
 *    regionCanonical: false; longer input returns "unknown-region" rather
 *    than being truncated.
 * 5. Output is always explicit ok/issues with stable codes; no silent null.
 *
 * Interpretation notes (flagged for orchestrator review — spec §3.4 vs §7):
 * - A subdivisionRequired country with an absent/null region returns
 *   "region-required" (spec §3.4 "missing → region-required"; current
 *   validation.ts behavior preserved). Spec §7 lists 'bare "US" → ok/null-region'
 *   for the availability flow; that mapping belongs to the availability action
 *   at integration time (US-OTHER voluntary fallback), not to this normalizer.
 * - CA with a non-empty unrecognized region returns "unknown-region": the
 *   free-text fallback is retained only for countries WITHOUT modelled
 *   subdivisions (spec §4, validation.ts bullet).
 * - An explicit region field wins over a region embedded in a qualified
 *   country code; an explicitly empty region field does not fall back to the
 *   embedded one.
 */
import {
  normaliseWhitespace,
  stripControlCharacters,
  stripInvisible,
} from "@/lib/security/sanitize";
import {
  findCountry,
  getRegistry,
  type CountryEntry,
  type NormalizeIssue,
  type NormalizeResult,
  type NormalizedLocation,
  type SubdivisionEntry,
} from "./registry";

/** Free-text regions are preserved up to this many sanitised characters. */
const MAX_FREE_TEXT_REGION_LENGTH = 80;

/** Qualified code: CC-SUB, CC SUB or CC.SUB (CC is an alpha-2 or alpha-3 country alias). */
const QUALIFIED_CODE_PATTERN = /^([A-Za-z]{2,3})[-.\s](.+)$/;

/** ISO 3166-1 numeric codes are not accepted input. */
const NUMERIC_CODE_PATTERN = /^[0-9]+$/;

/** Leading separators left over after splitting a qualified code. */
const LEADING_SEPARATORS_PATTERN = /^[-.\s]+/;

export interface NormalizeLocationInput {
  countryCode?: string;
  region?: string | null;
}

/** sanitiseText cleaning semantics without throwing on an empty result. */
function cleanInput(value: string): string {
  const withoutInvisible = stripInvisible(stripControlCharacters(value));
  const singleLine = withoutInvisible.replace(/[\r\n\u2028\u2029]/g, " ");
  return normaliseWhitespace(singleLine).normalize("NFC");
}

/** Case-insensitive, accent-folded comparison key (NFD + combining-mark strip). */
export function foldLocationText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function matchCountry(cleaned: string): CountryEntry | null {
  const byCode = findCountry(cleaned);
  if (byCode) return byCode;
  const folded = foldLocationText(cleaned);
  for (const country of getRegistry().countries) {
    if (foldLocationText(country.name) === folded) return country;
    if (country.aliases.some((alias) => foldLocationText(alias) === folded))
      return country;
  }
  return null;
}

function matchSubdivision(
  country: CountryEntry,
  cleaned: string
): SubdivisionEntry | null {
  const upper = cleaned.toUpperCase();
  const folded = foldLocationText(cleaned);
  for (const subdivision of country.subdivisions) {
    if (subdivision.code === upper) return subdivision;
    if (foldLocationText(subdivision.name) === folded) return subdivision;
    if (subdivision.aliases.some((alias) => foldLocationText(alias) === folded))
      return subdivision;
  }
  return null;
}

/**
 * Strips a matching country prefix ("US-", "us ", "USA.") from a region value,
 * preserving the legacy normalizeUsState/normalizeCanadaProvince behavior.
 */
function stripCountryPrefix(country: CountryEntry, value: string): string {
  for (const prefix of [country.code, country.alpha3]) {
    const pattern = new RegExp(`^${prefix}[-.\\s]+`, "i");
    if (pattern.test(value)) return value.replace(pattern, "");
  }
  return value;
}

function failure(
  code: NormalizeIssue["code"],
  field: NormalizeIssue["field"]
): NormalizeResult {
  return { ok: false, issues: [{ code, field }] };
}

function success(
  country: CountryEntry,
  region: string | null,
  regionLabel: string | null,
  regionCanonical: boolean | undefined
): NormalizeResult {
  const value: NormalizedLocation = {
    countryCode: country.code,
    region,
    displayLabel: regionLabel === null ? country.name : `${regionLabel}, ${country.name}`,
    subdivisionRequired: country.subdivisionRequired,
  };
  if (regionCanonical !== undefined) value.regionCanonical = regionCanonical;
  return { ok: true, value };
}

export function normalizeLocation(input: NormalizeLocationInput): NormalizeResult {
  const cleanedCountry =
    input.countryCode === undefined ? "" : cleanInput(input.countryCode);

  if (cleanedCountry.length === 0) return failure("empty-country", "countryCode");
  if (NUMERIC_CODE_PATTERN.test(cleanedCountry)) {
    return failure("unknown-country", "countryCode");
  }

  let country = matchCountry(cleanedCountry);
  let embeddedRegion: string | null = null;
  if (country === null) {
    const qualified = QUALIFIED_CODE_PATTERN.exec(cleanedCountry);
    const cc = qualified?.[1];
    const rest = qualified?.[2];
    if (cc === undefined || rest === undefined) {
      return failure("unknown-country", "countryCode");
    }
    country = matchCountry(cc);
    if (country === null) return failure("unknown-country", "countryCode");
    embeddedRegion = cleanInput(rest).replace(LEADING_SEPARATORS_PATTERN, "");
  }

  // An explicit region field wins over a region embedded in a qualified code.
  const cleanedRegion =
    input.region === null || input.region === undefined ? null : cleanInput(input.region);
  const regionCandidate = cleanedRegion !== null ? cleanedRegion : embeddedRegion;

  if (country.subdivisions.length === 0) {
    // No modelled subdivisions: free text preserved, flagged non-canonical.
    if (regionCandidate === null || regionCandidate.length === 0) {
      return success(country, null, null, undefined);
    }
    if (regionCandidate.length > MAX_FREE_TEXT_REGION_LENGTH) {
      return failure("unknown-region", "region");
    }
    return success(country, regionCandidate, regionCandidate, false);
  }

  if (regionCandidate === null || regionCandidate.length === 0) {
    if (country.subdivisionRequired) return failure("region-required", "region");
    return success(country, null, null, undefined);
  }

  const subdivision = matchSubdivision(
    country,
    stripCountryPrefix(country, regionCandidate)
  );
  if (subdivision === null) return failure("unknown-region", "region");
  return success(country, subdivision.code, subdivision.name, true);
}
