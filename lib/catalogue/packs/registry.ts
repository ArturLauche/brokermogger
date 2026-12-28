import { z } from "zod";

import { ConfigurationError } from "@/lib/core/errors";
import type { ActorContext } from "@/lib/permissions/actor";
import type { createPrismaClient } from "@/lib/db/createPrismaClient";

import {
  CATALOGUE_PACK_IDS,
  type CataloguePackId,
  type CataloguePackInstallKind,
} from "./types";

export type CataloguePackClient = ReturnType<typeof createPrismaClient>;
export type UpgradeCataloguePackId = Exclude<CataloguePackId, "core">;

/** The core pack converges through the installer and has no upgrade command. */
export const UPGRADE_CATALOGUE_PACK_IDS = CATALOGUE_PACK_IDS.filter(
  (id): id is UpgradeCataloguePackId => id !== "core"
);

export const cataloguePackIdSchema = z.enum(CATALOGUE_PACK_IDS);
export const upgradeCataloguePackIdSchema = z.enum(UPGRADE_CATALOGUE_PACK_IDS);

export interface CatalogueUpgradeResult {
  readonly status: string;
}

export type CatalogueApply = { preview: string; operator?: ActorContext };

export type CatalogueUpgrade = (
  prisma: CataloguePackClient,
  connectionString: string,
  apply?: CatalogueApply
) => Promise<CatalogueUpgradeResult>;

export interface CataloguePackDefinition {
  readonly installKind: CataloguePackInstallKind;
  readonly load: () => Promise<CatalogueUpgrade>;
}

export const CATALOGUE_PACKS: Record<UpgradeCataloguePackId, CataloguePackDefinition> = {
  liveramp: {
    installKind: "transition-upgrade",
    load: async () =>
      (await import("@/prisma/catalogue/upgrade")).upgradeLiveRampCatalogue,
  },
  germany: {
    installKind: "transition-upgrade",
    load: async () => (await import("@/prisma/catalogue/germany")).importGermanyCatalogue,
  },
  "germany-postal-rights": {
    installKind: "transition-upgrade",
    load: async () =>
      (await import("@/prisma/catalogue/germany")).importGermanyPostalRightsCatalogue,
  },
};

export interface ResolvedCataloguePack extends CataloguePackDefinition {
  readonly id: UpgradeCataloguePackId;
}

export function getCataloguePack(id: string): ResolvedCataloguePack {
  const parsed = upgradeCataloguePackIdSchema.safeParse(id);
  if (!parsed.success) {
    throw new ConfigurationError("Catalogue pack has no upgrade command.", { pack: id });
  }
  return { id: parsed.data, ...CATALOGUE_PACKS[parsed.data] };
}

export async function loadCataloguePackUpgrade(id: string): Promise<{
  id: UpgradeCataloguePackId;
  upgrade: CatalogueUpgrade;
}> {
  const pack = getCataloguePack(id);
  return { id: pack.id, upgrade: await pack.load() };
}
