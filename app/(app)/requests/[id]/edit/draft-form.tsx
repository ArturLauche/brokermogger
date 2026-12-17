"use client";

import { useActionState } from "react";
import { FieldError, FormFeedback } from "@/components/common/form-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { initialActionState } from "@/lib/validation/actionResult";
import { saveDraftAction, type DraftFields } from "./actions";

export function DraftForm({
  initial,
  locale,
  regenerateOnly,
}: {
  initial: DraftFields;
  locale: string | undefined;
  regenerateOnly: "legacy" | "postal" | null;
}) {
  const [state, action, pending] = useActionState(
    saveDraftAction,
    initialActionState(initial)
  );
  return (
    <form action={action} aria-busy={pending} className="min-w-0 space-y-5">
      <input type="hidden" name="requestId" value={initial.requestId} />
      <input type="hidden" name="previousSnapshotId" value={initial.previousSnapshotId} />
      <FormFeedback state={state} />
      {regenerateOnly ? (
        <p className="text-sm text-muted-foreground">
          {regenerateOnly === "legacy"
            ? "This older draft cannot verify the exact fields used. Regenerate it and check the new letter. Reapply any edits you want to keep."
            : "This postal route uses a reviewed template. Regenerate it with the selected reply contact to prepare a new version."}
        </p>
      ) : (
        <details className="group min-w-0">
          <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-sm font-medium hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Reveal and edit the letter</span>
            <span className="hidden group-open:inline">Hide the letter</span>
            <span className="text-[13px] font-normal text-muted-foreground">
              Contains personal data
            </span>
          </summary>
          <div className="space-y-4 pt-4">
            <div className="space-y-2">
              <Label htmlFor="subject">Subject</Label>
              <Input
                id="subject"
                name="subject"
                lang={locale}
                dir="auto"
                required
                maxLength={200}
                defaultValue={state.values.subject}
                aria-invalid={Boolean(state.fieldErrors.subject)}
                aria-describedby={state.fieldErrors.subject ? "subject-error" : undefined}
              />
              <FieldError id="subject-error" message={state.fieldErrors.subject} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="body">Request letter</Label>
              <Textarea
                id="body"
                name="body"
                lang={locale}
                dir="auto"
                required
                maxLength={100_000}
                rows={14}
                defaultValue={state.values.body}
                className="[field-sizing:fixed] min-h-64 resize-y text-base leading-7"
                aria-invalid={Boolean(state.fieldErrors.body)}
                aria-describedby={
                  state.fieldErrors.body ? "body-hint body-error" : "body-hint"
                }
              />
              <p id="body-hint" className="text-sm text-muted-foreground">
                Use plain text. Include only what the broker needs to find your record.
                You will review the new version before approving it.
              </p>
              <FieldError id="body-error" message={state.fieldErrors.body} />
            </div>
            <Button name="intent" value="save" disabled={pending}>
              {pending ? "Saving…" : "Save and review"}
            </Button>
          </div>
        </details>
      )}
      <section className="space-y-3 border-t pt-4" aria-labelledby="regenerate-title">
        <h2 id="regenerate-title" className="font-heading text-base font-semibold">
          Use current profile details
        </h2>
        <p
          id="regenerate-hint"
          className="max-w-prose text-sm leading-6 text-muted-foreground"
        >
          Regenerating creates a letter from your current profile, broker details and
          template. It discards unsaved edits. Earlier saved versions stay in the request
          history.
        </p>
        <Button
          name="intent"
          value="regenerate"
          variant={regenerateOnly ? "default" : "outline"}
          disabled={pending}
          formNoValidate
          aria-describedby="regenerate-hint"
        >
          {pending && regenerateOnly ? "Preparing…" : "Regenerate from profile"}
        </Button>
      </section>
    </form>
  );
}
