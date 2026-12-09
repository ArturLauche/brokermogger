"use server";

import { SettingConflictError, type SettingRevision } from "@/lib/admin/settingCommands";
import { changeSetting } from "@/lib/admin/settings";
import { requireActor } from "@/lib/auth";
import {
  type ActionState,
  failedAction,
  initialActionState,
} from "@/lib/validation/actionResult";
import { formString } from "@/lib/validation/form";
import { isAppError } from "@/lib/core/errors";
import { createLogger } from "@/lib/observability/logger";

export type SettingActionState = ActionState<{ value: string }> & {
  revision: SettingRevision;
};

export async function updateSettingAction(
  previous: SettingActionState,
  data: FormData
): Promise<SettingActionState> {
  const actor = await requireActor();
  const value = formString(data, "value");
  const intent = formString(data, "intent");
  try {
    const revision = await changeSetting(actor, {
      key: formString(data, "key"),
      expectedUpdatedAt: formString(data, "expectedUpdatedAt"),
      value,
      intent,
    });
    return {
      ...initialActionState({ value: revision.value }),
      revision,
      status: "success",
      message: intent === "reset" ? "Default restored." : "Setting saved.",
    };
  } catch (error) {
    if (!isAppError(error))
      createLogger("admin.settings").error({ err: error }, "Setting command failed");
    return {
      ...failedAction(error, { value }),
      revision:
        error instanceof SettingConflictError ? error.revision : previous.revision,
    };
  }
}
