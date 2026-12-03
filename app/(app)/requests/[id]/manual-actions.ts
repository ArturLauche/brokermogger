"use server";

import { redirect } from "next/navigation";
import { requireActor } from "@/lib/auth";
import {
  recordManualSubmission,
  reconcileDelivery,
  recordVerificationAction,
} from "@/lib/requests/manual";
import { failedAction, type ActionState } from "@/lib/validation/actionResult";
import { formCheckbox, formString, parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";
import { recordRequestReceipt } from "@/lib/requests/receipt";

export type SubmissionFields = {
  requestId: string;
  snapshotId: string;
  submittedOn: string;
  receivedOn: string;
  evidenceFileId: string;
};
export type ReconciliationFields = {
  requestId: string;
  outboundEmailId: string;
  outcome: string;
  providerMessageId: string;
};
export type VerificationFields = { requestId: string; outcome: string };
export type ReceiptFields = {
  requestId: string;
  receivedOn: string;
  previousAnchorOn: string;
  previousBasis: string;
  confirmationAccepted: string;
};

export async function receiptAction(
  _previous: ActionState<ReceiptFields>,
  form: FormData
): Promise<ActionState<ReceiptFields>> {
  const actor = await requireActor();
  const values = {
    requestId: formString(form, "requestId"),
    receivedOn: formString(form, "receivedOn"),
    previousAnchorOn: formString(form, "previousAnchorOn"),
    previousBasis: formString(form, "previousBasis"),
    confirmationAccepted: formString(form, "confirmationAccepted"),
  };
  let requestId: string;
  try {
    requestId = parseWithSchema(entityIdSchema, values.requestId);
    await recordRequestReceipt(actor, {
      ...values,
      requestId,
      previousAnchorOn: values.previousAnchorOn || null,
      previousBasis: values.previousBasis || null,
      confirmationAccepted: formCheckbox(form, "confirmationAccepted"),
    });
  } catch (error) {
    return failedAction(error, values);
  }
  redirect(`/requests/${encodeURIComponent(requestId)}?saved=receipt`);
}

export async function submitManuallyAction(
  _previous: ActionState<SubmissionFields>,
  form: FormData
): Promise<ActionState<SubmissionFields>> {
  const actor = await requireActor();
  const values = {
    requestId: formString(form, "requestId"),
    snapshotId: formString(form, "snapshotId"),
    submittedOn: formString(form, "submittedOn"),
    receivedOn: formString(form, "receivedOn"),
    evidenceFileId: formString(form, "evidenceFileId"),
  };
  let requestId: string;
  try {
    requestId = parseWithSchema(entityIdSchema, values.requestId);
    await recordManualSubmission(actor, {
      ...values,
      requestId,
      receivedOn: values.receivedOn || null,
      evidenceFileId: values.evidenceFileId || null,
      confirmationAccepted: formCheckbox(form, "confirmationAccepted"),
    });
  } catch (error) {
    return failedAction(error, values);
  }
  redirect(`/requests/${encodeURIComponent(requestId)}?saved=submission`);
}

export async function reconcileDeliveryAction(
  _previous: ActionState<ReconciliationFields>,
  form: FormData
): Promise<ActionState<ReconciliationFields>> {
  const actor = await requireActor();
  const values = {
    requestId: formString(form, "requestId"),
    outboundEmailId: formString(form, "outboundEmailId"),
    outcome: formString(form, "outcome"),
    providerMessageId: formString(form, "providerMessageId"),
  };
  let requestId: string;
  try {
    requestId = parseWithSchema(entityIdSchema, values.requestId);
    await reconcileDelivery(actor, {
      ...values,
      requestId,
      providerMessageId: values.providerMessageId || null,
      confirmationAccepted: formCheckbox(form, "confirmationAccepted"),
    });
  } catch (error) {
    return failedAction(error, values);
  }
  redirect(`/requests/${encodeURIComponent(requestId)}?saved=reconciliation`);
}

export async function verificationAction(
  _previous: ActionState<VerificationFields>,
  form: FormData
): Promise<ActionState<VerificationFields>> {
  const actor = await requireActor();
  const values = {
    requestId: formString(form, "requestId"),
    outcome: formString(form, "outcome"),
  };
  let requestId: string;
  try {
    requestId = parseWithSchema(entityIdSchema, values.requestId);
    await recordVerificationAction(actor, {
      ...values,
      requestId,
      confirmationAccepted: formCheckbox(form, "confirmationAccepted"),
    });
  } catch (error) {
    return failedAction(error, values);
  }
  redirect(`/requests/${encodeURIComponent(requestId)}?saved=verification`);
}
