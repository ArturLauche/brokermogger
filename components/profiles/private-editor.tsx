"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { EyeIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export type EditorState<T> = { values: T } | { failed: true } | null;

/** Keep private inputs out of the initial page and prefetch. Hiding an open editor preserves unsaved input. */
export function PrivateEditor<T>({
  id,
  load,
  label = "Reveal to edit",
  children,
}: {
  id: string;
  load: (previous: EditorState<T>, data: FormData) => Promise<EditorState<T>>;
  label?: string;
  children: (values: T) => ReactNode;
}) {
  const [state, submit, pending] = useActionState(load, null);
  const toggle = useRef<HTMLElement>(null);
  useEffect(() => {
    if (state && "values" in state) toggle.current?.focus();
  }, [state]);
  if (state && "values" in state)
    return (
      <details open className="group/editor min-w-0">
        <summary
          ref={toggle}
          className="mb-4 w-fit cursor-pointer py-3 text-sm font-medium underline underline-offset-4"
        >
          <span className="group-open/editor:hidden">Show the editor</span>
          <span className="hidden group-open/editor:inline">Hide the editor</span>
        </summary>
        {children(state.values)}
      </details>
    );
  return (
    <form action={submit} className="min-w-0 space-y-3" aria-busy={pending}>
      <input type="hidden" name="id" value={id} />
      <p className="max-w-prose text-sm leading-6 text-muted-foreground" id="reveal-hint">
        Only reveal personal details where you can read them privately. This action is
        recorded in the audit log.
      </p>
      {state ? (
        <p role="alert" className="text-sm text-destructive">
          Unable to load these details. Check your access and try again.
        </p>
      ) : null}
      <Button type="submit" disabled={pending} aria-describedby="reveal-hint">
        <EyeIcon aria-hidden="true" />
        {pending ? "Loading details…" : label}
      </Button>
    </form>
  );
}
