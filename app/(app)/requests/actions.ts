"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireActor } from "@/lib/auth";
import { isAppError } from "@/lib/core/errors";
import {
  approveRequest,
  closeRequest,
  markRequestCompleted,
  prepareFollowUp,
  returnRequestToDraft,
} from "@/lib/requests/lifecycle";
import { formCheckbox, formString, parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";
import { followUpKindSchema } from "@/lib/requests/followUpKind";
import { prepareEscalation } from "@/lib/requests/escalation";
import { z } from "zod";

function bounce(requestId: string, error: unknown, fallback: string): never {
  if (isAppError(error)) {
    const validId = entityIdSchema.safeParse(requestId).success;
    const target = validId ? fallback : "/requests";
    redirect(`${target}?error=${encodeURIComponent(error.code)}`);
  }
  throw error;
}

const requestIdSchema = z.object({ requestId: entityIdSchema });

function safeId(rawId: string): string {
  return encodeURIComponent(rawId.trim());
}

export async function approveRequestAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const rawId = formString(formData, "requestId");
  let requestId = "";
  try {
    requestId = parseWithSchema(requestIdSchema, { requestId: rawId }).requestId;
    const envelopeHash = formString(formData, "envelopeHash");
    const confirmationAccepted = formCheckbox(formData, "confirmationAccepted");
    await approveRequest(actor, { requestId, envelopeHash, confirmationAccepted });
  } catch (error) {
    bounce(rawId, error, `/requests/${safeId(rawId)}/review`);
  }
  redirect(`/requests/${encodeURIComponent(requestId)}`);
}

export async function returnToDraftAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const rawId = formString(formData, "requestId");
  let requestId = "";
  try {
    requestId = parseWithSchema(requestIdSchema, { requestId: rawId }).requestId;
    await returnRequestToDraft(actor, requestId);
  } catch (error) {
    bounce(rawId, error, `/requests/${safeId(rawId)}/review`);
  }
  redirect(`/requests/${encodeURIComponent(requestId)}/edit`);
}

export async function closeRequestAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const rawId = formString(formData, "requestId");
  let requestId = "";
  try {
    requestId = parseWithSchema(requestIdSchema, { requestId: rawId }).requestId;
    await closeRequest(actor, requestId);
  } catch (error) {
    bounce(rawId, error, `/requests/${safeId(rawId)}`);
  }
  redirect(`/requests/${encodeURIComponent(requestId)}`);
}

export async function markCompletedAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const rawId = formString(formData, "requestId");
  let requestId = "";
  try {
    requestId = parseWithSchema(requestIdSchema, { requestId: rawId }).requestId;
    await markRequestCompleted(actor, requestId);
  } catch (error) {
    bounce(rawId, error, `/requests/${safeId(rawId)}`);
  }
  redirect(`/requests/${encodeURIComponent(requestId)}`);
}

export async function prepareFollowUpAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const rawId = formString(formData, "requestId");
  let requestId = "";
  try {
    requestId = parseWithSchema(requestIdSchema, { requestId: rawId }).requestId;
    const rawKind = formString(formData, "kind");
    const kind = rawKind ? parseWithSchema(followUpKindSchema, rawKind) : undefined;
    const snapshotId = parseWithSchema(
      entityIdSchema,
      formString(formData, "snapshotId")
    );
    const outcomeId = formString(formData, "expectedOutcomeId");
    await prepareFollowUp(actor, requestId, kind, snapshotId, outcomeId || null);
  } catch (error) {
    bounce(rawId, error, `/requests/${safeId(rawId)}`);
  }
  const path = `/requests/${encodeURIComponent(requestId)}`;
  revalidatePath(path);
  revalidatePath("/dashboard");
  redirect(path);
}

export async function prepareEscalationAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const rawId = formString(formData, "requestId");
  let requestId = "";
  try {
    requestId = parseWithSchema(requestIdSchema, { requestId: rawId }).requestId;
    await prepareEscalation(actor, requestId);
  } catch (error) {
    bounce(rawId, error, `/requests/${safeId(rawId)}`);
  }
  redirect(`/requests/${encodeURIComponent(requestId)}/escalation`);
}
