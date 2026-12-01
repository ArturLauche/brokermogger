import type { ActionState } from "@/lib/validation/actionResult";

export function FormFeedback<T extends Record<string, string>>({
  state,
}: {
  state: ActionState<T>;
}) {
  if (state.status === "idle") return null;
  return (
    <p
      role={state.status === "error" ? "alert" : "status"}
      className={
        state.status === "error"
          ? "rounded-md border border-destructive/30 bg-destructive/8 px-3 py-2 text-sm text-destructive"
          : "rounded-md border border-success/30 bg-success/8 px-3 py-2 text-sm text-foreground"
      }
    >
      {state.message}
    </p>
  );
}

export function FieldError({
  id,
  message,
}: {
  id: string;
  message?: string | undefined;
}) {
  return (
    <p id={id} hidden={!message} className="text-sm text-destructive">
      {message}
    </p>
  );
}
