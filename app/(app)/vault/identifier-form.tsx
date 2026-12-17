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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_IDENTIFIER_VALUE_LENGTH } from "@/lib/profiles/limits";
import { IDENTIFIER_TYPE_LABELS } from "@/lib/requests/labels";
import { initialActionState } from "@/lib/validation/actionResult";
import { saveIdentifierAction, type IdentifierFields } from "./actions";
import { PrivateEditor } from "@/components/profiles/private-editor";
import { revealIdentifierForEditor } from "./editor-actions";

export function IdentifierEditor({ identifierId }: { identifierId: string }) {
  return (
    <PrivateEditor id={identifierId} load={revealIdentifierForEditor}>
      {(values) => <IdentifierForm initial={values} />}
    </PrivateEditor>
  );
}

export function IdentifierForm({
  initial,
  address = false,
}: {
  initial: IdentifierFields;
  address?: boolean;
}) {
  const [state, action, pending] = useActionState(
    saveIdentifierAction,
    initialActionState(initial)
  );
  const { key: formKey, ref: formRef } = useActionForm(state);
  const [type, setType] = useState(state.values.type);
  const editing = Boolean(initial.identifierId);
  return (
    <form
      key={formKey}
      ref={formRef}
      action={action}
      className="max-w-2xl min-w-0 space-y-4"
    >
      <input type="hidden" name="profileId" value={initial.profileId} />
      <input type="hidden" name="identifierId" value={initial.identifierId} />
      {!editing && (
        <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">
          {address ? "Add an address" : "Add an identifier"}
        </h2>
      )}
      <FormFeedback state={state} focusableError />
      <div className="space-y-1.5">
        <Label htmlFor="identifier-type">Type</Label>
        <select
          id="identifier-type"
          name="type"
          value={type}
          onChange={(event) => setType(event.target.value)}
          className="h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm pointer-fine:md:h-9"
          aria-invalid={Boolean(state.fieldErrors.type)}
          aria-describedby="identifier-type-error"
        >
          {Object.entries(IDENTIFIER_TYPE_LABELS)
            .filter(
              ([type]) =>
                editing ||
                (address
                  ? ["POSTAL_ADDRESS", "PREVIOUS_ADDRESS"].includes(type)
                  : !["FULL_NAME", "POSTAL_ADDRESS", "PREVIOUS_ADDRESS"].includes(type))
            )
            .map(([type, label]) => (
              <option key={type} value={type}>
                {label}
              </option>
            ))}
        </select>
        <FieldError id="identifier-type-error" message={state.fieldErrors.type} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="identifier-value">
          {type === "EMAIL"
            ? "Email address"
            : type === "PHONE"
              ? "Phone number"
              : "Value"}{" "}
          (required)
        </Label>
        <Input
          id="identifier-value"
          name="value"
          required
          maxLength={MAX_IDENTIFIER_VALUE_LENGTH}
          inputMode={type === "EMAIL" ? "email" : type === "PHONE" ? "tel" : undefined}
          autoComplete="off"
          autoCapitalize={type === "EMAIL" || type === "PHONE" ? "none" : undefined}
          spellCheck={type === "EMAIL" || type === "PHONE" ? false : undefined}
          defaultValue={state.values.value}
          aria-invalid={Boolean(state.fieldErrors.value)}
          aria-describedby="identifier-value-hint identifier-privacy-hint identifier-value-error"
        />
        <p id="identifier-value-hint" className="text-sm text-muted-foreground">
          {type === "EMAIL" &&
            `${emailIdentifierFormat} Enter one address at a time, such as ${emailIdentifierExample}.`}
          {type === "PHONE" &&
            `${phoneIdentifierFormat} Enter one number at a time, such as ${phoneIdentifierExample}.`}
          {type !== "EMAIL" &&
            type !== "PHONE" &&
            `Enter up to ${MAX_IDENTIFIER_VALUE_LENGTH} characters.`}
          {!editing &&
            (type === "EMAIL" || type === "PHONE") &&
            " To add more, save each one separately."}
        </p>
        <p id="identifier-privacy-hint" className="text-sm text-muted-foreground">
          Identifiers help a broker match records. They are stored encrypted and included
          only when you select them for a request. Do not include dates of birth, identity
          document numbers, financial data or children’s information.
        </p>
        <FieldError id="identifier-value-error" message={state.fieldErrors.value} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="identifier-label">Label (optional)</Label>
        <Input
          id="identifier-label"
          name="label"
          maxLength={80}
          defaultValue={state.values.label}
          aria-invalid={Boolean(state.fieldErrors.label)}
          aria-describedby="identifier-label-hint identifier-label-error"
        />
        <p id="identifier-label-hint" className="text-sm text-muted-foreground">
          A description for your workspace, such as Previous email. Keep the sensitive
          value in the encrypted field above.
        </p>
        <FieldError id="identifier-label-error" message={state.fieldErrors.label} />
      </div>
      <Button disabled={pending}>
        {pending ? "Saving…" : editing ? "Save identifier" : "Add identifier"}
      </Button>
    </form>
  );
}
