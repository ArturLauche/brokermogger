"use client";

import { useActionState } from "react";
import { FieldError, FormFeedback } from "@/components/common/form-feedback";
import { Button } from "@/components/ui/button";
import { FINDING_LABELS, type FindingOutcome } from "@/lib/responses/findings";
import { initialActionState } from "@/lib/validation/actionResult";
import { recordFindingAction, type FindingFields } from "./actions";

export function FindingForm({
  initial,
  current,
}: {
  initial: FindingFields;
  current: FindingOutcome;
}) {
  const [state, action, pending] = useActionState(
    recordFindingAction,
    initialActionState(initial)
  );
  const options: FindingOutcome[] = ["HOLDS_DATA", "NO_RECORD", "UNCONFIRMED"];
  return (
    <form action={action} aria-busy={pending} className="space-y-4 text-sm">
      <input type="hidden" name="requestId" value={initial.requestId} />
      <input type="hidden" name="responseId" value={initial.responseId} />
      <input
        type="hidden"
        name="expectedReviewRevision"
        value={initial.expectedReviewRevision}
      />
      <input
        type="hidden"
        name="expectedFindingRevision"
        value={initial.expectedFindingRevision}
      />
      <FormFeedback state={state} />
      <fieldset
        aria-describedby="finding-instructions finding-error"
        aria-invalid={Boolean(state.fieldErrors.outcome)}
        disabled={pending}
      >
        <legend className="mb-1 font-medium">
          What did the broker say about your data?
        </legend>
        <p className="mb-2 leading-5 text-muted-foreground" id="finding-instructions">
          Only record an explicit answer about this person. Leave this blank for a
          receipt, an unclear reply or confirmation of a different request.
        </p>
        <div className="divide-y rounded-lg border">
          {options
            .filter((option) => option !== current)
            .map((option) => (
              <label
                key={option}
                className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 has-checked:bg-muted"
              >
                <input
                  type="radio"
                  className="size-4 shrink-0"
                  name="outcome"
                  value={option}
                  required
                />
                {option === "UNCONFIRMED"
                  ? "Withdraw this finding and return to unconfirmed"
                  : FINDING_LABELS[option]}
              </label>
            ))}
        </div>
        <FieldError id="finding-error" message={state.fieldErrors.outcome} />
      </fieldset>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1 leading-5">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0"
          name="confirmationAccepted"
          required
          disabled={pending}
          aria-describedby="finding-confirm-error"
          aria-invalid={Boolean(state.fieldErrors.confirmationAccepted)}
        />
        I checked this reply and the linked request. This entry reflects what the broker
        explicitly said or corrects my earlier entry.
      </label>
      <FieldError
        id="finding-confirm-error"
        message={state.fieldErrors.confirmationAccepted}
      />
      <Button type="submit" disabled={pending}>
        {pending
          ? "Saving…"
          : current === "UNCONFIRMED"
            ? "Record finding"
            : "Save correction"}
      </Button>
    </form>
  );
}
