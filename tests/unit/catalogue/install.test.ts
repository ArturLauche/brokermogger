/**
 * Unit tests for the pure derivation logic of the catalogue install engine.
 * The database-backed readers and writers are covered by the integration
 * tests; this file only exercises the pure functions with synthetic rows.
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
  it("reports shipped keys without a row as missing", () => {
    const status = deriveStepStatus(
      "jurisdictions",
      "Jurisdictions",
      ["DE", "US-CA"],
      ["DE"]
    );
    expect(status).toMatchObject({ expected: 2, present: 1, missing: ["US-CA"] });
  });

  it("ignores rows that are not part of the shipped data set", () => {
    const status = deriveStepStatus(
      "jurisdictions",
      "Jurisdictions",
      ["DE"],
      ["DE", "XX-CUSTOM"]
    );
    expect(status).toMatchObject({ expected: 1, present: 1, missing: [] });
  });
});

describe("deriveCatalogueInstallState", () => {
  it("distinguishes empty, partial and installed", () => {
    expect(
      deriveCatalogueInstallState([
        step({ present: 0, missing: ["DE", "US-CA"] }),
        step({ key: "templates", present: 0, missing: ["generic.deletion"] }),
      ])
    ).toBe("empty");
    expect(
      deriveCatalogueInstallState([
        step(),
        step({ key: "templates", present: 0, missing: ["generic.deletion"] }),
      ])
    ).toBe("partial");
    expect(deriveCatalogueInstallState([step(), step({ key: "templates" })])).toBe(
      "installed"
    );
  });
});

describe("summariseApplyStatus", () => {
  it("gives conflicts precedence over the changed flag", () => {
    expect(summariseApplyStatus(true, ["archived broker"])).toBe("conflict");
    expect(summariseApplyStatus(false, ["archived broker"])).toBe("conflict");
    expect(summariseApplyStatus(true, [])).toBe("applied");
    expect(summariseApplyStatus(false, [])).toBe("already-current");
  });
});

describe("deriveInstallConflicts", () => {
  const steps = [
    step({
      key: "real-brokers",
      label: "Reviewed broker routes",
      missing: ["liveramp", "epsilon"],
    }),
    step({ key: "templates", label: "Request templates", missing: ["generic.deletion"] }),
  ];

  it("reports demo data occupying a shipped broker slug", () => {
    const conflicts = deriveInstallConflicts(steps, [
      { slug: "liveramp", isDemoData: true, deletedAt: null },
    ]);
    expect(conflicts.some((conflict) => conflict.includes("demo data"))).toBe(true);
    expect(conflicts.some((conflict) => conflict.includes("liveramp"))).toBe(true);
  });

  it("reports operator-archived brokers as left untouched", () => {
    const conflicts = deriveInstallConflicts(steps, [
      { slug: "liveramp", isDemoData: false, deletedAt: new Date("2026-01-01") },
    ]);
    expect(conflicts.some((conflict) => conflict.includes("archived"))).toBe(true);
  });

  it("does not report an occupied slug twice and lists other missing keys", () => {
    const conflicts = deriveInstallConflicts(steps, [
      { slug: "liveramp", isDemoData: true, deletedAt: null },
    ]);
    expect(conflicts.filter((conflict) => conflict.includes("liveramp"))).toHaveLength(1);
    expect(conflicts.some((conflict) => conflict.includes("epsilon"))).toBe(true);
    expect(conflicts.some((conflict) => conflict.includes("generic.deletion"))).toBe(
      true
    );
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
  const rows = {
    jurisdictions: [
      { code: "DE", name: "Germany", isActive: true },
      { code: "US-CA", name: "California", isActive: true },
    ],
    settings: [{ key: "sending.enabled_by_admin", valueJson: false }],
  };

  it("is stable across array order and object key order", () => {
    const reordered = {
      settings: [{ valueJson: false, key: "sending.enabled_by_admin" }],
      jurisdictions: [
        { isActive: true, name: "California", code: "US-CA" },
        { isActive: true, name: "Germany", code: "DE" },
      ],
    };
    expect(fingerprintCatalogueRows(reordered)).toBe(fingerprintCatalogueRows(rows));
  });

  it("changes when any content changes", () => {
    const changed = {
      ...rows,
      jurisdictions: [
        { code: "DE", name: "Germany", isActive: false },
        { code: "US-CA", name: "California", isActive: true },
      ],
    };
    expect(fingerprintCatalogueRows(changed)).not.toBe(fingerprintCatalogueRows(rows));
  });

  it("serializes dates deterministically", () => {
    const withDate = { reviewedAt: new Date("2026-10-01T00:00:00.000Z") };
    expect(fingerprintCatalogueRows(withDate)).toBe(
      fingerprintCatalogueRows({ reviewedAt: new Date("2026-10-01T00:00:00.000Z") })
    );
    expect(fingerprintCatalogueRows(withDate)).not.toBe(
      fingerprintCatalogueRows({ reviewedAt: new Date("2026-10-02T00:00:00.000Z") })
    );
  });
});
