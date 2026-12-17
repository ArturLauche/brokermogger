"use server";

import { redirect } from "next/navigation";
import { jobActionSchema } from "@/lib/admin/jobCommands";

import {
  cancelAdminJob,
  grantBreakGlass,
  retryAdminJob,
  revokeBreakGlass,
  requestAdminAuditVerification,
} from "@/lib/admin/service";
import { requireRole } from "@/lib/auth";
import { formString, parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";
import { z } from "zod";
import { type ActionState, failedAction } from "@/lib/validation/actionResult";

function jobCommand(data: FormData) {
  return parseWithSchema(
    jobActionSchema,
    Object.fromEntries(
      Object.keys(jobActionSchema.shape).map((key) => [key, formString(data, key)])
    )
  );
}

export async function retryJobAction(formData: FormData): Promise<void> {
  const actor = await requireRole("INSTANCE_ADMIN");
  try {
    const { jobId, ...review } = jobCommand(formData);
    await retryAdminJob(actor, jobId, review);
  } catch {
    redirect("/admin/jobs?error=retry");
  }
  redirect("/admin/jobs?changed=retry");
}

export async function requestAuditCheckAction(formData: FormData): Promise<void> {
  const actor = await requireRole("INSTANCE_ADMIN");
  try {
    const input = parseWithSchema(
      z.object({}).strict(),
      Object.fromEntries(
        [...formData.entries()].filter(([key]) => !key.startsWith("$ACTION_"))
      )
    );
    await requestAdminAuditVerification(actor, input);
  } catch {
    redirect("/admin/audit?error=verification");
  }
  redirect("/admin/audit?check=requested");
}

export async function cancelJobAction(formData: FormData): Promise<void> {
  const actor = await requireRole("INSTANCE_ADMIN");
  try {
    const { jobId, ...review } = jobCommand(formData);
    await cancelAdminJob(actor, jobId, review);
  } catch {
    redirect("/admin/jobs?error=cancel");
  }
  redirect("/admin/jobs?changed=cancel");
}

export async function grantBreakGlassAction(
  _: ActionState<Record<string, string>>,
  formData: FormData
): Promise<ActionState<Record<string, string>>> {
  const actor = await requireRole("INSTANCE_ADMIN");
  try {
    const input = parseWithSchema(
      z.object({
        targetUserId: entityIdSchema,
        justification: z
          .string()
          .trim()
          .min(20, "Explain why access is needed in at least 20 characters.")
          .max(2000),
        durationHours: z.coerce.number().int().min(1).max(24),
      }),
      {
        targetUserId: formString(formData, "targetUserId"),
        justification: formString(formData, "justification"),
        durationHours: formString(formData, "durationHours"),
      }
    );
    await grantBreakGlass(actor, input);
  } catch (error) {
    // The local editor preserves unsaved input. Do not copy the justification into the response.
    return failedAction(error, {});
  }
  redirect("/admin/audit?grant=created#access");
}

export async function revokeBreakGlassAction(formData: FormData): Promise<void> {
  const actor = await requireRole("INSTANCE_ADMIN");
  try {
    await revokeBreakGlass(
      actor,
      parseWithSchema(entityIdSchema, formString(formData, "grantId"))
    );
  } catch {
    redirect("/admin/audit?error=revoke");
  }
  redirect("/admin/audit?grant=revoked#access");
}
