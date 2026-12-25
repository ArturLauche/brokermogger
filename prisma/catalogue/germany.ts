import { expandShippedFallbackKeys } from "@/lib/templates/locales";
import { templateScopes } from "@/lib/templates/scopes";
import type { CatalogueApply as Apply } from "@/lib/catalogue/packs/registry";
import { lockAuthorizedAccount } from "@/lib/db/repositories/access";
import type { PrismaClient } from "@prisma/client";
import { recordAuditOrThrow } from "@/lib/audit/service";
import { appendAuditLogInTransaction } from "@/lib/db/repositories/audit";
import {
  GERMANY_POSTAL_RIGHTS,
  type GermanyPostalRight,
} from "@/lib/brokers/requirements";
import { systemActor } from "@/lib/permissions/actor";
import { canonicalJson, sha256Hex } from "@/lib/security/crypto";
import {
  planGermanyPostalLetter,
  unmodifiedPostalFallback,
} from "@/lib/templates/germanyPostal";
import { GERMANY_BROKER_PILOT } from "../seeds/data/germany-brokers";
import { GERMANY_POSTAL_RIGHTS_BROKERS } from "../seeds/data/germany-postal-rights";
import {
  GERMANY_POSTAL_RIGHTS_TEMPLATES,
  GERMANY_POSTAL_SUPPRESSION_TEMPLATE,
  type RequestTemplateSeed,
} from "../seeds/data/templates";
import type { ReviewedPostalBrokerSeed } from "../seeds/data/real-brokers";
import {
  lockBrokerSeedSlot,
  resolveSourcedBrokerCoverage,
  sourcedBrokerSeedData,
} from "../seeds/realBrokers";
import {
  lockTemplateSeedKey,
  lockTemplateSeedScope,
  templateSeedData,
} from "../seeds/templates";
import { catalogueEndpoint, catalogueTargetIdentity } from "./databaseTarget";

async function planPostalTemplate(
  tx: Parameters<typeof lockTemplateSeedScope>[0],
  jurisdictionId: string,
  lock: boolean,
  { template, right }: PostalTemplate
) {
  const scopes = templateScopes(jurisdictionId, "POSTAL");
  if (lock) {
    for (const { jurisdictionId, channel } of scopes)
      await lockTemplateSeedScope(
        tx,
        { requestType: template.requestType, channel },
        jurisdictionId
      );
    await lockTemplateSeedKey(tx, template.key);
  }
  if (right) {
    const plan = await planGermanyPostalLetter(tx, jurisdictionId, right);
    if (plan.kind === "effective")
      return {
        preserve: { id: plan.template.id, key: plan.template.key },
        published: { version: plan.version.version, checksum: plan.version.checksum },
      } as const;
    if (plan.kind === "blocked")
      return { blocked: { key: plan.key, reason: plan.reason } } as const;
  } else {
    const existing = await tx.requestTemplate.findFirst({
      where: {
        OR: [
          { key: template.key },
          {
            requestType: template.requestType,
            isActive: true,
            deletedAt: null,
            versions: { some: { status: "PUBLISHED" } },
            AND: [
              { OR: [...scopes] },
              {
                NOT: unmodifiedPostalFallback(
                  expandShippedFallbackKeys(["generic.suppression"])
                ),
              },
            ],
          },
        ],
      },
      select: { id: true, key: true },
      orderBy: { key: "asc" },
    });
    if (existing) return { preserve: existing } as const;
  }

  const { parent, version } = templateSeedData(template, jurisdictionId);
  return {
    create: {
      ...parent,
      key: template.key,
      isActive: template.isActive,
      versions: { create: version },
    },
  } as const;
}

type PostalTemplate = { template: RequestTemplateSeed; right?: GermanyPostalRight };
type TemplatePlan = Awaited<ReturnType<typeof planPostalTemplate>>;
type TemplateResult =
  | { created: string }
  | { preserved: string; published?: { version: number; checksum: string } }
  | { blocked: { key: string; reason: string } };
type ExistingTemplatePlan = Exclude<TemplatePlan, { create: object }>;

function reportExistingTemplate(plan: ExistingTemplatePlan): TemplateResult {
  if (plan.blocked) return { blocked: plan.blocked };
  return {
    preserved: plan.preserve.key,
    ...(plan.published ? { published: plan.published } : {}),
  };
}

/** Keep the pilot command and its preview payload compatible with existing installs. */
export function importGermanyCatalogue(
  prisma: PrismaClient,
  connectionString: string,
  apply?: Apply
) {
  return importPostalPack(prisma, connectionString, apply, {
    transition: "germany-postal-suppression-v2",
    brokers: GERMANY_BROKER_PILOT,
    templates: [
      {
        template: GERMANY_POSTAL_SUPPRESSION_TEMPLATE,
      },
    ],
    previewTemplates: ([template]) => ({ template: template! }),
    reportTemplates: ([template]) => ({ template: template! }),
  });
}

export function importGermanyPostalRightsCatalogue(
  prisma: PrismaClient,
  connectionString: string,
  apply?: Apply
) {
  return importPostalPack(prisma, connectionString, apply, {
    transition: "germany-postal-rights-v2",
    brokers: GERMANY_POSTAL_RIGHTS_BROKERS,
    templates: (["access", "erasure"] as const).map((right) => ({
      template: GERMANY_POSTAL_RIGHTS_TEMPLATES[right],
      right: GERMANY_POSTAL_RIGHTS[right],
    })),
    previewTemplates: (templates) => ({ templates }),
    reportTemplates: (templates) => ({ templates }),
  });
}

async function importPostalPack<Preview, Report>(
  prisma: PrismaClient,
  connectionString: string,
  apply: Apply | undefined,
  {
    transition,
    brokers,
    templates,
    previewTemplates,
    reportTemplates,
  }: {
    transition: string;
    brokers: readonly ReviewedPostalBrokerSeed[];
    templates: readonly PostalTemplate[];
    previewTemplates: (templates: TemplatePlan[]) => Preview;
    reportTemplates: (templates: TemplateResult[]) => Report;
  }
) {
  const endpoint = catalogueEndpoint(connectionString);
  const entries = brokers.map(sourcedBrokerSeedData);
  return prisma.$transaction(
    async (tx) => {
      if (!apply) await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      // Only local CLI calls omit the operator. Web commands supply the session
      // actor separately from the validated form and cannot opt into system authority.
      const actor = apply?.operator
        ? await lockAuthorizedAccount(
            tx,
            apply.operator,
            "admin:broker:manage",
            "admin:template:manage"
          )
        : systemActor("catalogue-upgrade");
      const targetIdentity = await catalogueTargetIdentity(tx, endpoint);
      const scope = { transition, target: `db-${targetIdentity.slice(0, 12)}` };
      if (apply) {
        await tx.$executeRaw`SELECT 1 FROM "Jurisdiction" WHERE code = 'DE' FOR SHARE`;
        for (const { slug } of entries) await lockBrokerSeedSlot(tx, slug);
      }

      const jurisdiction = await tx.jurisdiction.findUnique({
        where: { code: "DE" },
        select: { id: true, countryCode: true, region: true, isActive: true },
      });
      if (
        !jurisdiction?.isActive ||
        jurisdiction.countryCode !== "DE" ||
        jurisdiction.region !== null
      )
        return {
          ...scope,
          status: "conflict",
          reason: "The active Germany jurisdiction (DE) must be present before import.",
        } as const;

      // This describes record presence only. It never grants preparation or sending.
      const installed = await tx.broker.findMany({
        where: { slug: { in: entries.map((entry) => entry.slug) } },
        orderBy: { slug: "asc" },
        select: {
          id: true,
          slug: true,
          deletedAt: true,
          isDemoData: true,
          requestRoutes: {
            where: {
              jurisdictionId: jurisdiction.id,
              deletedAt: null,
              status: { not: "RETIRED" },
            },
            select: { requestType: true, channel: true },
          },
          jurisdictionCoverage: {
            where: { jurisdictionId: jurisdiction.id },
            select: { review: { select: { requiresLegalReview: true } } },
          },
        },
      });
      const existing = installed.map(({ id, slug }) => ({ id, slug }));
      const missing = brokers
        .filter(({ slug, routeSeed }) => {
          const row = installed.find(
            (candidate) =>
              candidate.slug === slug && !candidate.deletedAt && !candidate.isDemoData
          );
          return (
            !row?.requestRoutes.some(
              (route) =>
                route.channel === routeSeed?.channel &&
                route.requestType === routeSeed.requestType
            ) || row.jurisdictionCoverage[0]?.review?.requiresLegalReview !== false
          );
        })
        .map((entry) => entry.slug);
      const backfill = missing.length
        ? {
            status: "pending" as const,
            missing,
            previewCommand: "npx tsx scripts/backfill-broker-routes.ts",
          }
        : { status: "complete" as const, missing, previewCommand: null };
      const occupied = new Set(existing.map(({ slug }) => slug));
      const create = entries.filter(({ slug }) => !occupied.has(slug));
      const preserve = existing.map(({ slug }) => slug);
      const plans: TemplatePlan[] = [];
      for (const template of templates)
        plans.push(
          await planPostalTemplate(tx, jurisdiction.id, Boolean(apply), template)
        );
      if (!create.length && plans.every((plan) => plan.create === undefined))
        return {
          ...scope,
          status: "no-changes",
          backfill,
          preserve,
          ...reportTemplates(plans.map(reportExistingTemplate)),
        } as const;

      const changes = { create, preserve, ...previewTemplates(plans) };
      const preview = sha256Hex(
        canonicalJson({ targetIdentity, transition, jurisdiction, existing, changes })
      );
      if (!apply)
        return { ...scope, status: "eligible", preview, changes, backfill } as const;
      if (apply.preview !== preview)
        return {
          ...scope,
          status: "stale",
          reason:
            "The preview does not match this target or catalogue. Run a new dry run.",
        } as const;

      const jurisdictions = new Map([["DE", jurisdiction.id]]);
      const templateResults: TemplateResult[] = [];
      for (const plan of plans) {
        if (!plan.create) {
          templateResults.push(reportExistingTemplate(plan));
          continue;
        }
        const installed = await tx.requestTemplate.create({
          data: plan.create,
          select: { id: true },
        });
        const { key } = plan.create;
        await recordAuditOrThrow(
          {
            actor,
            action: "admin.template_created",
            resourceType: "request_template",
            resourceId: installed.id,
            metadata: { transition, key, publishedVersion: 1 },
          },
          (auditEntry, hash) => appendAuditLogInTransaction(tx, auditEntry, hash)
        );
        templateResults.push({ created: key });
      }
      for (const entry of create) {
        const broker = await tx.broker.create({
          data: resolveSourcedBrokerCoverage(entry, jurisdictions),
          select: { id: true },
        });
        await recordAuditOrThrow(
          {
            actor,
            action: "admin.broker_catalogue_upgraded",
            resourceType: "broker",
            resourceId: broker.id,
            metadata: { transition, slug: entry.slug },
          },
          (auditEntry, hash) => appendAuditLogInTransaction(tx, auditEntry, hash)
        );
      }
      return {
        ...scope,
        status: "applied",
        backfill,
        created: create.map(({ slug }) => slug),
        preserve,
        ...reportTemplates(templateResults),
      } as const;
    },
    { isolationLevel: apply ? "ReadCommitted" : "RepeatableRead" }
  );
}
