"use client";
import { startTransition, useActionState, useRef, useState } from "react";
import { useActionForm } from "@/components/common/use-action-form";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { FieldError, FormFeedback } from "@/components/common/form-feedback";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/validation/actionResult";
import { SENSITIVE_EXPORT_NOTICE } from "@/lib/exports/notices";
import { createExportAction, deleteExportAction } from "./actions";

export function ExportForm({ submissionKey }: { submissionKey: string }) {
  const [state, action, pending] = useActionState(
    createExportAction,
    initialActionState({ mode: "MASKED", confirmationAccepted: "false", submissionKey })
  );
  const { key, ref } = useActionForm(state);
  const [mode, setMode] = useState("MASKED");
  const [accepted, setAccepted] = useState(false);
  return (
    <form
      key={key}
      ref={ref}
      action={action}
      aria-busy={pending}
      className="min-w-0 space-y-4"
    >
      {state.values.mode === mode && <FormFeedback state={state} focusableError />}
      <input type="hidden" name="submissionKey" value={state.values.submissionKey} />
      <fieldset
        disabled={pending}
        className="min-w-0 space-y-0"
        aria-describedby="export-choice-help mode-error"
      >
        <legend className="sr-only">Choose what to include</legend>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 border-t py-3 text-sm last-of-type:border-b">
          <input
            type="radio"
            name="mode"
            value="MASKED"
            checked={mode === "MASKED"}
            onChange={() => {
              setMode("MASKED");
              setAccepted(false);
            }}
            className="mt-0.5 size-4 shrink-0 accent-primary"
          />
          <span>
            <span className="font-medium">Masked account export</span>
            <span className="mt-1 block leading-5 text-muted-foreground">
              Includes masked identifiers, consent proof, history and links from findings
              to replies. Omits letters, reply text and the recorded answers.
            </span>
          </span>
        </label>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 border-t py-3 text-sm last-of-type:border-b">
          <input
            type="radio"
            name="mode"
            value="SENSITIVE"
            checked={mode === "SENSITIVE"}
            onChange={() => {
              setMode("SENSITIVE");
              setAccepted(false);
            }}
            className="mt-0.5 size-4 shrink-0 accent-primary"
          />
          <span>
            <span className="font-medium">Sensitive account export</span>
            <span className="mt-1 block leading-5 text-muted-foreground">
              Adds unmasked personal details, letters, replies, correspondence metadata
              and the answers and corrections recorded for access requests.
            </span>
          </span>
        </label>
        <FieldError id="mode-error" message={state.fieldErrors.mode} />
      </fieldset>
      <p id="export-choice-help" className="text-sm leading-6 text-muted-foreground">
        Download original files separately from Evidence. Both exports include private
        links to files that are still available.
      </p>
      {mode === "SENSITIVE" ? (
        <div className="space-y-3 border-y py-4">
          <p id="sensitive-export-notice" className="text-sm leading-6">
            {SENSITIVE_EXPORT_NOTICE}
          </p>
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input
              type="checkbox"
              name="confirmationAccepted"
              checked={accepted}
              onChange={(event) => setAccepted(event.target.checked)}
              disabled={pending}
              className="mt-0.5 size-4 shrink-0 accent-primary"
              aria-describedby="sensitive-export-notice confirmationAccepted-error"
              aria-invalid={Boolean(state.fieldErrors.confirmationAccepted)}
            />
            <span>
              I confirm that I want an export containing unmasked personal data.
            </span>
          </label>
          <FieldError
            id="confirmationAccepted-error"
            message={state.fieldErrors.confirmationAccepted}
          />
        </div>
      ) : null}
      <Button disabled={pending}>{pending ? "Queuing export…" : "Create export"}</Button>
    </form>
  );
}

export function DeleteExportForm({
  id,
  working,
  description,
}: {
  id: string;
  working: boolean;
  description: string;
}) {
  const [state, action, pending] = useActionState(
    deleteExportAction,
    initialActionState({ id })
  );
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = working ? "Cancel and remove" : "Delete copy";
  return (
    <>
      <Button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        size="sm"
        variant="outline"
        onClick={() => setOpen(true)}
        disabled={pending}
      >
        {label}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        returnFocusRef={trigger}
        title={working ? "Cancel and remove this export?" : "Delete this copy?"}
        description={description}
        consequences={[
          working
            ? "Processing stops and any stored file is scheduled for cleanup."
            : "Download access ends now. Cleanup removes the stored file.",
          "The original records and files you have already downloaded are unaffected.",
        ]}
        pending={pending}
        destructive
        keepOpenOnConfirm
        cancelLabel="Keep copy"
        confirmLabel={pending ? "Removing…" : label}
        errorMessage={state.status === "error" ? state.message : null}
        onConfirm={() => {
          const form = new FormData();
          form.set("id", id);
          startTransition(() => action(form));
        }}
      />
    </>
  );
}
