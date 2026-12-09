"use client";

import { useActionState, useEffect, useRef } from "react";
import { FieldError, FormFeedback } from "@/components/common/form-feedback";
import { useActionFormKey } from "@/components/common/use-action-form-key";
import {
  emailIdentifierExample,
  emailIdentifierFormat,
  phoneIdentifierExample,
  phoneIdentifierFormat,
} from "@/components/profiles/identifier-guidance";
import { ProfileFields } from "@/components/profiles/profile-fields";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { initialActionState } from "@/lib/validation/actionResult";
import {
  MAX_ONBOARDING_IDENTIFIERS,
  MAX_ONBOARDING_IDENTIFIER_TEXT_LENGTH,
} from "@/lib/profiles/limits";
import { saveOnboarding, type OnboardingFields } from "./actions";

export function OnboardingForm({
  initial,
  maskedSignInEmail,
}: {
  initial: OnboardingFields;
  maskedSignInEmail?: string | undefined;
}) {
  const [state, action, pending] = useActionState(
    saveOnboarding,
    initialActionState(initial)
  );
  const formKey = useActionFormKey(state);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "error") {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [state]);

  return (
    <form key={formKey} action={action} ref={form} className="flex flex-col gap-5">
      <input name="profileId" type="hidden" value={state.values.profileId} />
      <FormFeedback state={state} />
      <section className="space-y-5 rounded-lg border border-border bg-card p-5 md:p-6">
        <h2 className="font-heading text-base font-semibold tracking-[-0.01em]">
          Profile details
        </h2>
        <ProfileFields
          values={state.values}
          errors={state.fieldErrors}
          maskedSignInEmail={maskedSignInEmail}
        />
      </section>
      <section className="space-y-5 rounded-lg border border-border bg-card p-5 md:p-6">
        <h2 className="font-heading text-base font-semibold tracking-[-0.01em]">
          Additional matching details
        </h2>
        <p id="matching-details-hint" className="text-sm text-muted-foreground">
          You can skip any of these fields. To help a broker match records, enter one
          value per line. Press Enter to start a new line. You can add up to{" "}
          {MAX_ONBOARDING_IDENTIFIERS} distinct details across these fields each time you
          save. Edit or delete saved details in the data vault.
        </p>
        {(
          [
            [
              "previousNames",
              "Previous names",
              "Helps match records under a former name.",
            ],
            [
              "extraEmails",
              "Additional email addresses",
              `${emailIdentifierFormat} For example, enter ${emailIdentifierExample} on the first line and alex.work@example.org on the next.`,
            ],
            [
              "phones",
              "Phone numbers",
              `${phoneIdentifierFormat} For example, enter ${phoneIdentifierExample} on the first line and 020 7946 0958 on the next.`,
            ],
            [
              "location",
              "Approximate location",
              "City or region only, to distinguish people with similar names.",
            ],
          ] as const
        ).map(([field, label, why]) => (
          <div key={field} className="space-y-2">
            <Label htmlFor={field}>{label} (optional)</Label>
            <Textarea
              id={field}
              name={field}
              rows={2}
              inputMode={field === "extraEmails" ? "email" : "text"}
              enterKeyHint="enter"
              autoComplete="off"
              autoCapitalize={
                field === "extraEmails" || field === "phones" ? "none" : undefined
              }
              spellCheck={
                field === "extraEmails" || field === "phones" ? false : undefined
              }
              maxLength={MAX_ONBOARDING_IDENTIFIER_TEXT_LENGTH}
              defaultValue={state.values[field]}
              aria-invalid={Boolean(state.fieldErrors[field])}
              aria-describedby={`${field}-hint matching-details-hint ${field}-error`}
            />
            <p id={`${field}-hint`} className="text-sm text-muted-foreground">
              {why}
            </p>
            <FieldError id={`${field}-error`} message={state.fieldErrors[field]} />
          </div>
        ))}
      </section>
      <section className="space-y-4 rounded-lg border border-border bg-card p-5 md:p-6">
        <h2 className="font-heading text-base font-semibold tracking-[-0.01em]">
          Review and save
        </h2>
        <p className="text-sm text-muted-foreground">
          Postal addresses can be added later when a broker needs them. Identity documents
          are optional and only available after a recorded broker verification request.
          You control what is included in each letter and approve it before submission.
          Brokermogger is not a law firm and cannot guarantee removal.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button name="intent" value="complete" disabled={pending}>
            {pending ? "Saving…" : "Finish setup"}
          </Button>
          <Button name="intent" value="save" variant="outline" disabled={pending}>
            Save and finish later
          </Button>
        </div>
      </section>
    </form>
  );
}
