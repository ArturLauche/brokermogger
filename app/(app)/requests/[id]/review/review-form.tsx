"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { APPROVAL_CHECKBOX_LABEL } from "@/lib/requests/labels";

import { approveRequestAction } from "../../actions";

export function ReviewApprovalForm({
  requestId,
  envelopeHash,
  manual,
}: {
  requestId: string;
  envelopeHash: string;
  manual: boolean;
}) {
  const [checked, setChecked] = useState(false);
  const hintId = "approval-checkbox-hint";
  const label = APPROVAL_CHECKBOX_LABEL;

  return (
    <form
      action={approveRequestAction}
      className="flex max-w-prose flex-col items-start gap-4"
    >
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="envelopeHash" value={envelopeHash} />
      <div className="flex w-full items-start gap-3 rounded-md border border-border bg-background/70 p-3.5">
        <input
          id="confirmationAccepted"
          name="confirmationAccepted"
          type="checkbox"
          className="mt-1 size-4 shrink-0 accent-primary"
          value="on"
          checked={checked}
          onChange={(event) => setChecked(event.target.checked)}
          aria-describedby={hintId}
        />
        <Label
          htmlFor="confirmationAccepted"
          className="min-h-11 cursor-pointer items-start text-sm leading-6 font-normal text-foreground"
        >
          {label}
        </Label>
      </div>
      <p id={hintId} className="text-sm leading-6 text-muted-foreground">
        Approving covers this exact text, destination, delivery method, reply address and
        included details.{" "}
        {manual
          ? "After you approve, you will still need to submit the message yourself and record the submission date."
          : "After you approve, the message is queued for sending by email. Approval alone does not prove the broker received it."}{" "}
        Tick the box above to enable the approve button.
      </p>
      <ApprovalButton checked={checked} manual={manual} hintId={hintId} />
    </form>
  );
}

function ApprovalButton({
  checked,
  manual,
  hintId,
}: {
  checked: boolean;
  manual: boolean;
  hintId: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={!checked || pending} aria-describedby={hintId}>
      {pending
        ? "Approving…"
        : manual
          ? "Approve for manual submission"
          : "Approve and queue for sending"}
    </Button>
  );
}
