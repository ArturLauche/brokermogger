"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireRole } from "@/lib/auth";
import { isAppError } from "@/lib/core/errors";
import { applyReviewedCatalogueInstall } from "@/lib/db/repositories/catalogueInstall";
import { parseWithSchema } from "@/lib/validation/form";

/** What the action itself returns; "idle" exists only as the client's initial state. */
export interface InstallCatalogueActionResult {
  status: "success" | "error";
  message: string;
}

export type InstallCatalogueActionState =
  InstallCatalogueActionResult | { status: "idle"; message: string };

/**
 * Installs the reviewed production catalogue (jurisdictions, legal rules,
 * request templates, system settings and the sourced real-broker routes).
 * Demo brokers and demo accounts are never part of this install.
 *
 * Instance admins only, idempotent: a second run changes nothing and writes
 * no second audit event (a lost audit write is recovered exactly once, see
 * ensureCatalogueInstallAudit). The setup page is server-rendered, so a
 * successful apply revalidates its path; without that the checklist keeps
 * showing the pre-install state until the next full reload. Form-state
 * signature for useActionState:
 * (previousState, formData) => Promise<{ status: "success" | "error"; message }>.
 */
export async function installReviewedCatalogueAction(
  _previous: InstallCatalogueActionState,
  formData: FormData
): Promise<InstallCatalogueActionResult> {
  const actor = await requireRole("INSTANCE_ADMIN");
  try {
    parseWithSchema(
      z.object({}).strict(),
      Object.fromEntries(
        [...formData.entries()].filter(([key]) => !key.startsWith("$ACTION_"))
      )
    );
    const result = await applyReviewedCatalogueInstall(actor);
    // The apply committed (fully or with reported conflicts); refresh the
    // server-rendered checklist so it reflects the new catalogue state.
    revalidatePath("/admin/setup");
    if (result.status === "conflict") {
      return {
        status: "error",
        message: `The catalogue install reported conflicts: ${result.conflicts.join(" ")}`,
      };
    }
    return {
      status: "success",
      message: result.changed
        ? "The reviewed catalogue was installed. Demo brokers and demo accounts are never part of this install."
        : "The reviewed catalogue is already current. Nothing changed.",
    };
  } catch (error) {
    // Writers commit per row, so a failed apply may have left partial
    // progress; refresh the checklist rather than showing stale state.
    revalidatePath("/admin/setup");
    return {
      status: "error",
      message: isAppError(error)
        ? error.message
        : "The catalogue could not be installed. Check the instance configuration and try again.",
    };
  }
}
