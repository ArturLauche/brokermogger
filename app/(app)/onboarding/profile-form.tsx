"use client";

import { useActionState, useState } from "react";
import { FieldError, FormFeedback } from "@/components/common/form-feedback";
import { useActionForm } from "@/components/common/use-action-form";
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

import { PrivateEditor } from "@/components/profiles/private-editor";
import { revealProfileForEditor } from "../vault/editor-actions";

export function ProfileSetup({
  profileId,
  maskedSignInEmail,
  goal,
  practice,
}: {
  goal?: string | null | undefined;
  practice?: boolean | undefined;
  profileId: string | null;
  maskedSignInEmail?: string | undefined;
}) {
  // Saving the active profile cookie refreshes server components. Keep the form and
  // its save confirmation mounted until the person leaves or reloads this page.
  const [startedHere] = useState(!profileId);
  if (startedHere || !profileId)
    return (
      <OnboardingForm
        goal={goal}
        practice={practice}
        maskedSignInEmail={maskedSignInEmail}
        initial={{
          profileId: "",
          displayName: "My profile",
          legalName: "",
          contactEmail: "",
          countryCode: "DE",
          region: "",
          residencyConfirmed: "false",
          previousNames: "",
          extraEmails: "",
          phones: "",
          location: "",
        }}
      />
    );
  return (
    <PrivateEditor
      key={profileId}
      id={profileId}
      label="Reveal saved details"
      load={revealProfileForEditor}
    >
      {(values) => (
        <OnboardingForm
          goal={goal}
          practice={practice}
          maskedSignInEmail={maskedSignInEmail}
          initial={{
            ...values,
            previousNames: "",
            extraEmails: "",
            phones: "",
            location: "",
          }}
        />
      )}
    </PrivateEditor>
  );
}

export function OnboardingForm({
  initial,
  maskedSignInEmail,
  goal,
  practice,
}: {
  goal?: string | null | undefined;
  practice?: boolean | undefined;
  initial: OnboardingFields;
  maskedSignInEmail?: string | undefined;
}) {
  const [state, action, pending] = useActionState(
    saveOnboarding,
    initialActionState(initial)
  );
  const { key: formKey, ref: formRef } = useActionForm(state);

  return (
    <form key={formKey} ref={formRef} action={action} className="flex flex-col gap-5">
      {goal && <input type="hidden" name="goal" value={goal} />}
      {goal && practice && <input type="hidden" name="mode" value="practice" />}
      <input name="profileId" type="hidden" value={state.values.profileId} />
      <FormFeedback state={state} focusableError />
      <div className="grid min-w-0 items-start gap-6 border-y py-5 @3xl:grid-cols-2 @4xl:gap-9">
        <section className="min-w-0 space-y-4">
          <h2 className="font-heading text-base font-semibold tracking-[-0.01em]">
            Profile details
          </h2>
          <ProfileFields
            values={state.values}
            errors={state.fieldErrors}
            maskedSignInEmail={maskedSignInEmail}
          />
        </section>
        <section className="min-w-0 space-y-4 border-t pt-5 @3xl:border-t-0 @3xl:border-l @3xl:pt-0 @3xl:pl-6">
          <h2 className="font-heading text-base font-semibold tracking-[-0.01em]">
            Additional matching details
          </h2>
          <p id="matching-details-hint" className="text-sm text-muted-foreground">
            You can skip any of these fields. To help a broker match records, enter one
            value per line. Press Enter to start a new line. You can add up to{" "}
            {MAX_ONBOARDING_IDENTIFIERS} distinct details across these fields each time
            you save. Edit or delete saved details in the data vault.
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
      </div>
      <section className="max-w-3xl space-y-3">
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
