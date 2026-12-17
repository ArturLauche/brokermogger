"use server";

import { revalidatePath } from "next/cache";
import { assertCurrentProfileConsent } from "@/lib/consent/current";
import { recordAudit } from "@/lib/audit/service";
import { getOwnedProfile, addIdentifier } from "@/lib/db/repositories/profiles";
import { identifierInputSchema } from "@/lib/profiles/validation";
import { presentedRoutesSchema } from "@/lib/requests/initial";
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { AppError, isAppError } from "@/lib/core/errors";
import type { AccessSelection } from "@/lib/db/repositories/accessSuggestions";
import { resolveActiveProfileForRequest } from "@/app/_lib/active-profile";
import { generateRequests } from "@/lib/requests/lifecycle";
import { failedAction, type ActionState } from "@/lib/validation/actionResult";
import { formString, formStrings, parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";

export type WorkflowFields = {
  profileId: string;
  requestType: string;
  brokerIds: string;
  identifierIds: string;
  replyContactId: string;
};
export type WorkflowState = ActionState<WorkflowFields> & {
  existingRequestIds?: string[];
};

export type DetailKind = "EMPLOYER" | "POSTAL_ADDRESS" | "EMAIL";

export async function addWorkflowDetail(
  profileId: string,
  type: DetailKind,
  data: FormData
) {
  const actor = await requireActor();
  try {
    const id = parseWithSchema(entityIdSchema, profileId);
    if ((await resolveActiveProfileForRequest(actor)).active?.id !== id)
      return {
        error:
          "The active profile changed. Return to this profile before adding details.",
      };
    if (type !== "EMPLOYER" && type !== "POSTAL_ADDRESS" && type !== "EMAIL")
      return { error: "Choose a supported matching detail." };
    const input = parseWithSchema(identifierInputSchema, {
      type,
      value: formString(data, "value"),
      label: formString(data, "label"),
    });
    const profile = await getOwnedProfile(actor, id);
    assertCurrentProfileConsent(profile);
    const result = await addIdentifier(actor, id, input);
    await recordAudit({
      actor,
      action: "identifier.created",
      resourceType: "identifier",
      resourceId: result.id,
    });
    revalidatePath("/requests/new");
    return { error: null };
  } catch (error) {
    // The browser keeps the value in its open form. Never round-trip it in state.
    const failure = failedAction(error, { value: "", label: "" });
    return {
      error: failure.fieldErrors.value ?? failure.fieldErrors.label ?? failure.message,
    };
  }
}

export async function createWorkflow(
  _previous: WorkflowState,
  formData: FormData
): Promise<WorkflowState> {
  return createDrafts(formData);
}

export async function createAccessWorkflow(
  access: AccessSelection,
  _previous: WorkflowState,
  formData: FormData
): Promise<WorkflowState> {
  return createDrafts(formData, access);
}

async function createDrafts(
  formData: FormData,
  access?: AccessSelection
): Promise<WorkflowState> {
  const actor = await requireActor();
  const brokerIds = formStrings(formData, "brokerId");
  const identifierIds = formStrings(formData, "identifierId");
  const replyContacts = formStrings(formData, "replyContactId");
  const values = {
    profileId: formString(formData, "profileId"),
    requestType: formString(formData, "requestType"),
    brokerIds: brokerIds.join(","),
    identifierIds: identifierIds.join(","),
    replyContactId: replyContacts[0] ?? "",
  };
  let result;
  try {
    if ((await resolveActiveProfileForRequest(actor)).active?.id !== values.profileId)
      throw new AppError({
        code: "CONFLICT",
        message:
          "The active profile changed. Find available brokers for this profile again.",
      });
    // The domain boundary validates all callers, including forged contextual types.
    result = await generateRequests(
      actor,
      {
        ...values,
        brokerIds,
        identifierIds,
        replyContactId: replyContacts.length > 1 ? replyContacts : replyContacts[0],
      },
      access,
      access
        ? undefined
        : parseWithSchema(presentedRoutesSchema, {
            mode: formString(formData, "mode"),
            revisions: formStrings(formData, "routeRevision"),
          })
    );
  } catch (error) {
    const failed: WorkflowState = failedAction(error, values);
    if (failed.code === "QUOTA_EXCEEDED") revalidatePath("/requests/new");
    failed.fieldErrors = Object.fromEntries(
      Object.entries(failed.fieldErrors).map(([key, value]) => [key.split(".")[0], value])
    );
    if (
      isAppError(error) &&
      error.code === "CONFLICT" &&
      Array.isArray(error.details.requestIds)
    )
      failed.existingRequestIds = error.details.requestIds.filter(
        (id): id is string => entityIdSchema.safeParse(id).success
      );
    return failed;
  }
  if (result.requestIds.length === 1)
    redirect(`/requests/${encodeURIComponent(result.requestIds[0]!)}/review`);
  redirect(`/requests?created=${result.requestIds.length}`);
}
