import { z } from "zod";
import { findSetting } from "@/lib/config/systemSettings";
import { AppError, ValidationError } from "@/lib/core/errors";

export interface SettingRevision {
  value: string;
  updatedAt: string;
  invalid: boolean;
}

export class SettingConflictError extends AppError {
  constructor(readonly revision: SettingRevision) {
    super({
      code: "CONFLICT",
      message:
        "This setting changed in another session. Review the current value before saving again.",
    });
  }
}

export const settingCommandSchema = z.object({
  key: z.string().min(1).max(120),
  value: z.string().max(2000),
  expectedUpdatedAt: z.iso.datetime().or(z.literal("")),
  intent: z.enum(["save", "reset"]),
});

export function parseSettingValue(key: string, value: string) {
  const definition = findSetting(key);
  if (!definition || definition.isSensitive)
    throw new ValidationError("This setting cannot be edited here.");
  const type = typeof definition.defaultValue;
  const raw =
    type === "boolean"
      ? value === "true"
        ? true
        : value === "false"
          ? false
          : value
      : type === "number" && value.trim() !== ""
        ? Number(value)
        : value.trim();
  const parsed = definition.schema.safeParse(raw);
  if (!parsed.success) {
    const schema = definition.schema;
    const message =
      schema instanceof z.ZodNumber &&
      schema.minValue !== null &&
      schema.maxValue !== null
        ? `Enter a whole number from ${schema.minValue} to ${schema.maxValue}.`
        : (parsed.error.issues[0]?.message ?? "Invalid value.");
    throw new ValidationError("Check the setting value.", {
      fieldErrors: { value: message },
    });
  }
  return parsed.data as string | number | boolean;
}
