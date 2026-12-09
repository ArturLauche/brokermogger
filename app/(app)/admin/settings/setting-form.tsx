"use client";

import { useActionState, useState, type ChangeEvent, type ReactNode } from "react";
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
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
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
          if (pending) event.preventDefault();
        }}
        className="grid min-w-0 scroll-mt-24 gap-3 py-4 [overflow-wrap:anywhere] sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] sm:gap-x-6"
      >
        <input type="hidden" name="key" value={setting.key} />
        <input type="hidden" name="expectedUpdatedAt" value={revision.updatedAt} />
        <div className="space-y-1">
          <Label id={`${id}-label`} htmlFor={control.id}>
            {field.label}
          </Label>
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
            <select
              {...control}
              aria-disabled={pending}
              className="h-11 w-full rounded-md border border-input bg-card px-3 text-base outline-none hover:border-foreground/45 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid md:text-sm pointer-fine:md:h-9"
            >
              <option value="false">Disabled</option>
              <option value="true">Enabled</option>
            </select>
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
      {prerequisites}
    </>
  );
}
