/**
 * Unit tests for the pure derivation helpers of the production catalogue
 * install engine (lib/catalogue/install.ts). The database-backed behaviour is
 * covered by tests/integration/setup/firstRunBootstrap.test.ts.
 */
import { describe, expect, it } from "vitest";

import {
  deriveCatalogueInstallState,
  deriveInstallConflicts,
  deriveStepStatus,
  fingerprintCatalogueRows,
  summariseApplyStatus,
  type CatalogueInstallStepStatus,
} from "@/lib/catalogue/install";

function step(
  overrides: Partial<CatalogueInstallStepStatus> = {}
): CatalogueInstallStepStatus {
  return {
    key: "jurisdictions",
    label: "Jurisdictions",
    expected: 2,
    present: 2,
    missing: [],
    ...overrides,
  };
}

describe("deriveStepStatus", () => {
  it("lists the shipped keys that have no row yet", () => {
    expect(
      deriveStepStatus("jurisdictions", "Jurisdictions", ["US-CA", "DE"], ["US-CA"])
    ).toEqual({
      key: "jurisdictions",
      label: "Jurisdictions",
      expected: 2,
      present: 1,
      missing: ["DE"],
    });
  });
});

describe("deriveCatalogueInstallState", () => {
  it("distinguishes empty, partial and installed", () => {
    expect(
      deriveCatalogueInstallState([
        step({ present: 0, missing: ["US-CA", "DE"] }),
        step({ key: "templates", present: 0, missing: ["generic.opt-out"] }),
      ])
    ).toBe("empty");
    expect(
      deriveCatalogueInstallState([
        step(),
        step({ key: "templates", present: 0, missing: ["generic.opt-out"] }),
      ])
    ).toBe("partial");
    expect(deriveCatalogueInstallState([step(), step({ key: "templates" })])).toBe(
      "installed"
    );
  });
});

describe("summariseApplyStatus", () => {
  it("prefers conflict over changed, and changed over already-current", () => {
    expect(summariseApplyStatus(true, ["conflict"])).toBe("conflict");
    expect(summariseApplyStatus(true, [])).toBe("applied");
    expect(summariseApplyStatus(false, [])).toBe("already-current");
  });
});

describe("deriveInstallConflicts", () => {
  const steps = [
    step({ key: "real-brokers", label: "Reviewed broker routes", missing: ["liveramp"] }),
    step({ key: "templates", label: "Request templates", missing: ["generic.opt-out"] }),
  ];

  it("reports a shipped broker slug occupied by demo data", () => {
    const conflicts = deriveInstallConflicts(steps, [
      { slug: "liveramp", isDemoData: true, deletedAt: null },
    ]);
    expect(conflicts.join(" ")).toMatch(/occupied by demo data/);
    // The still-missing template key is reported as well.
    expect(conflicts.join(" ")).toMatch(/generic\.opt-out/);
  });

  it("reports an operator-archived shipped broker without overwriting it", () => {
    const conflicts = deriveInstallConflicts(steps, [
      { slug: "liveramp", isDemoData: false, deletedAt: new Date("2026-12-01") },
    ]);
    expect(conflicts.join(" ")).toMatch(/archived by an operator/);
  });

  it("reports nothing when every shipped key is present", () => {
    expect(
      deriveInstallConflicts(
        [step(), step({ key: "real-brokers", label: "Reviewed broker routes" })],
        []
      )
    ).toEqual([]);
  });
});

describe("fingerprintCatalogueRows", () => {
  it("is stable across array order and object key order, but sensitive to content", () => {
    const a = fingerprintCatalogueRows([
      { code: "US-CA", name: "California" },
      { code: "DE", name: "Germany" },
    ]);
    const reordered = fingerprintCatalogueRows([
      { name: "Germany", code: "DE" },
      { name: "California", code: "US-CA" },
    ]);
    expect(reordered).toBe(a);
    const changed = fingerprintCatalogueRows([
      { code: "US-CA", name: "California" },
      { code: "DE", name: "Deutschland" },
    ]);
    expect(changed).not.toBe(a);
  });
});
