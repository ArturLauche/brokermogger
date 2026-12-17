"use server";

import { redirect } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { AppError, isAppError } from "@/lib/core/errors";
import type { AccessSelection } from "@/lib/db/repositories/accessSuggestions";
import { resolveActiveProfileForRequest } from "@/app/_lib/active-profile";
import { generateRequests } from "@/lib/requests/lifecycle";
import { failedAction, type ActionState } from "@/lib/validation/actionResult";
import { formString, formStrings } from "@/lib/validation/form";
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
    if (
      access &&
      (await resolveActiveProfileForRequest(actor)).active?.id !== values.profileId
    )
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
      access
    );
  } catch (error) {
    const failed: WorkflowState = failedAction(error, values);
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
  if (access) redirect(`/requests/${encodeURIComponent(result.requestIds[0]!)}/review`);
  redirect(`/requests?created=${result.requestIds.length}`);
}
