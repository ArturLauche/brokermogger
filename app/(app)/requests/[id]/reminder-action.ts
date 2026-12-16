"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireActor } from "@/lib/auth";
import { setPersonalReminder } from "@/lib/db/repositories/requestReminders";
import { failedAction, type ActionState } from "@/lib/validation/actionResult";
import { formString, parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";

export type ReminderFields = {
  requestId: string;
  snapshotId: string;
  expectedStatus: string;
  expectedOutcomeId: string;
  expectedVersion: string;
  remindOn: string;
};

export async function reminderAction(
  _previous: ActionState<ReminderFields>,
  form: FormData
): Promise<ActionState<ReminderFields>> {
  const actor = await requireActor();
  const values = {
    requestId: formString(form, "requestId"),
    snapshotId: formString(form, "snapshotId"),
    expectedStatus: formString(form, "expectedStatus"),
    expectedOutcomeId: formString(form, "expectedOutcomeId"),
    expectedVersion: formString(form, "expectedVersion"),
    remindOn: formString(form, "remindOn"),
  };
  let path: string;
  let cancelled: boolean;
  try {
    const id = parseWithSchema(entityIdSchema, values.requestId);
    cancelled =
      parseWithSchema(z.enum(["save", "cancel"]), formString(form, "intent")) ===
      "cancel";
    await setPersonalReminder(actor, {
      ...values,
      expectedVersion: values.expectedVersion || null,
      expectedOutcomeId: values.expectedOutcomeId || null,
      remindOn: cancelled ? null : values.remindOn,
    });
    path = `/requests/${encodeURIComponent(id)}`;
  } catch (error) {
    return failedAction(error, values);
  }
  revalidatePath(path);
  revalidatePath("/notifications");
  redirect(`${path}?saved=${cancelled ? "reminder-off" : "reminder"}#personal-reminder`);
}
