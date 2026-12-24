/**
 * Read-only catalogue: jurisdictions, published legal rules, templates, brokers.
 *
 * Catalogue rows are public instance configuration, not personal data. They are
 * cached in-process for a short TTL because almost every authenticated page
 * loads them. Writes from the admin console must call `invalidateCatalogCache`.
 * Directory searches are not cached: the key would be unbounded free text.
 */
import type { RequestChannel, RequestType, Prisma } from "@prisma/client";
import {
  expandShippedFallbackKeys,
  isShippedLocalizedGenericKey,
} from "@/lib/templates/locales";
import {
  hasOperatorPublication,
  selectPublishedTemplateCandidate,
  templateChannels,
  templateScopes,
  type TemplateScope,
} from "@/lib/templates/scopes";
import { MAX_BROKERS_PER_WORKFLOW } from "@/lib/requests/fairUse";

import { createTtlCache } from "@/lib/cache/ttl";
import { selectEffectiveLegalRuleVersions } from "@/lib/catalogue/legalRuleSchedule";
import { isScheduledRuleVersion } from "@/lib/jurisdiction/basis";
import { prisma } from "@/lib/db/client";
import type {
  JurisdictionRecord,
  LegalRuleSnapshot,
  ProfileLocation,
  ResolvedJurisdiction,
} from "@/lib/jurisdiction/types";
import { primaryRuleForType, resolveJurisdiction } from "@/lib/jurisdiction/resolve";
import { brokerCategorySchema, requestChannelSchema } from "@/lib/validation/enums";
import { z } from "zod";
import {
  pageInputSchema,
  createdBeforeCursor,
  cursorPage,
  timeCursor,
} from "@/lib/pagination";
import { parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";

import { brokerReadiness } from "@/lib/brokers/readiness";
import {
  brokerChoice,
  type BrokerChoiceContext,
  type BrokerChoiceMode,
} from "@/lib/brokers/choices";
import { routeRevision } from "@/lib/requests/rendering";
import { SENDABLE_VERIFICATION, selectRequestDelivery } from "@/lib/brokers/sendable";
import {
  GERMANY_POSTAL_RIGHTS,
  POSTAL_MATCHING_PROVENANCE,
  GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY,
  type GermanyPostalRight,
} from "@/lib/brokers/requirements";
import { applicableInitialTypes } from "@/lib/requests/initial";
import { env } from "@/lib/config/env";
import { SETTINGS } from "@/lib/config/systemSettings";
import { BROKER_READINESS_SELECT, withBrokerReadiness } from "./brokerReadiness";
import {
  germanyPostalRightTemplateScope,
  availableGermanyPostalRights,
  planGermanyPostalLetter,
} from "@/lib/templates/germanyPostal";

const CATALOG_TTL_MS = 60_000;
const jurisdictionsCache = createTtlCache<JurisdictionRecord[]>(CATALOG_TTL_MS);
type CatalogueLegalVersion = Prisma.LegalRuleVersionGetPayload<{
  include: { legalRule: true };
}>;
const legalRulesCache = createTtlCache<CatalogueLegalVersion[]>(CATALOG_TTL_MS);
const scheduledLegalRulesCache = createTtlCache<CatalogueLegalVersion[]>(CATALOG_TTL_MS);

export function invalidateCatalogCache(): void {
  jurisdictionsCache.clear();
  legalRulesCache.clear();
  scheduledLegalRulesCache.clear();
}

/** Test helper. Never call this from application code. */
export function resetCatalogCacheForTests(): void {
  invalidateCatalogCache();
}

// A different process can publish or withdraw a rule. Reads that promise
// current availability must bypass this process's directory cache.
type CatalogRead = "cached" | "current";

export async function listActiveJurisdictions(
  read: CatalogRead = "cached"
): Promise<JurisdictionRecord[]> {
  const load = async () => {
    const rows = await prisma.jurisdiction.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
    });
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      countryCode: row.countryCode,
      region: row.region,
      isActive: row.isActive,
    }));
  };
  return read === "current" ? load() : jurisdictionsCache.getOrLoad(load);
}

function toLegalRuleSnapshot(version: CatalogueLegalVersion): LegalRuleSnapshot {
  return {
    legalRuleId: version.legalRuleId,
    legalRuleVersionId: version.id,
    legalRuleKey: version.legalRule.key,
    jurisdictionId: version.legalRule.jurisdictionId,
    lawName: version.legalRule.lawName,
    version: version.version,
    supportedRequestTypes: version.supportedRequestTypes,
    legalBasisText: version.legalBasisText,
    deadlineDays: version.deadlineDays,
    deadlineRule: version.deadlineRule,
    verificationRequirements: version.verificationRequirements,
    escalationPath: version.escalationPath,
    escalationAuthority: version.escalationAuthority,
    escalationUrl: version.escalationUrl,
    templateClauses: version.templateClauses,
    riskNotes: version.riskNotes,
    requiresLegalReview: version.requiresLegalReview,
    confidence: version.confidence,
    sourceUrl: version.sourceUrl,
    sourceTitle: version.sourceTitle,
    lastReviewedAt: version.lastReviewedAt,
    reviewedBy: version.reviewedBy,
    // Reviewed basis metadata lives on the parent rule instrument.
    basis: version.legalRule.basis,
    frameworkKey: version.legalRule.frameworkKey,
    status: version.status,
    effectiveFrom: version.effectiveFrom,
    effectiveUntil: version.effectiveUntil,
  };
}

export async function listPublishedLegalRules(
  read: CatalogRead = "cached"
): Promise<LegalRuleSnapshot[]> {
  // Cache immutable public versions, not a time-dependent eligibility decision.
  // Scheduled changes and expiry apply on this very read, even inside the TTL.
  const load = () =>
    prisma.legalRuleVersion.findMany({
      where: {
        status: { in: ["PUBLISHED", "SUPERSEDED", "ARCHIVED"] },
        legalRule: { isActive: true, deletedAt: null, jurisdiction: { isActive: true } },
      },
      include: { legalRule: true },
      orderBy: [{ legalRuleId: "asc" }, { effectiveFrom: "desc" }, { version: "desc" }],
    });
  const versions = await (read === "current" ? load() : legalRulesCache.getOrLoad(load));
  const latest = selectEffectiveLegalRuleVersions(versions, new Date());

  return latest.map(toLegalRuleSnapshot);
}

/**
 * Latest scheduled version per rule: a DRAFT, or a PUBLISHED version whose
 * effectiveFrom is still in the future. Additive to listPublishedLegalRules,
 * which keeps its effective-only contract. Same ordering contract (newest
 * first per rule) and the same cache discipline: rows are cached, the
 * time-dependent scheduled filter runs on every read.
 */
export async function listScheduledLegalRules(
  read: CatalogRead = "cached"
): Promise<LegalRuleSnapshot[]> {
  const load = () =>
    prisma.legalRuleVersion.findMany({
      where: {
        status: { in: ["DRAFT", "PUBLISHED"] },
        legalRule: { isActive: true, deletedAt: null, jurisdiction: { isActive: true } },
      },
      include: { legalRule: true },
      orderBy: [{ legalRuleId: "asc" }, { effectiveFrom: "desc" }, { version: "desc" }],
    });
  const versions = await (read === "current"
    ? load()
    : scheduledLegalRulesCache.getOrLoad(load));
  const now = new Date();
  const seen = new Set<string>();
  const latest: CatalogueLegalVersion[] = [];
  for (const version of versions) {
    if (seen.has(version.legalRuleId) || !isScheduledRuleVersion(version, now)) continue;
    seen.add(version.legalRuleId);
    latest.push(version);
  }
  return latest.map(toLegalRuleSnapshot);
}

// An operator-created key collision still follows normal scope precedence.
const SHIPPED_PILOT_TEMPLATE = {
  key: GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY,
  requestType: "SUPPRESSION",
  channel: "POSTAL",
  createdById: null,
} as const;
const PILOT_TEMPLATE_SCOPE = {
  ...SHIPPED_PILOT_TEMPLATE,
  jurisdiction: { code: "DE" },
} satisfies Prisma.RequestTemplateWhereInput;
type TemplateReader = Pick<Prisma.TransactionClient, "requestTemplate">;

const SHIPPED_SUPPRESSION_FALLBACK_KEYS = expandShippedFallbackKeys([
  "generic.suppression",
]);

export async function findPublishedTemplate(
  input: {
    requestType: RequestType;
    jurisdictionId: string | null;
    channel?: RequestChannel;
    locale?: string | undefined;
    germanyPostalSuppressionPilot?: boolean;
    germanyPostalRight?: GermanyPostalRight | undefined;
  },
  db: TemplateReader = prisma
) {
  const channel = input.channel ?? "EMAIL";
  const requestedLocale = input.locale?.trim().toLowerCase() || "en";
  const allowPilotTemplate =
    input.germanyPostalSuppressionPilot &&
    input.jurisdictionId &&
    input.requestType === "SUPPRESSION" &&
    channel === "POSTAL";
  const postalRight =
    channel === "POSTAL" && input.germanyPostalRight?.requestType === input.requestType
      ? input.germanyPostalRight
      : undefined;
  if (postalRight && input.jurisdictionId) {
    const plan = await planGermanyPostalLetter(db, input.jurisdictionId, postalRight);
    return plan.kind === "effective" ? plan : null;
  }
  const scopedRight = Object.values(GERMANY_POSTAL_RIGHTS).find(
    ({ requestType }) => requestType === input.requestType
  );
  const excluded: Prisma.RequestTemplateWhereInput[] = [];
  if (channel === "POSTAL") {
    if (input.requestType === "SUPPRESSION") excluded.push(PILOT_TEMPLATE_SCOPE);
    if (scopedRight) excluded.push(germanyPostalRightTemplateScope(scopedRight));
  }
  const scopes = templateScopes(input.jurisdictionId, channel);
  const baseScope: Prisma.RequestTemplateWhereInput = {
    requestType: input.requestType,
    OR: scopes,
    ...(excluded.length ? { NOT: excluded } : {}),
  };
  const selected = await readPublishedTemplate(db, baseScope, scopes, requestedLocale);
  if (!allowPilotTemplate) return selected;
  // The pilot letter takes precedence only over unmodified shipped generic fallbacks.
  if (
    selected &&
    (selected.template.jurisdictionId !== null ||
      selected.template.channel !== "EMAIL" ||
      !SHIPPED_SUPPRESSION_FALLBACK_KEYS.includes(selected.template.key) ||
      selected.template.createdById ||
      hasOperatorPublication(selected.template) ||
      selected.version.createdById)
  )
    return selected;
  return (
    (await readPublishedTemplate(
      db,
      {
        ...PILOT_TEMPLATE_SCOPE,
        jurisdictionId: input.jurisdictionId,
      },
      [{ jurisdictionId: input.jurisdictionId, channel: "POSTAL" }],
      requestedLocale
    )) ?? selected
  );
}

async function readPublishedTemplate(
  db: TemplateReader,
  scope: Prisma.RequestTemplateWhereInput,
  scopes: readonly TemplateScope[],
  requestedLocale: string
) {
  const templates = await db.requestTemplate.findMany({
    where: {
      ...scope,
      isActive: true,
      deletedAt: null,
      versions: { some: { status: "PUBLISHED" } },
    },
    include: {
      versions: {
        where: { status: "PUBLISHED" },
        orderBy: { version: "desc" },
      },
    },
  });
  return selectPublishedTemplateCandidate(templates, scopes, requestedLocale);
}

/** Resolve the same location, initial types and rule/template channels for both pages. */
export interface InitialBrokerContext {
  resolved: ResolvedJurisdiction;
  types: RequestType[];
  templates: {
    key: string;
    requestType: RequestType;
    channel: RequestChannel;
    jurisdictionId: string | null;
    createdById: string | null;
    updatedById: string | null;
    hasOperatorPublication: boolean | null;
  }[];
  pilotPostalTemplateAvailable: boolean;
  postalRightsAvailable: Awaited<ReturnType<typeof availableGermanyPostalRights>>;
}

export async function getInitialBrokerContext(
  location: ProfileLocation,
  read: CatalogRead = "cached"
): Promise<InitialBrokerContext> {
  const [jurisdictions, rules, scheduledRules] = await Promise.all([
    listActiveJurisdictions(read),
    listPublishedLegalRules(read),
    listScheduledLegalRules(read),
  ]);
  const resolved = resolveJurisdiction(location, jurisdictions, rules, scheduledRules);
  const jurisdiction = resolved.jurisdiction;
  if (!jurisdiction) {
    // valid-unsupported / unconfirmed-residency: no jurisdiction-scoped
    // catalogue read is possible. The resolver never throws for these domain
    // states; callers branch on resolved.state.
    return {
      resolved,
      types: [],
      templates: [],
      pilotPostalTemplateAvailable: false,
      postalRightsAvailable: [],
    };
  }
  const jurisdictionId = jurisdiction.id;
  const postalRights =
    jurisdiction.code === "DE" ? Object.values(GERMANY_POSTAL_RIGHTS) : [];
  const [published, postalRightsAvailable] = await Promise.all([
    prisma.requestTemplate.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        OR: [{ jurisdictionId }, { jurisdictionId: null }],
        versions: { some: { status: "PUBLISHED" } },
      },
      select: {
        key: true,
        requestType: true,
        channel: true,
        jurisdictionId: true,
        createdById: true,
        updatedById: true,
        hasOperatorPublication: true,
      },
    }),
    availableGermanyPostalRights(prisma, jurisdictionId, postalRights),
  ]);
  const pilotPostalTemplate =
    jurisdiction.code === "DE" &&
    published.find(
      (row) =>
        row.key === SHIPPED_PILOT_TEMPLATE.key &&
        row.jurisdictionId === jurisdictionId &&
        row.requestType === SHIPPED_PILOT_TEMPLATE.requestType &&
        row.channel === SHIPPED_PILOT_TEMPLATE.channel &&
        row.createdById === SHIPPED_PILOT_TEMPLATE.createdById
    );
  const scopedRightsTemplates = published.filter((row) =>
    postalRights.some(
      (right) =>
        row.key === right.templateKey &&
        row.requestType === right.requestType &&
        row.jurisdictionId === jurisdictionId &&
        row.channel === "POSTAL" &&
        row.createdById === null
    )
  );
  const templates = published.filter(
    (row) =>
      row !== pilotPostalTemplate &&
      !scopedRightsTemplates.includes(row) &&
      !(
        isShippedLocalizedGenericKey(row.key) &&
        row.createdById === null &&
        !hasOperatorPublication(row)
      )
  );
  const pilotPostalTemplateAvailable = Boolean(pilotPostalTemplate);
  const templatedTypes = [
    ...templates.map((row) => row.requestType),
    ...postalRightsAvailable.map(({ requestType }) => requestType),
  ];
  if (pilotPostalTemplateAvailable) templatedTypes.push("SUPPRESSION");
  const types = applicableInitialTypes(resolved.availableRequestTypes, templatedTypes);
  return {
    resolved,
    types,
    templates,
    pilotPostalTemplateAvailable,
    postalRightsAvailable,
  };
}

function brokerChoiceContext(
  {
    resolved,
    templates,
    pilotPostalTemplateAvailable,
    postalRightsAvailable,
  }: InitialBrokerContext,
  requestType: RequestType,
  emailEnabled: boolean
): BrokerChoiceContext | null {
  const jurisdiction = resolved.jurisdiction;
  // No picked jurisdiction (valid-unsupported / unconfirmed-residency): no
  // channel can be offered. Callers already treat a null context as "none".
  if (!jurisdiction) return null;
  const channels = (["EMAIL", "WEB_FORM", "POSTAL", "API", "DROP"] as const).filter(
    (channel) =>
      primaryRuleForType(resolved, requestType, channel) &&
      templates.some(
        (row) =>
          row.requestType === requestType &&
          templateChannels(channel).includes(row.channel)
      )
  );
  return {
    jurisdictionId: jurisdiction.id,
    jurisdictionCode: jurisdiction.code,
    requestType,
    channels,
    pilotPostalTemplateAvailable:
      pilotPostalTemplateAvailable &&
      requestType === "SUPPRESSION" &&
      Boolean(primaryRuleForType(resolved, requestType, "POSTAL")),
    postalRightTemplateAvailable:
      postalRightsAvailable.some((right) => right.requestType === requestType) &&
      Boolean(primaryRuleForType(resolved, requestType, "POSTAL")),
    emailEnabled,
  };
}

export async function brokerEmailEnabled() {
  // Mock is simulated and the sandbox provider redirects to the operator.
  if (!env.ALLOW_EXTERNAL_SENDING || env.EMAIL_PROVIDER !== "resend") return false;
  const setting = SETTINGS.sendingEnabledByAdmin;
  const row = await prisma.systemSetting.findUnique({
    where: { key: setting.key },
    select: { valueJson: true },
  });
  return setting.schema.safeParse(row?.valueJson).data === true;
}

/** Discovery must never fall back to another right when ACCESS is unsupported. */
export async function accessChoiceContext(initial: InitialBrokerContext) {
  return initial.types.includes("ACCESS")
    ? brokerChoiceContext(initial, "ACCESS", await brokerEmailEnabled())
    : null;
}

export async function selectBrokerChoiceContext(
  initial: InitialBrokerContext,
  requestedType: string | undefined
): Promise<BrokerChoiceContext | null> {
  const requestType = initial.types.find((type) => type === requestedType);
  return requestType
    ? brokerChoiceContext(initial, requestType, await brokerEmailEnabled())
    : null;
}

const directoryListSchema = pageInputSchema.extend({
  jurisdictionId: entityIdSchema.optional(),
  category: z.union([z.literal("all"), brokerCategorySchema]).default("all"),
  channel: z.union([z.literal("all"), requestChannelSchema]).default("all"),
  search: z.string().trim().max(100).default(""),
});

const DIRECTORY_SELECT = {
  ...BROKER_READINESS_SELECT,
  id: true,
  createdAt: true,
  legalName: true,
  tradingNames: true,
  websiteUrl: true,
  category: true,
  isActive: true,
  isDemoData: true,
  productionSendingEnabled: true,
  verificationStatus: true,
  seedSources: POSTAL_MATCHING_PROVENANCE,
} satisfies Prisma.BrokerSelect;

/** Check a linked entry against the same route policy as each request-type list. */
export async function listEligibleContextsForBroker(
  initial: InitialBrokerContext,
  brokerId: string,
  mode: BrokerChoiceMode
) {
  const id = parseWithSchema(entityIdSchema, brokerId);
  if (!initial.types.length) return [];
  const broker = await prisma.broker.findUnique({
    where: { id, deletedAt: null, isActive: true, isDemoData: mode === "practice" },
    select: DIRECTORY_SELECT,
  });
  if (!broker) return [];
  const emailEnabled = await brokerEmailEnabled();
  const now = new Date();
  return initial.types
    .map((type) => brokerChoiceContext(initial, type, emailEnabled))
    .filter((context): context is BrokerChoiceContext => context !== null)
    .filter((context) => brokerChoice(broker, context, mode, now));
}

function directoryFilters(
  input: z.infer<typeof directoryListSchema>
): Prisma.BrokerWhereInput {
  const channelContactTypes =
    input.channel === "WEB_FORM"
      ? (["WEB_FORM", "PRIVACY_PORTAL_URL"] as const)
      : input.channel === "EMAIL"
        ? (["EMAIL"] as const)
        : input.channel === "POSTAL"
          ? (["POSTAL"] as const)
          : input.channel === "API"
            ? (["API"] as const)
            : input.channel === "DROP"
              ? (["DROP_PLATFORM"] as const)
              : null;

  return {
    deletedAt: null,
    ...(input.category !== "all" ? { category: input.category } : {}),
    ...(channelContactTypes
      ? {
          contactMethods: {
            some: {
              deletedAt: null,
              isActive: true,
              type: { in: [...channelContactTypes] },
            },
          },
        }
      : {}),
    ...(input.search
      ? {
          OR: [
            { legalName: { contains: input.search, mode: "insensitive" } },
            { slug: { contains: input.search, mode: "insensitive" } },
            { websiteUrl: { contains: input.search, mode: "insensitive" } },
            { tradingNames: { has: input.search } },
          ],
        }
      : {}),
    ...(input.jurisdictionId
      ? {
          jurisdictionCoverage: {
            some: { jurisdictionId: input.jurisdictionId, isActive: true },
          },
        }
      : {}),
  };
}

/**
 * Aggregate only the same public routes that can appear in the composer. Never
 * load a profile, guess at a match, or treat a bounded scan as a complete count.
 * One pass across the shared candidate set, not one full scan per request type.
 */
export async function availableBrokerChoices(
  initial: InitialBrokerContext,
  mode: BrokerChoiceMode = "recommended"
) {
  const emailEnabled = mode === "recommended" && (await brokerEmailEnabled());
  const contexts = initial.types
    .map((type) => brokerChoiceContext(initial, type, emailEnabled))
    .filter((context): context is BrokerChoiceContext => context !== null);
  const now = new Date();
  const scanLimit = 300;
  const rows = contexts.length
    ? await prisma.broker.findMany({
        where: {
          OR: contexts.map((context) => brokerChoiceCandidates(context, mode, now)),
        },
        select: {
          ...BROKER_READINESS_SELECT,
          legalName: true,
          seedSources: POSTAL_MATCHING_PROVENANCE,
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: scanLimit + 1,
      })
    : [];
  const truncated = rows.length > scanLimit;
  const sample = rows.slice(0, scanLimit);
  const choices = contexts.map((context) => {
    let count = 0;
    let reviewDue = 0;
    const channelCounts: Partial<Record<RequestChannel, number>> = {};
    const examples: {
      name: string;
      channel: RequestChannel;
      reviewDue: boolean;
      requirement: string | null;
    }[] = [];
    for (const row of sample) {
      const match = brokerChoice(row, context, mode, now);
      if (match) {
        count++;
        if (match.sourceReviewDue) reviewDue++;
        const channel = selectRequestDelivery(row).channel;
        channelCounts[channel] = (channelCounts[channel] ?? 0) + 1;
        if (examples.length < 3)
          examples.push({
            name: row.legalName,
            channel,
            reviewDue: match.sourceReviewDue,
            requirement:
              match.postalRightMatchingDetail === "companyName"
                ? "Employer and reply contact needed"
                : match.postalRightMatchingDetail === "postalAddress"
                  ? "Matching and reply addresses needed"
                  : match.postalMatchingAddressRequired
                    ? "Current postal address needed"
                    : null,
          });
      }
    }
    return { type: context.requestType, count, reviewDue, channelCounts, examples };
  });
  return { choices, truncated };
}

/** A type is a suggestion only for a fresh visit, never for a link with an explicit intent. */
export async function suggestedRequestType(
  initial: InitialBrokerContext,
  mode: BrokerChoiceMode = "recommended"
) {
  const { choices } = await availableBrokerChoices(initial, mode);
  return (
    choices.find((row) => row.count > row.reviewDue)?.type ??
    choices.find((row) => row.count > 0)?.type
  );
}

/** Public configuration only. Search and pages are bounded, without private fields. */
export async function listBrokersForDirectory(raw: unknown = {}) {
  const input = parseWithSchema(directoryListSchema, raw);
  const where = directoryFilters(input);
  const [rows, total] = await Promise.all([
    prisma.broker.findMany({
      where: { AND: [where, createdBeforeCursor(input.cursor)] },
      select: DIRECTORY_SELECT,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit + 1,
    }),
    prisma.broker.count({ where }),
  ]);
  const page = cursorPage(rows, input.limit);
  return { ...page, items: page.items.map((row) => withBrokerReadiness(row)), total };
}

type ChoiceRow = Prisma.BrokerGetPayload<{ select: typeof DIRECTORY_SELECT }>;

/** SQL trims the scan. The preferred contact and full policy still decide each result. */
export function brokerChoiceCandidates(
  context: BrokerChoiceContext,
  mode: BrokerChoiceMode,
  now: Date
): Prisma.BrokerWhereInput {
  return {
    deletedAt: null,
    isActive: true,
    isDemoData: mode === "practice",
    ...(mode === "recommended"
      ? {
          productionUnsafeFlag: false,
          verificationStatus: { in: [...SENDABLE_VERIFICATION] },
          lastVerifiedAt: { lte: now },
          sourceUrl: { not: null },
          jurisdictionCoverage: {
            some: {
              jurisdictionId: context.jurisdictionId,
              jurisdiction: { isActive: true },
              isActive: true,
              coverageType: { not: "UNKNOWN" },
              supportedRequestTypes: { has: context.requestType },
            },
          },
          contactMethods: {
            some: {
              // An email-only broker cannot qualify with delivery off. Still load
              // every contact on a mixed broker so the preferred method wins.
              ...(!context.emailEnabled ? { type: { not: "EMAIL" as const } } : {}),
              deletedAt: null,
              isActive: true,
              isVerified: true,
              verifiedAt: { lte: now },
              sourceUrl: { not: null },
              verificationNote: { not: null },
            },
          },
        }
      : {}),
  };
}

/** Inspect at most 300 candidates, with a resumable cursor even for a sparse page.
 * Stop on the first additional match so no eligible item is skipped. */
export async function scanBrokerChoices<Row extends { id: string }, Result>({
  input,
  read,
  date,
  eligible,
}: {
  input: { limit: number; cursor?: string | undefined };
  read: (cursor: string | undefined, take: number) => Promise<Row[]>;
  date: (row: Row) => Date;
  eligible: (row: Row) => Result | null;
}) {
  const items: Result[] = [];
  const batchSize = 100;
  let after = input.cursor;
  let lastMatch: Row | null = null;
  for (let batch = 0; batch < 3; batch++) {
    const rows = await read(after, batchSize + 1);
    for (const row of rows.slice(0, batchSize)) {
      const match = eligible(row);
      if (match === null) continue;
      if (lastMatch && items.length === input.limit)
        return { items, nextCursor: timeCursor(lastMatch.id, date(lastMatch)) };
      items.push(match);
      lastMatch = row;
    }
    const last = rows[batchSize - 1];
    if (!last || rows.length <= batchSize) return { items, nextCursor: null };
    after = timeCursor(last.id, date(last));
  }
  return { items, nextCursor: after ?? null };
}

/** Only eligible choices count toward a page, including directly selected IDs. */
export async function listBrokersForChoice(
  raw: unknown,
  context: BrokerChoiceContext | null,
  mode: BrokerChoiceMode,
  selectedIds: readonly string[] = []
) {
  const input = parseWithSchema(directoryListSchema, raw);
  const ids = parseWithSchema(
    z.array(entityIdSchema).max(MAX_BROKERS_PER_WORKFLOW),
    selectedIds
  );
  if (
    !context ||
    (!context.channels.length &&
      !context.pilotPostalTemplateAvailable &&
      !context.postalRightTemplateAvailable)
  )
    return { items: [], selected: [], nextCursor: null };

  const now = new Date();
  const candidates = brokerChoiceCandidates(context, mode, now);
  const eligible = (row: ChoiceRow) => {
    const choice = brokerChoice(row, context, mode, now);
    return choice
      ? {
          ...withBrokerReadiness(row, now),
          choice,
          revision: routeRevision(row, context.jurisdictionId, context.requestType),
        }
      : null;
  };
  const where = { AND: [candidates, directoryFilters(input)] };
  // A chosen ID can be outside the search results or on an earlier page.
  const selected = ids.length
    ? prisma.broker.findMany({
        where: { ...candidates, id: { in: ids } },
        select: DIRECTORY_SELECT,
      })
    : [];

  const page = await scanBrokerChoices({
    input,
    read: (cursor, take) =>
      prisma.broker.findMany({
        where: { AND: [where, createdBeforeCursor(cursor)] },
        select: DIRECTORY_SELECT,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take,
      }),
    date: (row) => row.createdAt,
    eligible,
  });
  return {
    ...page,
    selected: (await selected).flatMap((row) => eligible(row) ?? []),
  };
}

/** Selected choices stay visible across search/page changes; input is bounded independently. */
export async function getSelectedBrokersForChoice(raw: unknown) {
  const ids = parseWithSchema(z.array(entityIdSchema).max(MAX_BROKERS_PER_WORKFLOW), raw);
  if (!ids.length) return [];
  const rows = await prisma.broker.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: DIRECTORY_SELECT,
  });
  return rows.map((row) => withBrokerReadiness(row));
}

export async function getBrokerWithContacts(brokerId: string) {
  const broker = await prisma.broker.findFirst({
    where: { id: brokerId, deletedAt: null },
    select: {
      ...BROKER_READINESS_SELECT,
      legalName: true,
      tradingNames: true,
      category: true,
      websiteUrl: true,
      isActive: true,
      isDemoData: true,
      productionSendingEnabled: true,
      verificationStatus: true,
      lastVerifiedAt: true,
      sourceUrl: true,
      notes: true,
      verificationRequirements: true,
      contactMethods: {
        where: { deletedAt: null, isActive: true },
        orderBy: [{ priority: "asc" }, { id: "asc" }],
        select: {
          id: true,
          type: true,
          value: true,
          isActive: true,
          label: true,
          isVerified: true,
          verifiedAt: true,
          sourceUrl: true,
          verificationNote: true,
        },
      },
      jurisdictionCoverage: {
        where: { isActive: true },
        select: {
          id: true,
          supportedRequestTypes: true,
          isActive: true,
          coverageType: true,
          confidence: true,
          notes: true,
          jurisdiction: { select: { name: true, isActive: true } },
        },
      },
    },
  });
  if (!broker) return null;
  return {
    ...broker,
    readiness: brokerReadiness(broker),
    contactMethods: broker.contactMethods.map(
      ({ verificationNote: _evidence, ...method }) => method
    ),
  };
}

export async function getBrokersWithContacts(brokerIds: readonly string[]) {
  if (brokerIds.length === 0) return [];
  return prisma.broker.findMany({
    where: { id: { in: [...brokerIds] }, deletedAt: null },
    include: {
      contactMethods: { where: { deletedAt: null } },
      jurisdictionCoverage: { include: { jurisdiction: { select: { isActive: true } } } },
      seedSources: POSTAL_MATCHING_PROVENANCE,
    },
  });
}
