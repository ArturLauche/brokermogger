"use client";

import { useActionState, useId } from "react";

import type {
  GermanyCataloguePackId,
  GermanyPackActionState,
  GermanyPackResultSummary,
} from "@/lib/catalogue/packs/germanyResult";
import { Button } from "@/components/ui/button";

export type GermanyPackInstallAction = (
  previous: GermanyPackActionState,
  data: FormData
) => Promise<GermanyPackActionState>;

const INITIAL_STATE: GermanyPackActionState = {
  status: "idle",
  message: "",
  result: null,
};

const PACK_LABELS: Record<GermanyCataloguePackId, string> = {
  germany: "Germany postal suppression",
  "germany-postal-rights": "Germany postal access and erasure",
};

const OUTCOME_LABELS = {
  create: "create",
  preserve: "preserve",
  blocked: "blocked",
} as const;

export function GermanyPackInstallForm({
  pack,
  action,
}: {
  pack: GermanyCataloguePackId;
  action: GermanyPackInstallAction;
}) {
  const [state, formAction, pending] = useActionState(action, INITIAL_STATE);
  const feedbackId = useId();
  const label = PACK_LABELS[pack];
  const result = state.result;
  const applyPreview = state.status === "preview" ? result?.preview : null;

  return (
    <section
      aria-label={`${label} catalogue installation`}
      className="space-y-3 rounded-lg border bg-card p-4"
    >
      <div className="space-y-1">
        <h3 className="font-medium">{label}</h3>
        <p className="text-sm text-muted-foreground">
          Preview the reviewed changes on this instance before applying them. Existing
          local records marked as preserved are not overwritten.
        </p>
      </div>
      <form action={formAction} className="flex flex-wrap gap-2">
        <input type="hidden" name="pack" value={pack} />
        <input type="hidden" name="intent" value="preview" />
        <Button type="submit" disabled={pending} aria-describedby={feedbackId}>
          Preview changes
        </Button>
      </form>
      {applyPreview ? (
        <form action={formAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="pack" value={pack} />
          <input type="hidden" name="intent" value="apply" />
          <input type="hidden" name="preview" value={applyPreview} />
          <Button type="submit" disabled={pending} aria-describedby={feedbackId}>
            Apply previewed changes
          </Button>
        </form>
      ) : null}
      <div id={feedbackId} className="min-w-0 space-y-2 text-sm">
        {pending ? (
          <p role="status" className="text-muted-foreground">
            Checking the current catalogue target. No broker request is being sent.
          </p>
        ) : null}
        {!pending && state.message ? (
          <p
            role={state.status === "error" ? "alert" : "status"}
            className={state.status === "error" ? "text-destructive" : undefined}
          >
            {state.message}
          </p>
        ) : null}
        {result ? <ResultSummary result={result} /> : null}
      </div>
    </section>
  );
}

function ResultSummary({ result }: { result: GermanyPackResultSummary }) {
  const hasRows =
    result.create.length > 0 || result.preserve.length > 0 || result.templates.length > 0;
  return (
    <div className="space-y-2 rounded-md bg-muted/50 p-3 text-xs leading-5">
      {result.target ? (
        <p>
          Target: <code>{result.target}</code>
        </p>
      ) : null}
      {result.backfill ? (
        <p role="status">
          {result.backfill.status === "complete" ? (
            "Route and coverage records are present. Check availability separately."
          ) : (
            <>
              Route or coverage backfill pending for {result.backfill.missing.join(", ")}.
              After import, preview all catalogue changes on this instance with{" "}
              <code className="break-words">{result.backfill.previewCommand}</code>.
              Review any warnings before applying the backfill separately.
            </>
          )}
        </p>
      ) : null}
      {result.preview ? (
        <p>
          Preview: <code>{result.preview.slice(0, 12)}…</code>
        </p>
      ) : null}
      {result.reason ? <p>{result.reason}</p> : null}
      {hasRows ? (
        <ul className="list-disc space-y-1 pl-5">
          {result.create.map((slug) => (
            <li key={`create-${slug}`}>Create inactive broker: {slug}</li>
          ))}
          {result.preserve.map((slug) => (
            <li key={`preserve-${slug}`}>Preserve existing broker record: {slug}</li>
          ))}
          {result.templates.map((template) => (
            <li key={`${template.outcome}-${template.key}`}>
              Template {OUTCOME_LABELS[template.outcome]}: {template.key}
              {template.reason ? ` — ${template.reason}` : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p>No catalogue changes were reported.</p>
      )}
    </div>
  );
}
