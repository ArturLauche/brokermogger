"use client";

/**
 * Install button for the reviewed catalogue on the instance setup screen.
 *
 * The server action is passed in as a prop (the same pattern as
 * `components/admin/editor-form.tsx`) so this client component stays
 * independent of the app route that provides it. The state shape mirrors the
 * shared contract: the action returns `{ status: "success" | "error";
 * message }`, and `"idle"` exists only as the client's initial state. The
 * action itself is idempotent, so the button stays enabled after success and
 * repeats are safe.
 */
import { useActionState } from "react";
import { CircleCheckIcon, TriangleAlertIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

export type InstallCatalogueState =
  { status: "idle"; message: string } | { status: "success" | "error"; message: string };

export type InstallCatalogueAction = (
  previous: InstallCatalogueState,
  data: FormData
) => Promise<InstallCatalogueState>;

const INITIAL_STATE: InstallCatalogueState = { status: "idle", message: "" };

export function InstallCatalogueForm({ action }: { action: InstallCatalogueAction }) {
  const [state, formAction, pending] = useActionState(action, INITIAL_STATE);
  return (
    <form action={formAction} aria-busy={pending} className="min-w-0 space-y-3">
      <Button
        type="submit"
        disabled={pending}
        data-testid="install-catalogue-button"
        aria-describedby="install-catalogue-feedback"
      >
        Install reviewed catalogue
      </Button>
      <div id="install-catalogue-feedback" className="min-w-0">
        {pending ? (
          <p role="status" className="text-sm text-muted-foreground">
            Installing the reviewed catalogue. This can take a moment; the page updates
            when it finishes.
          </p>
        ) : null}
        {!pending && state.status === "success" ? (
          <p
            role="status"
            className="flex items-start gap-2 rounded-md border border-success/30 bg-success/8 px-3 py-2 text-sm"
          >
            <CircleCheckIcon
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-success"
            />
            <span>{state.message}</span>
          </p>
        ) : null}
        {!pending && state.status === "error" ? (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/8 px-3 py-2 text-sm"
          >
            <TriangleAlertIcon
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-destructive"
            />
            <span>{state.message}</span>
          </p>
        ) : null}
      </div>
    </form>
  );
}
