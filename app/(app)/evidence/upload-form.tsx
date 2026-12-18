"use client";

import { useActionState, useState, useTransition } from "react";
import { FieldError, FormFeedback } from "@/components/common/form-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialActionState } from "@/lib/validation/actionResult";
import { uploadEvidenceAction, type EvidenceUploadFields } from "./actions";

export function EvidenceUploadForm({
  requestId,
  requests,
  profileName,
  dailyUploadLimit,
}: {
  profileName: string;
  requestId: string;
  requests: { id: string; label: string }[];
  dailyUploadLimit: number;
}) {
  const [state, action, pending] = useActionState(
    uploadEvidenceAction,
    initialActionState<EvidenceUploadFields>({
      kind: "SCREENSHOT",
      requestId,
      identityConsent: "false",
      file: "",
    })
  );
  const [, startTransition] = useTransition();
  const [kind, setKind] = useState(state.values.kind);
  const [targetId, setTargetId] = useState(state.values.requestId);
  const target = requests.find((request) => request.id === targetId);
  const identity = kind === "IDENTITY_DOCUMENT";
  return (
    <form
      action={action}
      aria-busy={pending}
      className="min-w-0 space-y-4 border-t pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-7"
      onSubmit={(event) => {
        // Keep the selected file and other controls intact when validation fails.
        // Native action submission would reset an uncontrolled file input.
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(() => action(form));
      }}
    >
      <FormFeedback state={state} />
      <div className="grid gap-4">
        <div className="space-y-2">
          <Label htmlFor="kind">Kind</Label>
          <select
            id="kind"
            name="kind"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
            disabled={pending}
            aria-invalid={Boolean(state.fieldErrors.kind)}
            aria-describedby="kind-hint kind-error"
            className="h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm md:h-9"
          >
            <option value="SCREENSHOT">Screenshot</option>
            <option value="BROKER_RESPONSE">Broker response</option>
            <option value="IDENTITY_DOCUMENT">Identity document</option>
            <option value="OTHER">Other</option>
          </select>
          <p id="kind-hint" className="text-sm leading-6 text-muted-foreground">
            Used to organize your evidence. Files are never submitted automatically.
          </p>
          <FieldError id="kind-error" message={state.fieldErrors.kind} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="requestId">
            {identity ? "Request (required)" : "Request (optional)"}
          </Label>
          <select
            id="requestId"
            name="requestId"
            value={targetId}
            onChange={(event) => setTargetId(event.target.value)}
            disabled={pending}
            required={identity}
            aria-invalid={Boolean(state.fieldErrors.requestId)}
            aria-describedby="requestId-hint requestId-error"
            className="h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm md:h-9"
          >
            <option value="">No linked request</option>
            {requests.map((request) => (
              <option key={request.id} value={request.id}>
                {request.label}
              </option>
            ))}
          </select>
          <p
            id="requestId-hint"
            aria-live="polite"
            className="text-sm leading-5 [overflow-wrap:anywhere] text-muted-foreground"
          >
            {target
              ? `${profileName} · ${target.label}`
              : identity
                ? "Select the request where you recorded the broker’s verification request."
                : "Choose the request this file supports, or keep it in your account without a link."}
          </p>
          <FieldError id="requestId-error" message={state.fieldErrors.requestId} />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="file">File</Label>
        <Input
          id="file"
          name="file"
          type="file"
          required
          accept="image/png,image/jpeg,application/pdf"
          disabled={pending}
          aria-invalid={Boolean(state.fieldErrors.file)}
          aria-describedby="file-hint file-error"
        />
        <p id="file-hint" className="text-sm leading-6 text-muted-foreground">
          A screenshot or reply can document what happened. PNG, JPEG, or PDF, up to 8 MB.
          Remove unrelated personal details before uploading. Fair use allows up to{" "}
          {dailyUploadLimit} uploads per day on this account; generated reports and
          exports do not count.
        </p>
        <FieldError id="file-error" message={state.fieldErrors.file} />
      </div>
      {identity ? (
        <fieldset className="border-y py-3">
          <legend className="pr-2 text-sm font-medium">
            Optional identity documents
          </legend>
          <div className="space-y-4 py-3">
            <p className="text-sm leading-6 text-muted-foreground">
              Only store one after the broker has requested identity proof and you have
              recorded that reply. Redact unrelated details. Storage is encrypted and
              temporary. Expiry follows this instance’s policy. You can decline
              verification instead.
            </p>
            <label className="flex min-h-11 items-start gap-3 text-sm leading-6">
              <input
                type="checkbox"
                name="identityConsent"
                required
                disabled={pending}
                aria-describedby="identityConsent-error"
                aria-invalid={Boolean(state.fieldErrors.identityConsent)}
                className="mt-1.5 size-4 shrink-0"
              />
              <span>
                I consent to temporary encrypted storage of this optional identity
                document after a recorded broker verification request. I will handle any
                external submission myself.
              </span>
            </label>
          </div>
          <FieldError
            id="identityConsent-error"
            message={state.fieldErrors.identityConsent}
          />
        </fieldset>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Storing file…" : "Store file"}
      </Button>
    </form>
  );
}
