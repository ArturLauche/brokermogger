"use client";

import {
  useActionState,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { FieldError, FormFeedback } from "@/components/common/form-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { listAdminSettings } from "@/lib/db/repositories/adminSettings";
import { initialActionState } from "@/lib/validation/actionResult";
import { updateSettingAction, type SettingActionState } from "./actions";
import {
  BrokerSendingStatus,
  describeBrokerSending,
  type SendingDeployment,
} from "./broker-sending";
import type { SettingField } from "./setting-fields";

type Setting = Awaited<ReturnType<typeof listAdminSettings>>[number];

function formatValue(value: string, type: Setting["type"], unit: SettingField["unit"]) {
  if (type === "boolean") return value === "true" ? "Enabled" : "Disabled";
  if (unit) return `${value} ${value === "1" ? unit.slice(0, -1) : unit}`;
  return value || "Empty";
}

export function SettingForm({
  setting,
  field,
  deadlineWindow,
  throttleDisabled = false,
  deployment,
  prerequisites,
}: {
  setting: Setting;
  field: SettingField;
  deadlineWindow?: number | null;
  throttleDisabled?: boolean;
  deployment?: SendingDeployment;
  prerequisites?: ReactNode;
}) {
  const [state, submit, pending] = useActionState(updateSettingAction, {
    ...initialActionState({ value: setting.value }),
    revision: {
      value: setting.value,
      updatedAt: setting.updatedAt,
      invalid: setting.invalid,
    },
  });
  const submitter = useRef<HTMLButtonElement>(null);
  const approved = useRef(false);
  const [review, setReview] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
  }>();
  const [edit, setEdit] = useState<{ state: SettingActionState; value: string }>();
  const edited = edit?.state === state;
  const draft = edited ? edit.value : state.values.value;
  const error = pending || edited ? undefined : state.fieldErrors.value;
  const { revision } = state;
  const id = setting.key;
  const saved = formatValue(revision.value, setting.type, field.unit);
  const isCapped =
    typeof deadlineWindow === "number" && Number(revision.value) > deadlineWindow;
  const effective = isCapped
    ? formatValue(String(deadlineWindow), setting.type, field.unit)
    : saved;
  const brokerStatus = deployment
    ? describeBrokerSending(deployment, revision.value)
    : null;
  const feedback = [
    state.message,
    brokerStatus && `${brokerStatus.title}. ${brokerStatus.reason}`,
    isCapped && `The recurring scan still uses ${effective}.`,
    deadlineWindow === null && "The effective warning window is unavailable.",
    throttleDisabled && "Delivery throttling is still off in the deployment.",
  ]
    .filter(Boolean)
    .join(" ");
  const control = {
    id: `${id}-value`,
    name: "value",
    value: draft,
    "aria-invalid": !!error,
    "aria-describedby": `${id}-description ${id}-values ${id}-error`,
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      if (!pending) setEdit({ state, value: event.target.value });
    },
  };
  return (
    <>
      {brokerStatus && <BrokerSendingStatus status={brokerStatus} />}
      <form
        id={id}
        action={submit}
        noValidate
        // The action result sets the controlled value, including after Use default.
        // The native reset would restore the select's value from the first render.
        onReset={(event) => event.preventDefault()}
        onSubmit={(event) => {
          if (pending) {
            event.preventDefault();
            return;
          }
          if (approved.current) return;
          const trigger = (event.nativeEvent as SubmitEvent).submitter;
          if (!(trigger instanceof HTMLButtonElement)) return;
          const next = trigger.value === "reset" ? setting.defaultValue : draft;
          const shorten =
            setting.category === "retention" &&
            Number(next) > 0 &&
            Number(next) < Number(revision.value);
          const enable = deployment && next === "true" && revision.value !== "true";
          if (!shorten && !enable) return;
          event.preventDefault();
          submitter.current = trigger;
          setReview(
            shorten
              ? {
                  title: "Shorten retention?",
                  description:
                    field.label +
                    " will change from " +
                    saved +
                    " to " +
                    formatValue(next, setting.type, field.unit) +
                    (setting.key === "retention.temporary_id_file_days"
                      ? ". This sets the expiry for new uploads. Existing files keep their recorded expiry dates."
                      : ". The next cleanup can permanently remove existing records that fall outside this window."),
                  confirmLabel: "Shorten retention",
                }
              : {
                  title: "Enable the admin sending switch?",
                  description:
                    "This setting applies to all accounts. " +
                    (deployment && describeBrokerSending(deployment, "true").enabled
                      ? "The worker can deliver eligible email that users have already approved."
                      : "Broker email stays off until deployment requirements are met. The saved switch will then apply."),
                  confirmLabel: "Enable switch",
                }
          );
        }}
        className="grid min-w-0 scroll-mt-24 gap-3 py-4 [overflow-wrap:anywhere] sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] sm:gap-x-6"
      >
        <input type="hidden" name="key" value={setting.key} />
        <input type="hidden" name="expectedUpdatedAt" value={revision.updatedAt} />
        <div className="space-y-1">
          {setting.type === "boolean" ? (
            <p id={`${id}-label`} className="text-sm font-medium">
              {field.label}
            </p>
          ) : (
            <Label id={`${id}-label`} htmlFor={control.id}>
              {field.label}
            </Label>
          )}
          <p id={`${id}-description`} className="text-sm text-muted-foreground">
            {field.description ?? setting.description}
          </p>
          <p id={`${id}-values`} className="text-sm text-muted-foreground">
            Default{" "}
            <span className="font-medium text-foreground">
              {formatValue(setting.defaultValue, setting.type, field.unit)}
            </span>
            {" · "}
            {deployment ? "Saved" : "Effective"}{" "}
            <span className="font-medium text-foreground">
              {throttleDisabled
                ? "Off"
                : deadlineWindow === null
                  ? "Unavailable"
                  : effective}
            </span>
          </p>
          {throttleDisabled && (
            <p className="text-sm text-muted-foreground">Saved {saved}.</p>
          )}
          {isCapped && (
            <p className="text-sm text-muted-foreground">
              Saved {saved}. The recurring scan is capped at {effective}.
            </p>
          )}
          {revision.invalid && (
            <p role="alert" className="text-sm text-destructive">
              The stored value is invalid. The default is in use. Save a valid value or
              restore the default.
            </p>
          )}
        </div>
        <div className="min-w-0">
          {setting.type === "boolean" ? (
            <div
              role="radiogroup"
              aria-labelledby={`${id}-label`}
              className="flex flex-wrap gap-1"
            >
              {["false", "true"].map((value) => (
                <label
                  key={value}
                  className="flex min-h-11 flex-1 items-center gap-2 rounded-md border px-2.5 text-sm has-checked:border-foreground/60 has-checked:bg-muted pointer-fine:md:min-h-9"
                >
                  <input
                    {...control}
                    type="radio"
                    id={control.id + "-" + value}
                    value={value}
                    className="size-4 accent-foreground"
                    aria-disabled={pending}
                    checked={draft === value}
                  />
                  {value === "true" ? "Enabled" : "Disabled"}
                </label>
              ))}
            </div>
          ) : (
            <Input
              {...control}
              inputMode={setting.type === "number" ? "numeric" : undefined}
              readOnly={pending}
            />
          )}
          <div aria-live="assertive" className={error ? "mt-2" : undefined}>
            <FieldError id={`${id}-error`} message={error} />
          </div>
          {draft !== revision.value && !error && !pending && (
            <p className="mt-1 text-xs font-medium text-muted-foreground">
              Unsaved change
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              type="submit"
              name="intent"
              value="save"
              aria-disabled={pending}
              aria-describedby={`${id}-label`}
            >
              Save changes
            </Button>
            <Button
              type="submit"
              name="intent"
              value="reset"
              variant="outline"
              aria-disabled={pending}
              aria-describedby={`${id}-label`}
            >
              Use default
            </Button>
          </div>
          <div role="status" aria-atomic="true">
            {pending && <p className="mt-2 text-sm text-muted-foreground">Saving…</p>}
            {!pending && !edited && state.status === "success" && (
              <p className="mt-2 rounded-md border border-success/30 bg-success/8 px-3 py-2 text-sm">
                {feedback}
              </p>
            )}
          </div>
          {!pending && state.status === "error" && !state.fieldErrors.value && (
            <div className="mt-2">
              <FormFeedback state={state} />
            </div>
          )}
        </div>
      </form>
      {review && (
        <ConfirmDialog
          {...review}
          open
          destructive
          onOpenChange={(open) => {
            if (!open) setReview(undefined);
          }}
          returnFocusRef={submitter}
          onConfirm={() => {
            const button = submitter.current;
            if (!button?.form) return;
            // Re-submit with the original save/reset intent and revision guard.
            approved.current = true;
            try {
              button.form.requestSubmit(button);
            } finally {
              approved.current = false;
            }
          }}
        />
      )}
      {prerequisites}
    </>
  );
}
