import {
  ALL_SETTINGS,
  findSetting,
  type SettingDefinition,
} from "@/lib/config/systemSettings";
import {
  parseSettingValue,
  SettingConflictError,
  settingCommandSchema,
  type SettingRevision,
} from "@/lib/admin/settingCommands";
import { ValidationError } from "@/lib/core/errors";
import { prisma } from "@/lib/db/client";
import { RECURRING_DEADLINE_WATCH } from "@/lib/jobs/recurring";
import { JOB_PAYLOAD_SCHEMAS } from "@/lib/jobs/payloads";
import type { ActorContext } from "@/lib/permissions/actor";
import { requirePermission } from "@/lib/permissions/policy";
import { parseWithSchema } from "@/lib/validation/form";
import { lockAuthorizedAccount } from "./access";
import { recordAuditOrThrow } from "@/lib/audit/service";
import { appendAuditLogInTransaction } from "./audit";

function settingRevision(
  definition: SettingDefinition<unknown>,
  row?: { valueJson: unknown; updatedAt: Date }
): SettingRevision {
  const parsed = definition.schema.safeParse(row?.valueJson);
  return {
    value: String(parsed.success ? parsed.data : definition.defaultValue),
    updatedAt: row?.updatedAt.toISOString() ?? "",
    invalid: !!row && !parsed.success,
  };
}

export async function listAdminSettings(actor: ActorContext) {
  requirePermission(actor, "admin:settings:read");
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: ALL_SETTINGS.filter((s) => !s.isSensitive).map((s) => s.key) } },
    select: { key: true, valueJson: true, updatedAt: true, isSensitive: true },
  });
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return ALL_SETTINGS.filter((s) => !s.isSensitive && !byKey.get(s.key)?.isSensitive).map(
    (definition) => {
      return {
        key: definition.key,
        category: definition.category,
        description: definition.description,
        type: typeof definition.defaultValue,
        defaultValue: String(definition.defaultValue),
        ...settingRevision(definition, byKey.get(definition.key)),
      };
    }
  );
}

export async function getAdminDeadlineWatchWindow(actor: ActorContext) {
  requirePermission(actor, "admin:settings:read");
  const job = await prisma.backgroundJob.findUnique({
    where: {
      idempotencyKey: RECURRING_DEADLINE_WATCH.idempotencyKey,
      type: "DEADLINE_WATCH",
    },
    select: { payloadJson: true },
  });
  if (!job) return RECURRING_DEADLINE_WATCH.windowDays;
  const payload = JOB_PAYLOAD_SCHEMAS.DEADLINE_WATCH.safeParse(job.payloadJson);
  return payload.success ? payload.data.windowDays : null;
}

export async function saveAdminSetting(actor: ActorContext, raw: unknown) {
  requirePermission(actor, "admin:settings:manage");
  const command = parseWithSchema(settingCommandSchema, raw);
  const definition = findSetting(command.key);
  if (!definition || definition.isSensitive)
    throw new ValidationError("This setting cannot be edited here.");
  const value =
    command.intent === "reset"
      ? (definition.defaultValue as string | number | boolean)
      : parseSettingValue(command.key, command.value);
  return prisma.$transaction(async (tx) => {
    await lockAuthorizedAccount(tx, actor, "admin:settings:manage");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`setting:${command.key}`}, 0))`;
    const current = await tx.systemSetting.findUnique({
      where: { key: command.key },
      select: { valueJson: true, updatedAt: true, isSensitive: true },
    });
    if (current?.isSensitive)
      throw new ValidationError("This setting cannot be edited here.");
    if ((current?.updatedAt.toISOString() ?? "") !== command.expectedUpdatedAt)
      throw new SettingConflictError(settingRevision(definition, current ?? undefined));
    const result = await tx.systemSetting.upsert({
      where: { key: command.key },
      create: {
        key: command.key,
        valueJson: value,
        category: definition.category,
        description: definition.description,
        isSensitive: false,
        updatedByUserId: actor.userId,
      },
      update: {
        valueJson: value,
        updatedByUserId: actor.userId,
        updatedAt: new Date(
          Math.max(Date.now(), (current?.updatedAt.getTime() ?? 0) + 1)
        ),
      },
      select: { updatedAt: true },
    });
    await recordAuditOrThrow(
      {
        actor,
        action: "admin.setting_changed",
        resourceType: "system_setting",
        resourceId: command.key,
        metadata: { settingKey: command.key, reset: command.intent === "reset" },
      },
      (input, hash) => appendAuditLogInTransaction(tx, input, hash)
    );
    return {
      value: String(value),
      updatedAt: result.updatedAt.toISOString(),
      invalid: false,
    };
  });
}
