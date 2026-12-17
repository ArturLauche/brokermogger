"use server";

import { redirect } from "next/navigation";
import { recordAccessFinding } from "@/lib/db/repositories/accessFindings";
import { requireActor } from "@/lib/auth";
import {
  recordResponse,
  confirmResponse,
  linkResponse,
  deleteResponse,
} from "@/lib/responses/service";
import { failedAction, type ActionState } from "@/lib/validation/actionResult";
import { formCheckbox, formString, parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";

export type RecordResponseFields = {
  requestId: string;
  submissionKey: string;
  receivedOn: string;
  fromAddress: string;
  subject: string;
  body: string;
  channel: string;
  evidenceFileId: string;
};
export type ConfirmResponseFields = {
  responseId: string;
  expectedRevision: string;
  expectedRequestStatus: string;
  classification: string;
  effect: string;
};
export type LinkResponseFields = {
  responseId: string;
  expectedRevision: string;
  requestId: string;
};

export async function recordResponseAction(
  _previous: ActionState<RecordResponseFields>,
  form: FormData
): Promise<ActionState<RecordResponseFields>> {
  const actor = await requireActor();
  const values = {
    requestId: formString(form, "requestId"),
    submissionKey: formString(form, "submissionKey"),
    receivedOn: formString(form, "receivedOn"),
    fromAddress: formString(form, "fromAddress"),
    subject: formString(form, "subject"),
    body: formString(form, "body"),
    channel: formString(form, "channel"),
    evidenceFileId: formString(form, "evidenceFileId"),
  };
  let id: string;
  try {
    id = (
      await recordResponse(actor, {
        ...values,
        evidenceFileId: values.evidenceFileId || null,
      })
    ).id;
  } catch (error) {
    return failedAction(error, values);
  }
  redirect(`/responses/${encodeURIComponent(id)}?saved=recorded`);
}

export async function confirmResponseAction(
  _previous: ActionState<ConfirmResponseFields>,
  form: FormData
): Promise<ActionState<ConfirmResponseFields>> {
  const actor = await requireActor();
  const values = {
    responseId: formString(form, "responseId"),
    expectedRevision: formString(form, "expectedRevision"),
    expectedRequestStatus: formString(form, "expectedRequestStatus"),
    classification: formString(form, "classification"),
    effect: formString(form, "effect"),
  };
  let responseId: string;
  try {
    responseId = parseWithSchema(entityIdSchema, values.responseId);
    await confirmResponse(actor, {
      ...values,
      responseId,
      expectedRequestStatus: values.expectedRequestStatus || null,
      applyToRequest: values.effect === "apply",
      confirmationAccepted: formCheckbox(form, "confirmationAccepted"),
    });
  } catch (error) {
    return failedAction(error, values);
  }
  redirect(`/responses/${encodeURIComponent(responseId)}?saved=confirmed`);
}

export async function linkResponseAction(
  _previous: ActionState<LinkResponseFields>,
  form: FormData
): Promise<ActionState<LinkResponseFields>> {
  const actor = await requireActor();
  const values = {
    responseId: formString(form, "responseId"),
    expectedRevision: formString(form, "expectedRevision"),
    requestId: formString(form, "requestId"),
  };
  let responseId: string;
  try {
    responseId = parseWithSchema(entityIdSchema, values.responseId);
    await linkResponse(actor, { ...values, responseId });
  } catch (error) {
    return failedAction(error, values);
  }
  redirect(`/responses/${encodeURIComponent(responseId)}?saved=matched`);
}

export async function deleteResponseAction(form: FormData) {
  const actor = await requireActor();
  await deleteResponse(actor, formString(form, "responseId"));
  redirect("/responses?deleted=1");
}

export type FindingFields = {
  requestId: string;
  responseId: string;
  expectedReviewRevision: string;
  expectedFindingRevision: string;
  outcome: string;
  confirmationAccepted: string;
};

export async function recordFindingAction(
  _previous: ActionState<FindingFields>,
  form: FormData
): Promise<ActionState<FindingFields>> {
  const actor = await requireActor();
  const values = {
    requestId: formString(form, "requestId"),
    responseId: formString(form, "responseId"),
    expectedReviewRevision: formString(form, "expectedReviewRevision"),
    expectedFindingRevision: formString(form, "expectedFindingRevision"),
    outcome: formString(form, "outcome"),
    confirmationAccepted: "",
  };
  try {
    await recordAccessFinding(actor, {
      ...values,
      confirmationAccepted: formCheckbox(form, "confirmationAccepted"),
    });
  } catch (error) {
    return failedAction(error, values);
  }
  redirect(
    `/responses/${encodeURIComponent(values.responseId)}?saved=finding#access-finding`
  );
}
