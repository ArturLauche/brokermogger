import { describe, expect, it } from "vitest";

import { ConfigurationError } from "@/lib/core/errors";
import {
  CATALOGUE_PACKS,
  UPGRADE_CATALOGUE_PACK_IDS,
  cataloguePackIdSchema,
  getCataloguePack,
  loadCataloguePackUpgrade,
  upgradeCataloguePackIdSchema,
} from "@/lib/catalogue/packs/registry";
import { CATALOGUE_PACK_IDS } from "@/lib/catalogue/packs/types";

describe("catalogue pack upgrade registry", () => {
  it("keeps core install-only and exposes exactly the three existing upgrade IDs", () => {
    expect(UPGRADE_CATALOGUE_PACK_IDS).toEqual([
      "liveramp",
      "germany",
      "germany-postal-rights",
    ]);
    expect(Object.keys(CATALOGUE_PACKS)).toEqual(UPGRADE_CATALOGUE_PACK_IDS);
    expect(CATALOGUE_PACK_IDS).toContain("core");
    expect(UPGRADE_CATALOGUE_PACK_IDS).not.toContain("core");
    expect(new Set(UPGRADE_CATALOGUE_PACK_IDS).size).toBe(3);
    for (const id of UPGRADE_CATALOGUE_PACK_IDS) {
      expect(CATALOGUE_PACK_IDS).toContain(id);
      expect(CATALOGUE_PACKS[id].installKind).toBe("transition-upgrade");
      expect(CATALOGUE_PACKS[id].load).toBeTypeOf("function");
    }
  });

  it("validates approved pack IDs separately from upgrade-command IDs", () => {
    expect(cataloguePackIdSchema.safeParse("core").success).toBe(true);
    for (const id of UPGRADE_CATALOGUE_PACK_IDS) {
      expect(upgradeCataloguePackIdSchema.safeParse(id).success).toBe(true);
    }
    for (const id of ["core", "unknown", ""]) {
      expect(upgradeCataloguePackIdSchema.safeParse(id).success).toBe(false);
    }
  });

  it("fails closed with CONFIGURATION_INVALID for missing upgrade handlers", () => {
    for (const id of ["core", "unknown", ""]) {
      const read = () => getCataloguePack(id);
      expect(read).toThrow(ConfigurationError);
      try {
        read();
      } catch (error) {
        expect(error).toMatchObject({ code: "CONFIGURATION_INVALID" });
      }
    }
  });

  it("loads the existing handler for each pack without connecting to a database", async () => {
    const expected = {
      liveramp: "upgradeLiveRampCatalogue",
      germany: "importGermanyCatalogue",
      "germany-postal-rights": "importGermanyPostalRightsCatalogue",
    } as const;
    for (const [id, name] of Object.entries(expected)) {
      const loaded = await loadCataloguePackUpgrade(id);
      expect(loaded.id).toBe(id);
      expect(loaded.upgrade.name).toBe(name);
    }
  });
});
