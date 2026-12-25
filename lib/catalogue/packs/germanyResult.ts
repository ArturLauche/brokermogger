import { z } from "zod";

import { ConfigurationError } from "@/lib/core/errors";

export const GERMANY_CATALOGUE_PACK_IDS = ["germany", "germany-postal-rights"] as const;

export type GermanyCataloguePackId = (typeof GERMANY_CATALOGUE_PACK_IDS)[number];

export const germanyCataloguePackIdSchema = z.enum(GERMANY_CATALOGUE_PACK_IDS);
export const germanyPackPreviewSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-f]{64}$/, "Invalid catalogue preview.");

export const germanyPackPreviewCommandSchema = z
  .object({
    intent: z.literal("preview"),
    pack: germanyCataloguePackIdSchema,
  })
  .strict();
export const germanyPackApplyCommandSchema = z
  .object({
    intent: z.literal("apply"),
    pack: germanyCataloguePackIdSchema,
    preview: germanyPackPreviewSchema,
  })
  .strict();
export const germanyPackCommandSchema = z.discriminatedUnion("intent", [
  germanyPackPreviewCommandSchema,
  germanyPackApplyCommandSchema,
]);
export type GermanyPackCommand = z.infer<typeof germanyPackCommandSchema>;

export function isGermanyCataloguePackId(
  value: unknown
): value is GermanyCataloguePackId {
  return germanyCataloguePackIdSchema.safeParse(value).success;
}

export interface GermanyTemplateResult {
  key: string;
  outcome: "create" | "preserve" | "blocked";
  reason: string | null;
}

const backfillSchema = z.object({
  status: z.enum(["pending", "complete"]),
  missing: z.array(z.string()),
  previewCommand: z.literal("npx tsx scripts/backfill-broker-routes.ts").nullable(),
});

export interface GermanyPackResultSummary {
  backfill?: z.infer<typeof backfillSchema>;
  status: string;
  target: string | null;
  preview: string | null;
  reason: string | null;
  create: string[];
  preserve: string[];
  templates: GermanyTemplateResult[];
}

export interface GermanyPackOperationFeedback {
  status: "preview" | "success" | "error";
  message: string;
}

export interface GermanyPackActionState {
  status: "idle" | "preview" | "success" | "error";
  message: string;
  result: GermanyPackResultSummary | null;
}

const resultSchema = z.looseObject({
  backfill: backfillSchema.optional(),
  status: z.string(),
  target: z.string().optional(),
  preview: z.string().optional(),
  reason: z.string().optional(),
  created: z.array(z.string()).optional(),
  preserve: z.array(z.string()).optional(),
  changes: z
    .looseObject({
      create: z.array(z.looseObject({ slug: z.string() })).optional(),
      preserve: z.array(z.string()).optional(),
      template: z.unknown().optional(),
      templates: z.array(z.unknown()).optional(),
    })
    .optional(),
  template: z.unknown().optional(),
  templates: z.array(z.unknown()).optional(),
});

type ResultRecord = z.infer<typeof resultSchema>;
type TemplateContainer = Pick<ResultRecord, "template" | "templates">;

function invalidResult(): ConfigurationError {
  return new ConfigurationError(
    "The catalogue pack returned an unreadable result. Run a new preview before applying anything."
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readTemplate(value: unknown): GermanyTemplateResult | null {
  if (value === undefined) return null;
  const row = asRecord(value);
  if (!row) throw invalidResult();

  if (typeof row.created === "string") {
    return { key: row.created, outcome: "create", reason: null };
  }
  if (typeof row.preserved === "string") {
    return { key: row.preserved, outcome: "preserve", reason: null };
  }

  const create = asRecord(row.create);
  if (create && typeof create.key === "string") {
    return { key: create.key, outcome: "create", reason: null };
  }
  const preserve = asRecord(row.preserve);
  if (preserve && typeof preserve.key === "string") {
    return { key: preserve.key, outcome: "preserve", reason: null };
  }
  const blocked = asRecord(row.blocked);
  if (blocked && typeof blocked.key === "string") {
    return {
      key: blocked.key,
      outcome: "blocked",
      reason: typeof blocked.reason === "string" ? blocked.reason : null,
    };
  }
  throw invalidResult();
}

function readTemplates(
  container: TemplateContainer | undefined
): GermanyTemplateResult[] {
  if (!container) return [];
  const single = readTemplate(container.template);
  const multiple = (container.templates ?? []).map((template) => {
    const result = readTemplate(template);
    if (!result) throw invalidResult();
    return result;
  });
  return [...(single ? [single] : []), ...multiple];
}

/** Convert the existing importer result to the small public shape needed by the UI. */
export function summarizeGermanyPackResult(input: unknown): GermanyPackResultSummary {
  const parsed = resultSchema.safeParse(input);
  if (!parsed.success) throw invalidResult();
  const result: ResultRecord = parsed.data;
  const preview = result.preview ?? null;
  if (preview && !germanyPackPreviewSchema.safeParse(preview).success)
    throw invalidResult();

  const templates = [...readTemplates(result.changes), ...readTemplates(result)];
  const uniqueTemplates = [
    ...new Map(
      templates.map((template) => [
        JSON.stringify([template.outcome, template.key, template.reason]),
        template,
      ])
    ).values(),
  ];

  return {
    status: result.status,
    ...(result.backfill ? { backfill: result.backfill } : {}),
    target: result.target ?? null,
    preview,
    reason: result.reason ?? null,
    create: [
      ...new Set(result.changes?.create?.map(({ slug }) => slug) ?? result.created ?? []),
    ],
    preserve: [...new Set(result.changes?.preserve ?? result.preserve ?? [])],
    templates: uniqueTemplates,
  };
}

export function germanyPackOperationFeedback(
  intent: GermanyPackCommand["intent"],
  result: GermanyPackResultSummary
): GermanyPackOperationFeedback {
  const blocked = result.templates.filter(({ outcome }) => outcome === "blocked");
  const target = result.target ? ` on ${result.target}` : "";
  const blockedNote = blocked.length
    ? ` ${blocked.length} template ${blocked.length === 1 ? "entry is" : "entries are"} blocked and will be left unchanged; review the outcomes below.`
    : "";

  if (intent === "preview" && result.status === "eligible" && result.preview) {
    return {
      status: "preview",
      message: `Review the proposed changes${target}. Apply only this exact preview; existing records marked as preserved are not overwritten.${blockedNote}`,
    };
  }
  if (result.status === "no-changes" || result.status === "already-current") {
    return blocked.length
      ? {
          status: "error",
          message: `No broker changes were needed${target}, but ${blocked.length} template ${blocked.length === 1 ? "entry is" : "entries are"} blocked. Review the outcomes below before continuing.`,
        }
      : {
          status: "success",
          message: `No broker or template imports are pending${target}.`,
        };
  }
  if (intent === "apply" && result.status === "applied") {
    return blocked.length
      ? {
          status: "error",
          message: `The pack applied${target}, but ${blocked.length} template ${blocked.length === 1 ? "entry was" : "entries were"} blocked and left unchanged. Review the outcomes below and run a new preview before applying again.`,
        }
      : {
          status: "success",
          message: `The broker and template changes were applied${target}. New brokers remain inactive until a maintainer separately offers the route.`,
        };
  }
  return {
    status: "error",
    message:
      result.reason ??
      "The catalogue pack cannot be applied from this result. Run a new read-only preview and review the current target.",
  };
}
