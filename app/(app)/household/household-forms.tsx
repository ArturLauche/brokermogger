"use client";
import { startTransition, useActionState, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { useActionForm } from "@/components/common/use-action-form";
import type { HouseholdInvitationUiState } from "@/lib/household/status";
import { FieldError, FormFeedback } from "@/components/common/form-feedback";
import { ProfileFields } from "@/components/profiles/profile-fields";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { HOUSEHOLD_ADULT_CONFIRMATION } from "@/lib/household/copy";
import { initialActionState } from "@/lib/validation/actionResult";
import { inviteAdultAction, manageMemberAction, type InvitationFields } from "./actions";
export function InvitationForm() {
  const initial: InvitationFields = {
    displayName: "Household adult",
    legalName: "",
    contactEmail: "",
    countryCode: "DE",
    region: "",
    residencyConfirmed: "false",
    relationship: "OTHER_ADULT",
    adultConfirmed: "false",
  };
  const [state, action, pending] = useActionState(
    inviteAdultAction,
    initialActionState(initial)
  );
  const { key: formKey, ref: formRef } = useActionForm(state);
  return (
    <form
      ref={formRef}
      key={formKey}
      action={action}
      className="max-w-2xl min-w-0 space-y-4 border-t pt-5 @3xl:border-t-0 @3xl:border-l @3xl:pt-0 @3xl:pl-6"
    >
      <h2 className="font-heading text-base font-semibold tracking-[-0.01em]">
        Invite an adult
      </h2>
      <p className="text-sm text-muted-foreground">
        The adult will receive a permission link at their contact email. This step does
        not contact a broker.
      </p>
      <FormFeedback state={state} focusableError />
      <ProfileFields values={state.values} errors={state.fieldErrors} />
      <div className="space-y-1.5">
        <Label htmlFor="relationship">Relationship</Label>
        <select
          id="relationship"
          name="relationship"
          defaultValue={state.values.relationship}
          className="h-11 w-full rounded-md border border-input bg-card px-3 text-sm md:h-9"
          aria-describedby="relationship-hint relationship-error"
        >
          <option value="SPOUSE_OR_PARTNER">Spouse or partner</option>
          <option value="PARENT">Parent</option>
          <option value="ADULT_CHILD">Adult child</option>
          <option value="SIBLING">Sibling</option>
          <option value="OTHER_ADULT">Other adult</option>
        </select>
        <p id="relationship-hint" className="text-sm text-muted-foreground">
          Records your relationship to the adult whose requests you manage.
        </p>
        <FieldError id="relationship-error" message={state.fieldErrors.relationship} />
      </div>
      <div className="flex items-start gap-3">
        <input
          id="adultConfirmed"
          name="adultConfirmed"
          type="checkbox"
          value="true"
          required
          defaultChecked={state.values.adultConfirmed === "true"}
          className="mt-1 size-4 accent-primary"
          aria-describedby="adult-error"
          aria-invalid={Boolean(state.fieldErrors.adultConfirmed)}
        />
        <Label htmlFor="adultConfirmed" className="leading-6">
          {HOUSEHOLD_ADULT_CONFIRMATION}
        </Label>
      </div>
      <FieldError id="adult-error" message={state.fieldErrors.adultConfirmed} />
      <Button disabled={pending}>
        {pending ? "Creating invitation…" : "Save profile and send invitation"}
      </Button>
    </form>
  );
}
export function MemberActions({
  memberId,
  profileId,
  consentId,
  expectedStatus,
  stateKind,
  profileLabel,
}: {
  memberId: string;
  profileId: string;
  consentId: string;
  expectedStatus: string;
  stateKind: HouseholdInvitationUiState;
  profileLabel: string;
}) {
  const [state, action, pending] = useActionState(
    manageMemberAction,
    initialActionState({ memberId })
  );
  const [confirming, setConfirming] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const version = { memberId, profileId, consentId, expectedStatus };
  const verified = stateKind === "VERIFIED";
  return (
    <div className="space-y-2">
      <form action={action} className="flex flex-wrap gap-2">
        {Object.entries(version).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        {!verified && (
          <Button name="intent" value="resend" variant="outline" disabled={pending}>
            {pending ? "Saving…" : "Send new invitation"}
          </Button>
        )}
        {verified || stateKind === "PENDING" ? (
          <Button
            ref={trigger}
            type="button"
            onClick={() => setConfirming(true)}
            aria-haspopup="dialog"
            variant="outline"
            disabled={pending}
          >
            {verified ? "Withdraw permission" : "Cancel invitation"}
          </Button>
        ) : null}
      </form>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        returnFocusRef={trigger}
        title={verified ? "Withdraw permission?" : "Cancel this invitation?"}
        description={`New requests and queued sends for ${profileLabel} will be blocked. Messages already accepted by a provider cannot be recalled.`}
        confirmLabel={verified ? "Withdraw permission" : "Cancel invitation"}
        cancelLabel={verified ? "Keep permission" : "Keep invitation"}
        destructive
        onConfirm={() => {
          const form = new FormData();
          form.set("intent", verified ? "withdraw" : "cancel");
          for (const [name, value] of Object.entries(version)) form.set(name, value);
          startTransition(() => action(form));
        }}
      />
      <FormFeedback state={state} />
    </div>
  );
}
