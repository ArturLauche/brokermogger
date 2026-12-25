import { describe, expect, it } from "vitest";

import { COUNTRY_NAMES, countryDisplayName } from "@/lib/jurisdiction/types";
import {
  countryLabel,
  findCountry,
  getRegistry,
  listCountries,
  listSubdivisions,
  subdivisionLabel,
  type LocationProvenance,
} from "@/lib/locations/registry";

/**
 * Legacy vocabulary at b59c2eed1ecdc760bad570c136072e59a077f6ae
 * (lib/jurisdiction/types.ts COUNTRY_NAMES). The registry must reproduce it
 * exactly; these literals keep the assertion valid after the legacy constants
 * are rewired to derive from the registry.
 */
const LEGACY_COUNTRY_NAMES: Record<string, string> = {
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

/** Legacy lib/jurisdiction/locations.ts US_STATES (51 entries incl. DC). */
const LEGACY_US_STATES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  DC: "District of Columbia",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

/** Legacy lib/jurisdiction/locations.ts CA_PROVINCES (13 entries). */
const LEGACY_CA_PROVINCES: Record<string, string> = {
  AB: "Alberta",
  BC: "British Columbia",
  MB: "Manitoba",
  NB: "New Brunswick",
  NL: "Newfoundland and Labrador",
  NS: "Nova Scotia",
  NT: "Northwest Territories",
  NU: "Nunavut",
  ON: "Ontario",
  PE: "Prince Edward Island",
  QC: "Quebec",
  SK: "Saskatchewan",
  YT: "Yukon",
};

/** Same folding as lib/locations/normalize.ts (NFD + combining-mark strip). */
function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function expectCompleteProvenance(source: LocationProvenance): void {
  expect(source.source).not.toBe("");
  expect(source.sourceUrl).toMatch(/^https:\/\//);
  expect(source.license).not.toBe("");
  expect(source.licenseUrl).toMatch(/^https:\/\//);
  expect(Number.isNaN(Date.parse(source.retrievedAt))).toBe(false);
}

describe("location registry dataset", () => {
  it("carries a semver version", () => {
    expect(getRegistry().version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("carries complete provenance for every source", () => {
    const registry = getRegistry();
    expectCompleteProvenance(registry.provenance);
    for (const source of registry.additionalSources ?? []) {
      expectCompleteProvenance(source);
      // downloaded artifacts must carry their content hash
      expect(source.contentSha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("reproduces the 44 legacy countries with unchanged codes and names", () => {
    const countries = listCountries();
    expect(countries).toHaveLength(44);
    expect(Object.fromEntries(countries.map((c) => [c.code, c.name]))).toEqual(
      LEGACY_COUNTRY_NAMES
    );
    expect(countries.map((c) => c.code)).toEqual(Object.keys(LEGACY_COUNTRY_NAMES));
  });

  it("derives COUNTRY_NAMES with unchanged order and display fallback", () => {
    expect(COUNTRY_NAMES).toEqual(LEGACY_COUNTRY_NAMES);
    expect(Object.keys(COUNTRY_NAMES)).toEqual(Object.keys(LEGACY_COUNTRY_NAMES));
    expect(countryDisplayName("DE")).toBe("Germany");
    expect(countryDisplayName("XX")).toBe("XX");
  });

  it("reproduces the 51 US and 13 CA legacy subdivisions unchanged", () => {
    const us = findCountry("US");
    expect(us).not.toBeNull();
    expect(us?.subdivisions).toHaveLength(51);
    expect(
      Object.fromEntries((us?.subdivisions ?? []).map((s) => [s.code, s.name]))
    ).toEqual(LEGACY_US_STATES);
    expect(us?.subdivisionRequired).toBe(true);

    const ca = findCountry("CA");
    expect(ca).not.toBeNull();
    expect(ca?.subdivisions).toHaveLength(13);
    expect(
      Object.fromEntries((ca?.subdivisions ?? []).map((s) => [s.code, s.name]))
    ).toEqual(LEGACY_CA_PROVINCES);
    expect(ca?.subdivisionRequired).toBe(false);
  });

  it("enforces code, name and alias integrity invariants", () => {
    const countryKeys = new Map<string, string>();
    const claimCountryKey = (key: string, owner: string): void => {
      const folded = fold(key);
      const existing = countryKeys.get(folded);
      expect(existing === undefined || existing === owner).toBe(true);
      countryKeys.set(folded, owner);
    };

    for (const country of listCountries()) {
      expect(country.code).toMatch(/^[A-Z]{2}$/);
      expect(country.alpha3).toMatch(/^[A-Z]{3}$/);
      expect(country.name).not.toBe("");
      claimCountryKey(country.code, country.code);
      claimCountryKey(country.alpha3, country.code);
      claimCountryKey(country.name, country.code);
      for (const alias of country.aliases) claimCountryKey(alias, country.code);

      // subdivision codes/names/aliases are unique within their country
      const subdivisionKeys = new Map<string, string>();
      const claimSubdivisionKey = (key: string, owner: string): void => {
        const folded = fold(key);
        const existing = subdivisionKeys.get(folded);
        expect(existing === undefined || existing === owner).toBe(true);
        subdivisionKeys.set(folded, owner);
      };
      const codes = new Set<string>();
      for (const subdivision of country.subdivisions) {
        expect(subdivision.code).toMatch(/^[A-Z]{2}$/);
        expect(subdivision.name).not.toBe("");
        expect(codes.has(subdivision.code)).toBe(false);
        codes.add(subdivision.code);
        const owner = `${country.code}/${subdivision.code}`;
        claimSubdivisionKey(subdivision.code, owner);
        claimSubdivisionKey(subdivision.name, owner);
        for (const alias of subdivision.aliases) claimSubdivisionKey(alias, owner);
      }
    }

    const codes = listCountries().map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    const alpha3s = listCountries().map((c) => c.alpha3);
    expect(new Set(alpha3s).size).toBe(alpha3s.length);
  });

  it("keeps additional alias vocabulary empty pending source evidence", () => {
    for (const country of listCountries()) {
      expect(country.aliases).toHaveLength(0);
      for (const subdivision of country.subdivisions) {
        expect(subdivision.aliases).toHaveLength(0);
      }
    }
  });

  it("models subdivisions only for US and CA", () => {
    for (const country of listCountries()) {
      if (country.code === "US" || country.code === "CA") continue;
      expect(country.subdivisions).toHaveLength(0);
      expect(country.subdivisionRequired).toBe(false);
    }
  });

  it("is frozen and deterministic across calls", () => {
    const registry = getRegistry();
    expect(Object.isFrozen(registry)).toBe(true);
    expect(Object.isFrozen(registry.countries)).toBe(true);
    const country = registry.countries[0]!;
    const subdivision = country.subdivisions[0]!;
    expect(Object.isFrozen(country)).toBe(true);
    expect(Object.isFrozen(country.aliases)).toBe(true);
    expect(Object.isFrozen(country.subdivisions)).toBe(true);
    expect(Object.isFrozen(subdivision)).toBe(true);
    expect(Object.isFrozen(subdivision.aliases)).toBe(true);
    expect(Reflect.set(country, "name", "Changed")).toBe(false);
    expect(Reflect.set(country.subdivisions, 0, null)).toBe(false);
    expect(Reflect.set(subdivision.aliases, 0, "Changed")).toBe(false);
    expect(country.name).toBe("United States");
    expect(country.subdivisions[0]?.code).toBe("AL");
    expect(getRegistry()).toBe(registry);
    expect(listCountries()).toBe(registry.countries);
    expect(listCountries()).toEqual(listCountries());
  });
});

describe("registry API", () => {
  it("finds countries by alpha-2 and alpha-3, case-insensitive", () => {
    expect(findCountry("US")?.name).toBe("United States");
    expect(findCountry("us")?.code).toBe("US");
    expect(findCountry("USA")?.code).toBe("US");
    expect(findCountry("deu")?.code).toBe("DE");
    expect(findCountry("XX")).toBeNull();
    // name/alias matching is normalizeLocation's job, not findCountry's
    expect(findCountry("United States")).toBeNull();
  });

  it("lists subdivisions per country", () => {
    expect(listSubdivisions("US")).toHaveLength(51);
    expect(listSubdivisions("CA")).toHaveLength(13);
    expect(listSubdivisions("DE")).toHaveLength(0);
    expect(listSubdivisions("XX")).toHaveLength(0);
  });

  it("labels countries with a raw-code fallback", () => {
    expect(countryLabel("US")).toBe("United States");
    expect(countryLabel("us")).toBe("United States");
    expect(countryLabel("XX")).toBe("XX");
  });

  it("labels subdivision codes within a country", () => {
    expect(subdivisionLabel("US", "CA")).toBe("California");
    expect(subdivisionLabel("US", "ca")).toBe("California");
    expect(subdivisionLabel("CA", "QC")).toBe("Quebec");
    expect(subdivisionLabel("US", "XX")).toBeNull();
    expect(subdivisionLabel("XX", "CA")).toBeNull();
    expect(subdivisionLabel("DE", "Bavaria")).toBeNull();
  });
});
