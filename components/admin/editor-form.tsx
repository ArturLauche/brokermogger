"use client";

import { Fragment, useActionState, useId, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { FieldError, FormFeedback } from "@/components/common/form-feedback";
import { useActionForm } from "@/components/common/use-action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { type ActionState, initialActionState } from "@/lib/validation/actionResult";

export type EditorValues = Record<string, string>;
export interface EditorField {
  name: string;
  label: string;
  section?: string;
  /** Name of the language input for text written by the operator. */
  languageField?: string;
  kind?: "text" | "number" | "date" | "textarea" | "select" | "checkboxes" | "radio";
  description?: string;
  required?: boolean;
  maxLength?: number;
  rows?: number;
  options?: { value: string; label: string }[];
}

/** Small, native-control editor shared by public catalogue and instance configuration. */
export function EditorForm({
  action,
  initialValues,
  fields,
  submitLabel = "Save changes",
  allowReset = false,
  confirmation,
  sectionHeadingLevel = 2,
}: {
  action: (
    state: ActionState<EditorValues>,
    data: FormData
  ) => Promise<ActionState<EditorValues>>;
  initialValues: EditorValues;
  fields: EditorField[];
  submitLabel?: string;
  allowReset?: boolean;
  confirmation?: { title: string; description: string; reviewFields?: string[] };
  sectionHeadingLevel?: 2 | 3;
}) {
  const prefix = useId();
  const [values, setValues] = useState(initialValues);
  const [state, submit, pending] = useActionState(
    action,
    initialActionState(initialValues)
  );
  const { ref } = useActionForm(state);
  const sections = fields.filter((field) => field.section);
  const visible = new Set(fields.map((field) => field.name));
  function renderField(field: EditorField) {
    const id = `${prefix}-${field.name}`;
    const error =
      state.fieldErrors[field.name] ??
      Object.entries(state.fieldErrors).find(([key]) =>
        key.startsWith(`${field.name}.`)
      )?.[1];
    if (field.kind === "checkboxes" || field.kind === "radio") {
      const radio = field.kind === "radio";
      const selected = (values[field.name] ?? "").split(",").filter(Boolean);
      return (
        <fieldset
          key={field.name}
          tabIndex={error ? -1 : undefined}
          className="col-span-full min-w-0 space-y-2 rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
          aria-describedby={`${id}-help ${id}-error`}
          aria-invalid={!!error}
        >
          <legend className="text-sm font-medium">{field.label}</legend>
          <p
            id={`${id}-help`}
            className="text-sm text-muted-foreground"
            hidden={!field.description}
          >
            {field.description}
          </p>
          {radio ? null : (
            <input type="hidden" name={field.name} value={selected.join(",")} />
          )}
          <div
            className={
              field.options?.length === 1
                ? "grid"
                : "grid gap-x-5 gap-y-1 @md:grid-cols-2"
            }
          >
            {field.options?.map((option) => (
              <label
                key={option.value}
                className={
                  radio
                    ? "flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm has-checked:border-foreground has-checked:bg-muted"
                    : "flex min-h-11 cursor-pointer items-center gap-2 text-sm pointer-fine:min-h-8"
                }
              >
                <input
                  type={radio ? "radio" : "checkbox"}
                  name={radio ? field.name : undefined}
                  value={option.value}
                  disabled={pending}
                  checked={selected.includes(option.value)}
                  onChange={(event) =>
                    setValues((current) => {
                      if (radio) return { ...current, [field.name]: option.value };
                      const prev = (current[field.name] ?? "").split(",").filter(Boolean);
                      const next = event.target.checked
                        ? prev.includes(option.value)
                          ? prev
                          : [...prev, option.value]
                        : prev.filter((v) => v !== option.value);
                      return {
                        ...current,
                        [field.name]: next.join(","),
                      };
                    })
                  }
                  className="size-4 shrink-0 accent-primary"
                />
                {option.label}
              </label>
            ))}
          </div>
          <FieldError id={`${id}-error`} message={error} />
        </fieldset>
      );
    }
    const props = {
      id,
      name: field.name,
      lang: field.languageField
        ? values[field.languageField]?.trim() || undefined
        : undefined,
      dir: field.languageField ? "auto" : undefined,
      value: values[field.name] ?? "",
      required: field.required,
      disabled: pending,
      "aria-invalid": !!error,
      "aria-describedby": `${id}-help ${id}-error`,
      onChange: (
        event: React.ChangeEvent<
          HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
        >
      ) => setValues((current) => ({ ...current, [field.name]: event.target.value })),
    };
    return (
      <div
        key={field.name}
        className={
          field.kind === "textarea" || fields.length === 1
            ? "col-span-full min-w-0 space-y-1.5"
            : "flex min-w-0 flex-col gap-1.5"
        }
      >
        <Label htmlFor={id}>{field.label}</Label>
        <p
          id={`${id}-help`}
          className="text-xs leading-5 text-muted-foreground"
          hidden={!field.description}
        >
          {field.description}
        </p>
        {field.kind === "select" ? (
          <select
            {...props}
            className="mt-auto h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 text-base transition-[border-color,box-shadow] duration-150 outline-none hover:border-foreground/45 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid md:text-sm pointer-fine:md:h-9"
          >
            {field.options?.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : field.kind === "textarea" ? (
          <Textarea {...props} maxLength={field.maxLength} rows={field.rows ?? 4} />
        ) : (
          <Input
            {...props}
            type={field.kind ?? "text"}
            maxLength={field.maxLength}
            className="mt-auto min-w-0"
          />
        )}
        <FieldError id={`${id}-error`} message={error} />
      </div>
    );
  }
  return (
    <form
      ref={ref}
      action={submit}
      className="@container min-w-0 space-y-4 [overflow-wrap:anywhere]"
      aria-busy={pending}
    >
      {Object.entries(values)
        .filter(([key]) => !visible.has(key))
        .map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
      {sections.length > 3 ? (
        <nav
          aria-label="Form sections"
          className="flex flex-wrap gap-x-4 border-y py-1 text-[13px]"
        >
          {sections.map((field) => (
            <a
              key={field.name}
              className="inline-flex min-h-11 items-center underline underline-offset-4 pointer-fine:min-h-8"
              href={`#${prefix}-section-${field.name}`}
            >
              {field.section}
            </a>
          ))}
        </nav>
      ) : null}
      <FormFeedback state={state} focusableError />
      <div className="grid min-w-0 gap-x-5 gap-y-4 @2xl:grid-cols-2">
        {fields.map((field) => (
          <Fragment key={field.name}>
            {field.section ? (
              sectionHeadingLevel === 2 ? (
                <h2
                  id={`${prefix}-section-${field.name}`}
                  tabIndex={-1}
                  className="col-span-full mt-2 scroll-mt-24 border-t border-border pt-4 font-heading text-base font-semibold tracking-[-0.01em]"
                >
                  {field.section}
                </h2>
              ) : (
                <h3
                  id={`${prefix}-section-${field.name}`}
                  tabIndex={-1}
                  className="col-span-full mt-2 scroll-mt-24 border-t border-border pt-4 font-heading text-[15px] font-semibold tracking-[-0.01em]"
                >
                  {field.section}
                </h3>
              )
            ) : null}
            {renderField(field)}
          </Fragment>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        {confirmation ? (
          <ConfirmEditorAction
            title={confirmation.title}
            description={confirmation.description}
            consequences={fields
              .filter((field) => confirmation.reviewFields?.includes(field.name))
              .map((field) => field.label + " · " + values[field.name])}
            label={submitLabel}
            pending={pending}
          />
        ) : (
          <Button type="submit" name="intent" value="save" disabled={pending}>
            {pending ? "Saving…" : submitLabel}
          </Button>
        )}
        {allowReset ? (
          <Button
            type="submit"
            name="intent"
            value="reset"
            variant="outline"
            disabled={pending}
            formNoValidate
          >
            Use default
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function ConfirmEditorAction({
  label,
  title,
  description,
  consequences,
  pending,
}: {
  label: string;
  title: string;
  description: string;
  consequences: string[];
  pending: boolean;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={trigger}
        type="button"
        variant="outline"
        aria-haspopup="dialog"
        disabled={pending}
        onClick={() => {
          if (trigger.current?.form?.reportValidity()) setOpen(true);
        }}
      >
        {pending ? "Saving…" : label}
      </Button>
      <ConfirmDialog
        title={title}
        description={description}
        consequences={consequences}
        open={open}
        onOpenChange={setOpen}
        returnFocusRef={trigger}
        confirmLabel={label}
        destructive
        onConfirm={() => trigger.current?.form?.requestSubmit()}
      />
    </>
  );
}
