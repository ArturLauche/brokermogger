"use client";
import { useActionState } from "react";
import { FormFeedback } from "@/components/common/form-feedback";
import { useActionForm } from "@/components/common/use-action-form";
import { ProfileFields } from "@/components/profiles/profile-fields";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/validation/actionResult";
import { saveProfileAction, type EditProfileFields } from "./actions";
import { PrivateEditor } from "@/components/profiles/private-editor";
import { revealProfileForEditor } from "../../../editor-actions";

export function ProfileEditor({
  profileId,
  ...settings
}: {
  profileId: string;
  household: boolean;
  maskedSignInEmail?: string | undefined;
}) {
  return (
    <PrivateEditor id={profileId} load={revealProfileForEditor}>
      {(values) => <EditProfileForm initial={values} {...settings} />}
    </PrivateEditor>
  );
}

function EditProfileForm({
  initial,
  household,
  maskedSignInEmail,
}: {
  initial: EditProfileFields;
  household: boolean;
  maskedSignInEmail?: string | undefined;
}) {
  const [state, action, pending] = useActionState(
    saveProfileAction,
    initialActionState(initial)
  );
  const { key: formKey, ref: formRef } = useActionForm(state);
  return (
    <form key={formKey} ref={formRef} action={action} className="space-y-5">
      <input name="profileId" type="hidden" value={initial.profileId} />
      <FormFeedback state={state} focusableError />
      <ProfileFields
        values={state.values}
        errors={state.fieldErrors}
        maskedSignInEmail={maskedSignInEmail}
      />
      <p className="border-t pt-4 text-sm text-muted-foreground">
        Changes to matching details require affected drafts to be regenerated and approved
        again.
        {household
          ? " Changing this adult’s name, contact address or residence also requires a new consent invitation."
          : ""}
      </p>
      <Button disabled={pending}>{pending ? "Saving…" : "Save profile"}</Button>
    </form>
  );
}
