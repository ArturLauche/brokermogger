import {
  germanyPackCommandSchema,
  summarizeGermanyPackResult,
  type GermanyPackCommand,
  type GermanyPackResultSummary,
} from "@/lib/catalogue/packs/germanyResult";
import { loadCataloguePackUpgrade } from "@/lib/catalogue/packs/registry";
import { env } from "@/lib/config/env";
import { prisma } from "@/lib/db/client";
import type { ActorContext } from "@/lib/permissions/actor";
import { requirePermission } from "@/lib/permissions/policy";
import { parseWithSchema } from "@/lib/validation/form";

import { invalidateCatalogCache } from "./catalog";

export interface GermanyPackOperation {
  intent: GermanyPackCommand["intent"];
  result: GermanyPackResultSummary;
}

/**
 * Run one of the two reviewed Germany pack handlers through the existing
 * registry. The handler remains the sole writer and keeps its target-bound
 * preview, preservation and transaction behavior.
 */
export async function operateGermanyCataloguePack(
  actor: ActorContext,
  raw: unknown
): Promise<GermanyPackOperation> {
  requirePermission(actor, "admin:broker:manage");
  requirePermission(actor, "admin:template:manage");
  const command = parseWithSchema(germanyPackCommandSchema, raw);
  const { upgrade } = await loadCataloguePackUpgrade(command.pack);
  const result = summarizeGermanyPackResult(
    await upgrade(
      prisma,
      env.DATABASE_URL,
      command.intent === "apply"
        ? { preview: command.preview, operator: actor }
        : undefined
    )
  );

  if (command.intent === "apply" && result.status === "applied") invalidateCatalogCache();

  return { intent: command.intent, result };
}
