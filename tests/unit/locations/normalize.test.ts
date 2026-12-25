import { describe, expect, it } from "vitest";

import { normalizeLocation } from "@/lib/locations/normalize";
import type { NormalizeResult, NormalizedLocation } from "@/lib/locations/registry";

function expectOk(result: NormalizeResult): NormalizedLocation {
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`expected ok, got issues ${JSON.stringify(result.issues)}`);
  }
  return result.value;
}

function expectIssue(
  result: NormalizeResult,
  code: string,
  field: "countryCode" | "region"
): void {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected a failure result");
  expect(result.issues).toHaveLength(1);
  expect(result.issues[0]?.code).toBe(code);
  expect(result.issues[0]?.field).toBe(field);
}

describe("normalizeLocation country matching", () => {
  it("trims, collapses whitespace and strips invisible characters", () => {
    const value = expectOk(
      normalizeLocation({ countryCode: "  U\u200BS ", region: "CA" })
    );
    expect(value.countryCode).toBe("US");
    expect(value.region).toBe("CA");
  });

  it("matches alpha-2 codes case-insensitively", () => {
    for (const input of ["de", "De", "DE"]) {
      const value = expectOk(normalizeLocation({ countryCode: input }));
      expect(value.countryCode).toBe("DE");
      expect(value.region).toBeNull();
      expect(value.displayLabel).toBe("Germany");
    }
  });

  it("matches alpha-3 codes case-insensitively", () => {
    const upper = expectOk(normalizeLocation({ countryCode: "DEU" }));
    expect(upper.countryCode).toBe("DE");
    const lower = expectOk(normalizeLocation({ countryCode: "deu" }));
    expect(lower.countryCode).toBe("DE");
    const usa = expectOk(normalizeLocation({ countryCode: "USA", region: "CA" }));
    expect(usa.countryCode).toBe("US");
  });

  it("matches repository country names case-insensitively", () => {
    const us = expectOk(
      normalizeLocation({ countryCode: "united states", region: "CA" })
    );
    expect(us.countryCode).toBe("US");
    const uk = expectOk(normalizeLocation({ countryCode: "united kingdom" }));
    expect(uk.countryCode).toBe("GB");
    const czechia = expectOk(normalizeLocation({ countryCode: "czechia" }));
    expect(czechia.countryCode).toBe("CZ");
    const southKorea = expectOk(normalizeLocation({ countryCode: "south korea" }));
    expect(southKorea.countryCode).toBe("KR");
  });

  it("does not invent uncited country aliases", () => {
    for (const input of ["United States of America", "UK", "Czech Republic", "Korea"]) {
      expectIssue(
        normalizeLocation({ countryCode: input }),
        "unknown-country",
        "countryCode"
      );
    }
  });

  it("rejects numeric codes and unknown countries explicitly", () => {
    const numeric = normalizeLocation({ countryCode: "840" });
    expectIssue(numeric, "unknown-country", "countryCode");
    const unknown = normalizeLocation({ countryCode: "XX" });
    expectIssue(unknown, "unknown-country", "countryCode");
    const empty = normalizeLocation({ countryCode: "" });
    expectIssue(empty, "empty-country", "countryCode");
    const missing = normalizeLocation({});
    expectIssue(missing, "empty-country", "countryCode");
    const blank = normalizeLocation({ countryCode: "   " });
    expectIssue(blank, "empty-country", "countryCode");
  });
});

describe("normalizeLocation qualified codes", () => {
  it("parses CC-SUB, CC SUB and CC.SUB", () => {
    for (const input of ["US-CA", "US CA", "US.CA", "us-ca"]) {
      const value = expectOk(normalizeLocation({ countryCode: input }));
      expect(value.countryCode).toBe("US");
      expect(value.region).toBe("CA");
      expect(value.regionCanonical).toBe(true);
      expect(value.displayLabel).toBe("California, United States");
    }
  });

  it("parses alpha-3 qualified country aliases", () => {
    for (const input of ["USA-CA", "USA CA", "USA.CA", "usa-ca"]) {
      const value = expectOk(normalizeLocation({ countryCode: input }));
      expect(value.countryCode).toBe("US");
      expect(value.region).toBe("CA");
      expect(value.regionCanonical).toBe(true);
    }
  });

  it("resolves a non-US alpha-3 qualified code with preserved free-text region", () => {
    // L2 regression: DEU-BE pins the shared general path — an alpha-3
    // qualified code for a country WITHOUT modelled subdivisions keeps the
    // region as sanitised free text (regionCanonical: false), unlike the
    // US/CA canonical-subdivision path.
    const value = expectOk(normalizeLocation({ countryCode: "DEU-BE" }));
    expect(value.countryCode).toBe("DE");
    expect(value.region).toBe("BE");
    expect(value.regionCanonical).toBe(false);
    expect(value.displayLabel).toBe("BE, Germany");
    expect(value.subdivisionRequired).toBe(false);
  });

  it("rejects unknown alpha-3 qualified countries", () => {
    expectIssue(
      normalizeLocation({ countryCode: "XXX-CA" }),
      "unknown-country",
      "countryCode"
    );
  });

  it("parses legacy composite availability values", () => {
    const value = expectOk(normalizeLocation({ countryCode: "CA-QC" }));
    expect(value.countryCode).toBe("CA");
    expect(value.region).toBe("QC");
    expect(value.displayLabel).toBe("Quebec, Canada");
  });

  it("reports wrong-country subdivisions as unknown-region", () => {
    const result = normalizeLocation({ countryCode: "US-QC" });
    expectIssue(result, "unknown-region", "region");
  });

  it("reports unknown qualified countries as unknown-country", () => {
    const result = normalizeLocation({ countryCode: "XX-CA" });
    expectIssue(result, "unknown-country", "countryCode");
  });

  it("prefers an explicit region field over an embedded one", () => {
    const explicit = expectOk(normalizeLocation({ countryCode: "US-CA", region: "TX" }));
    expect(explicit.region).toBe("TX");
    const embedded = expectOk(normalizeLocation({ countryCode: "US-CA", region: null }));
    expect(embedded.region).toBe("CA");
  });

  it("does not use an embedded region when the explicit region is empty", () => {
    expectIssue(
      normalizeLocation({ countryCode: "US-CA", region: "" }),
      "region-required",
      "region"
    );
    const ca = expectOk(normalizeLocation({ countryCode: "CA-QC", region: "" }));
    expect(ca.countryCode).toBe("CA");
    expect(ca.region).toBeNull();
  });
});

describe("normalizeLocation region matching", () => {
  it("matches subdivision codes and repository names accent-folded", () => {
    const code = expectOk(normalizeLocation({ countryCode: "US", region: "ca" }));
    expect(code.region).toBe("CA");
    const name = expectOk(normalizeLocation({ countryCode: "US", region: "California" }));
    expect(name.region).toBe("CA");
    const district = expectOk(
      normalizeLocation({ countryCode: "US", region: "District of Columbia" })
    );
    expect(district.region).toBe("DC");
    const accented = expectOk(normalizeLocation({ countryCode: "CA", region: "Québec" }));
    expect(accented.region).toBe("QC");
    const plain = expectOk(normalizeLocation({ countryCode: "CA", region: "Quebec" }));
    expect(plain.region).toBe("QC");
  });

  it("does not invent uncited subdivision aliases", () => {
    for (const region of ["Washington DC", "Colombie-Britannique", "Newfoundland"]) {
      const countryCode = region === "Washington DC" ? "US" : "CA";
      expectIssue(normalizeLocation({ countryCode, region }), "unknown-region", "region");
    }
  });

  it("normalizes NFD input to NFC before matching", () => {
    const value = expectOk(
      normalizeLocation({ countryCode: "CA", region: "Que\u0301bec" })
    );
    expect(value.region).toBe("QC");
  });

  it("strips a matching country prefix from the region (legacy behavior)", () => {
    const us = expectOk(normalizeLocation({ countryCode: "US", region: "US-CA" }));
    expect(us.region).toBe("CA");
    const ca = expectOk(normalizeLocation({ countryCode: "CA", region: "ca-qc" }));
    expect(ca.region).toBe("QC");
  });

  it("collapses newlines before matching", () => {
    const value = expectOk(normalizeLocation({ countryCode: "US", region: "New\nYork" }));
    expect(value.region).toBe("NY");
  });

  it("requires a region for subdivisionRequired countries", () => {
    // Spec §3.4: missing/invalid → region-required (current validation.ts
    // behavior preserved). Spec §7 lists bare "US" → ok/null-region for the
    // availability flow; that mapping belongs to the availability action at
    // integration time (US-OTHER voluntary fallback), not to this normalizer.
    const absent = normalizeLocation({ countryCode: "US" });
    expectIssue(absent, "region-required", "region");
    const nullRegion = normalizeLocation({ countryCode: "US", region: null });
    expectIssue(nullRegion, "region-required", "region");
    const empty = normalizeLocation({ countryCode: "US", region: "" });
    expectIssue(empty, "region-required", "region");
    const blank = normalizeLocation({ countryCode: "US", region: "   " });
    expectIssue(blank, "region-required", "region");
  });

  it("reports invalid regions for modelled countries as unknown-region", () => {
    const us = normalizeLocation({ countryCode: "US", region: "XX" });
    expectIssue(us, "unknown-region", "region");
    const ca = normalizeLocation({ countryCode: "CA", region: "XX" });
    expectIssue(ca, "unknown-region", "region");
  });

  it("treats CA regions as optional with empty → null", () => {
    const inputs = [
      { countryCode: "CA" },
      { countryCode: "CA", region: null },
      { countryCode: "CA", region: "" },
    ];
    for (const input of inputs) {
      const value = expectOk(normalizeLocation(input));
      expect(value.countryCode).toBe("CA");
      expect(value.region).toBeNull();
      expect(value.subdivisionRequired).toBe(false);
      expect(value.displayLabel).toBe("Canada");
      expect("regionCanonical" in value).toBe(false);
    }
  });
});

describe("normalizeLocation free-text regions", () => {
  it("preserves sanitised free text for countries without modelled subdivisions", () => {
    const value = expectOk(normalizeLocation({ countryCode: "DE", region: "Bavaria" }));
    expect(value.region).toBe("Bavaria");
    expect(value.regionCanonical).toBe(false);
    expect(value.displayLabel).toBe("Bavaria, Germany");
    expect(value.subdivisionRequired).toBe(false);
  });

  it("preserves non-ASCII free text", () => {
    const value = expectOk(normalizeLocation({ countryCode: "MX", region: "México" }));
    expect(value.region).toBe("México");
    expect(value.regionCanonical).toBe(false);
  });

  it("strips invisible characters and collapses whitespace in free text", () => {
    const value = expectOk(
      normalizeLocation({ countryCode: "DE", region: "  Bavaria\u200B  " })
    );
    expect(value.region).toBe("Bavaria");
  });

  it("rejects free text over 80 characters without splitting surrogate pairs", () => {
    const exact = `${"x".repeat(78)}😀`;
    expect(exact).toHaveLength(80);
    const value = expectOk(normalizeLocation({ countryCode: "DE", region: exact }));
    expect(value.region).toBe(exact);
    expect(value.regionCanonical).toBe(false);

    const over = `${"x".repeat(79)}😀`;
    expect(over).toHaveLength(81);
    expectIssue(
      normalizeLocation({ countryCode: "DE", region: over }),
      "unknown-region",
      "region"
    );
    expectIssue(
      normalizeLocation({ countryCode: "DE", region: "x".repeat(81) }),
      "unknown-region",
      "region"
    );
  });

  it("returns a null region when no region is provided", () => {
    const value = expectOk(normalizeLocation({ countryCode: "DE" }));
    expect(value.region).toBeNull();
    expect("regionCanonical" in value).toBe(false);
    expect(value.displayLabel).toBe("Germany");
  });
});

describe("normalizeLocation result contract", () => {
  it("is deterministic", () => {
    const input = { countryCode: "us-ca" };
    expect(normalizeLocation(input)).toEqual(normalizeLocation(input));
  });

  it("never returns silent nulls: failures carry explicit stable issues", () => {
    const failures = [
      normalizeLocation({}),
      normalizeLocation({ countryCode: "XX" }),
      normalizeLocation({ countryCode: "US" }),
      normalizeLocation({ countryCode: "US", region: "XX" }),
    ];
    for (const result of failures) {
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.issues.length).toBeGreaterThan(0);
      for (const issue of result.issues) {
        expect([
          "unknown-country",
          "region-required",
          "unknown-region",
          "empty-country",
        ]).toContain(issue.code);
        expect(["countryCode", "region"]).toContain(issue.field);
      }
    }
  });

  it("derives displayLabel, subdivisionRequired and regionCanonical on success", () => {
    const us = expectOk(normalizeLocation({ countryCode: "US", region: "CA" }));
    expect(us.displayLabel).toBe("California, United States");
    expect(us.subdivisionRequired).toBe(true);
    expect(us.regionCanonical).toBe(true);

    const ca = expectOk(normalizeLocation({ countryCode: "CA", region: "ON" }));
    expect(ca.displayLabel).toBe("Ontario, Canada");
    expect(ca.subdivisionRequired).toBe(false);
    expect(ca.regionCanonical).toBe(true);
  });
});
