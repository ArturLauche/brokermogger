"use server";

import { revalidatePath } from "next/cache";

import { germanyPackOperationFeedback } from "@/lib/catalogue/packs/germanyResult";
import type { GermanyPackActionState } from "@/lib/catalogue/packs/germanyResult";
import { requireActor } from "@/lib/auth";
import { isAppError } from "@/lib/core/errors";
import { operateGermanyCataloguePack } from "@/lib/db/repositories/cataloguePacks";
import { createLogger } from "@/lib/observability/logger";

const log = createLogger("admin.germany-catalogue");

export async function germanyCataloguePackAction(
  _previous: GermanyPackActionState,
  data: FormData
): Promise<GermanyPackActionState> {
  const actor = await requireActor();
  const values = Object.fromEntries(
    [...data.entries()].filter(([key]) => !key.startsWith("$ACTION_"))
  );
  try {
    const operation = await operateGermanyCataloguePack(actor, values);
    revalidatePath("/admin/brokers/germany");
    const feedback = germanyPackOperationFeedback(operation.intent, operation.result);
    return { ...feedback, result: operation.result };
  } catch (error) {
    revalidatePath("/admin/brokers/germany");
    if (!isAppError(error))
      log.error({ err: error }, "Germany catalogue operation failed");
    return {
      status: "error",
      message: isAppError(error)
        ? error.message
        : "The catalogue operation could not be completed. Run a new preview and check the instance configuration.",
      result: null,
    };
  }
}
