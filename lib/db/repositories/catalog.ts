/**
 * Read-only catalogue: jurisdictions, published legal rules, templates, brokers.
 *
 * Catalogue rows are public instance configuration, not personal data. They are
 * cached in-process for a short TTL because almost every authenticated page
 * loads them. Writes from the admin console must call `invalidateCatalogCache`.
 * Directory searches are not cached: the key would be unbounded free text.
 */
import type { RequestChannel, RequestType, Prisma } from "@prisma/client";
import { MAX_BROKERS_PER_WORKFLOW } from "@/lib/requests/fairUse";

import { createTtlCache } from "@/lib/cache/ttl";
import { selectEffectiveLegalRuleVersions } from "@/lib/catalogue/legalRuleSchedule";
import { prisma } from "@/lib/db/client";
import type {
  JurisdictionRecord,
  LegalRuleSnapshot,
  ProfileLocation,
} from "@/lib/jurisdiction/types";
import { primaryRuleForType, resolveJurisdiction } from "@/lib/jurisdiction/resolve";
import { brokerCategorySchema } from "@/lib/validation/enums";
import { z } from "zod";
import { pageInputSchema, createdBeforeCursor, cursorPage } from "@/lib/pagination";
import { parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";

import { brokerReadiness } from "@/lib/brokers/readiness";
import {
  brokerChoice,
  type BrokerChoiceContext,
  type BrokerChoiceMode,
} from "@/lib/brokers/choices";
import { SENDABLE_VERIFICATION } from "@/lib/brokers/sendable";
import {
  GERMANY_POSTAL_RIGHTS,
  GERMANY_POSTAL_SUPPRESSION_SOURCES,
  GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY,
  type GermanyPostalRight,
} from "@/lib/brokers/requirements";
import { applicableInitialTypes } from "@/lib/requests/initial";
import { env } from "@/lib/config/env";
import { getSetting } from "@/lib/config/runtimeSettings";
import { BROKER_READINESS_SELECT, withBrokerReadiness } from "./brokerReadiness";
import {
  germanyPostalRightTemplateScope,
  unmodifiedPostalFallback,
} from "@/lib/templates/germanyPostal";

const CATALOG_TTL_MS = 60_000;
const jurisdictionsCache = createTtlCache<JurisdictionRecord[]>(CATALOG_TTL_MS);
type CatalogueLegalVersion = Prisma.LegalRuleVersionGetPayload<{
  include: { legalRule: true };
}>;
const legalRulesCache = createTtlCache<CatalogueLegalVersion[]>(CATALOG_TTL_MS);

export function invalidateCatalogCache(): void {
  jurisdictionsCache.clear();
  legalRulesCache.clear();
}

/** Test helper. Never call this from application code. */
export function resetCatalogCacheForTests(): void {
  invalidateCatalogCache();
}

export async function listActiveJurisdictions(): Promise<JurisdictionRecord[]> {
  return jurisdictionsCache.getOrLoad(async () => {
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
  });
}

export async function listPublishedLegalRules(): Promise<LegalRuleSnapshot[]> {
  // Cache immutable public versions, not a time-dependent eligibility decision.
  // Scheduled changes and expiry apply on this very read, even inside the TTL.
  const versions = await legalRulesCache.getOrLoad(() =>
    prisma.legalRuleVersion.findMany({
      where: {
        status: { in: ["PUBLISHED", "SUPERSEDED", "ARCHIVED"] },
        legalRule: { isActive: true, deletedAt: null, jurisdiction: { isActive: true } },
      },
      include: { legalRule: true },
      orderBy: [{ legalRuleId: "asc" }, { effectiveFrom: "desc" }, { version: "desc" }],
    })
  );
  const latest = selectEffectiveLegalRuleVersions(versions, new Date());

  return latest.map((version) => ({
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
  }));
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
export async function findPublishedTemplate(input: {
  requestType: RequestType;
  jurisdictionId: string | null;
  channel?: RequestChannel;
  germanyPostalSuppressionPilot?: boolean;
  germanyPostalRight?: GermanyPostalRight | undefined;
}) {
  const channel = input.channel ?? "EMAIL";
  const jurisdictions = input.jurisdictionId ? [input.jurisdictionId, null] : [null];
  const allowPilotTemplate =
    input.germanyPostalSuppressionPilot &&
    input.jurisdictionId &&
    input.requestType === "SUPPRESSION" &&
    channel === "POSTAL";
  let genericSuppression = null;
  const postalRight =
    channel === "POSTAL" && input.germanyPostalRight?.requestType === input.requestType
      ? input.germanyPostalRight
      : undefined;
  const scopedRight = Object.values(GERMANY_POSTAL_RIGHTS).find(
    ({ requestType }) => requestType === input.requestType
  );
  // Jurisdiction language takes precedence. EMAIL is the shared plain-letter
  // fallback for manual channels; a portal template never serves an email.
  const channels = templateChannels(channel);
  for (const jurisdictionId of jurisdictions) {
    for (const deliveryChannel of channels) {
      const excluded: Prisma.RequestTemplateWhereInput[] = [];
      if (deliveryChannel === "POSTAL") {
        if (input.requestType === "SUPPRESSION") excluded.push(PILOT_TEMPLATE_SCOPE);
        if (scopedRight) excluded.push(germanyPostalRightTemplateScope(scopedRight));
      }
      if (postalRight) excluded.push(unmodifiedPostalFallback(postalRight.fallbackKeys));
      const selected = await readPublishedTemplate({
        requestType: input.requestType,
        jurisdictionId,
        channel: deliveryChannel,
        ...(excluded.length ? { NOT: excluded } : {}),
      });
      if (!selected) continue;
      // The pilot letter takes precedence only over the shipped generic fallback.
      if (
        !allowPilotTemplate ||
        jurisdictionId !== null ||
        deliveryChannel !== "EMAIL" ||
        selected.template.key !== "generic.suppression" ||
        selected.template.createdById ||
        selected.template.updatedById ||
        selected.version.createdById
      )
        return selected;
      genericSuppression = selected;
    }
  }
  if (postalRight)
    return readPublishedTemplate({
      ...germanyPostalRightTemplateScope(postalRight),
      jurisdictionId: input.jurisdictionId,
    });
  if (!allowPilotTemplate) return null;
  return (
    (await readPublishedTemplate({
      ...PILOT_TEMPLATE_SCOPE,
      jurisdictionId: input.jurisdictionId,
    })) ?? genericSuppression
  );
}

async function readPublishedTemplate(scope: Prisma.RequestTemplateWhereInput) {
  const template = await prisma.requestTemplate.findFirst({
    where: {
      ...scope,
      isActive: true,
      deletedAt: null,
      versions: { some: { status: "PUBLISHED" } },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    include: {
      versions: {
        where: { status: "PUBLISHED" },
        orderBy: { version: "desc" },
        take: 1,
      },
    },
  });
  return template?.versions[0] ? { template, version: template.versions[0] } : null;
}

function templateChannels(channel: RequestChannel): RequestChannel[] {
  return channel === "EMAIL" ? [channel] : [channel, "EMAIL"];
}

/** Resolve the same location, initial types and rule/template channels for both pages. */
export async function getInitialBrokerContext(location: ProfileLocation) {
  const [jurisdictions, rules] = await Promise.all([
    listActiveJurisdictions(),
    listPublishedLegalRules(),
  ]);
  const resolved = resolveJurisdiction(location, jurisdictions, rules);
  const jurisdictionId = resolved.jurisdiction.id;
  const published = await prisma.requestTemplate.findMany({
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
      versions: {
        where: { status: "PUBLISHED", createdById: { not: null } },
        select: { id: true },
        take: 1,
      },
    },
  });
  const pilotPostalTemplate =
    resolved.jurisdiction.code === "DE" &&
    published.find(
      (row) =>
        row.key === SHIPPED_PILOT_TEMPLATE.key &&
        row.jurisdictionId === jurisdictionId &&
        row.requestType === SHIPPED_PILOT_TEMPLATE.requestType &&
        row.channel === SHIPPED_PILOT_TEMPLATE.channel &&
        row.createdById === SHIPPED_PILOT_TEMPLATE.createdById
    );
  const postalRights =
    resolved.jurisdiction.code === "DE" ? Object.values(GERMANY_POSTAL_RIGHTS) : [];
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
    (row) => row !== pilotPostalTemplate && !scopedRightsTemplates.includes(row)
  );
  const postalRightsAvailable = postalRights.filter(
    (right) =>
      scopedRightsTemplates.some(({ key }) => key === right.templateKey) ||
      templates.some(
        (row) =>
          row.requestType === right.requestType &&
          templateChannels("POSTAL").includes(row.channel) &&
          (!right.fallbackKeys.some((key) => key === row.key) ||
            row.createdById !== null ||
            row.updatedById !== null ||
            row.versions.length > 0)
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

type InitialBrokerContext = Awaited<ReturnType<typeof getInitialBrokerContext>>;

function brokerChoiceContext(
  {
    resolved,
    templates,
    pilotPostalTemplateAvailable,
    postalRightsAvailable,
  }: InitialBrokerContext,
  requestType: RequestType,
  emailEnabled: boolean
): BrokerChoiceContext {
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
    jurisdictionId: resolved.jurisdiction.id,
    jurisdictionCode: resolved.jurisdiction.code,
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

async function brokerEmailEnabled() {
  // Mock is simulated and the sandbox provider redirects to the operator.
  return (
    env.ALLOW_EXTERNAL_SENDING &&
    env.EMAIL_PROVIDER === "resend" &&
    (await getSetting("sendingEnabledByAdmin"))
  );
}

export async function selectBrokerChoiceContext(
  initial: InitialBrokerContext,
  requestedType: string | undefined
): Promise<BrokerChoiceContext | null> {
  const requestType =
    initial.types.find((type) => type === requestedType) ?? initial.types[0];
  return requestType
    ? brokerChoiceContext(initial, requestType, await brokerEmailEnabled())
    : null;
}

const directoryListSchema = pageInputSchema.extend({
  jurisdictionId: entityIdSchema.optional(),
  category: z.union([z.literal("all"), brokerCategorySchema]).default("all"),
  search: z.string().trim().max(100).default(""),
});
const POSTAL_MATCHING_PROVENANCE = {
  where: {
    sourceType: "OFFICIAL_PRIVACY_PAGE",
    isDemo: false,
    sourceUrl: {
      in: [
        ...Object.values(GERMANY_POSTAL_SUPPRESSION_SOURCES),
        ...Object.values(GERMANY_POSTAL_RIGHTS).map(({ sourceUrl }) => sourceUrl),
      ],
    },
  },
  select: { sourceUrl: true },
} satisfies Prisma.Broker$seedSourcesArgs;

const DIRECTORY_SELECT = {
  ...BROKER_READINESS_SELECT,
  id: true,
  createdAt: true,
  legalName: true,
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
    .filter((context) => brokerChoice(broker, context, mode, now));
}

function directoryFilters(
  input: z.infer<typeof directoryListSchema>
): Prisma.BrokerWhereInput {
  return {
    deletedAt: null,
    ...(input.category !== "all" ? { category: input.category } : {}),
    ...(input.search
      ? {
          OR: [
            { legalName: { contains: input.search, mode: "insensitive" } },
            { slug: { contains: input.search, mode: "insensitive" } },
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
  let cursor = createdBeforeCursor(input.cursor);
  if (
    !context ||
    (!context.channels.length &&
      !context.pilotPostalTemplateAvailable &&
      !context.postalRightTemplateAvailable)
  )
    return { items: [], selected: [], nextCursor: null };

  const now = new Date();
  const candidates: Prisma.BrokerWhereInput = {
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
  const eligible = (rows: ChoiceRow[]) =>
    rows.flatMap((row) => {
      const choice = brokerChoice(row, context, mode, now);
      return choice ? [{ ...withBrokerReadiness(row, now), choice }] : [];
    });
  const matched: ReturnType<typeof eligible> = [];
  const where = { AND: [candidates, directoryFilters(input)] };
  // A chosen ID can be outside the search results or on an earlier page.
  const selected = ids.length
    ? prisma.broker.findMany({
        where: { ...candidates, id: { in: ids } },
        select: DIRECTORY_SELECT,
      })
    : [];

  // Bound database work even if the preferred contacts on every candidate fail.
  // If we run out of scan capacity, resume after the last checked candidate.
  const batchSize = 100;
  const maxBatches = 3;
  let nextCandidateCursor = null;
  for (
    let batchIndex = 0;
    batchIndex < maxBatches && matched.length <= input.limit;
    batchIndex++
  ) {
    const rows = await prisma.broker.findMany({
      where: { AND: [where, cursor] },
      select: DIRECTORY_SELECT,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: batchSize + 1,
    });
    const batch = cursorPage(rows, batchSize);
    matched.push(...eligible(batch.items));
    nextCandidateCursor = batch.nextCursor;
    if (!nextCandidateCursor) break;
    cursor = createdBeforeCursor(nextCandidateCursor);
  }

  const page = cursorPage(matched, input.limit);
  return {
    ...page,
    nextCursor: page.nextCursor ?? nextCandidateCursor,
    selected: eligible(await selected),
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
      jurisdictionCoverage: true,
      seedSources: POSTAL_MATCHING_PROVENANCE,
    },
  });
}
