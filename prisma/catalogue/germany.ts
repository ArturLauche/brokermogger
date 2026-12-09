import type { PrismaClient } from "@prisma/client";
import { recordAuditOrThrow } from "@/lib/audit/service";
import { appendAuditLogInTransaction } from "@/lib/db/repositories/audit";
import { systemActor } from "@/lib/permissions/actor";
import { canonicalJson, sha256Hex } from "@/lib/security/crypto";
import { GERMANY_BROKER_PILOT } from "../seeds/data/germany-brokers";
import { GERMANY_POSTAL_SUPPRESSION_TEMPLATE as template } from "../seeds/data/templates";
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

const transition = "germany-postal-suppression-v2";

async function planPostalTemplate(
  tx: Parameters<typeof lockTemplateSeedScope>[0],
  jurisdictionId: string,
  lock: boolean
) {
  // These are the existing template lookup scopes for a Germany postal letter.
  const scopes = [
    { jurisdictionId, channel: "POSTAL" },
    { jurisdictionId, channel: "EMAIL" },
    { jurisdictionId: null, channel: "POSTAL" },
    { jurisdictionId: null, channel: "EMAIL" },
  ] as const;
  if (lock) {
    for (const { jurisdictionId, channel } of scopes)
      await lockTemplateSeedScope(
        tx,
        { requestType: template.requestType, channel },
        jurisdictionId
      );
    await lockTemplateSeedKey(tx, template.key);
  }
  const existing = await tx.requestTemplate.findFirst({
    where: {
      OR: [
        // A retired or edited pilot key still belongs to the operator.
        { key: template.key },
        {
          requestType: template.requestType,
          isActive: true,
          deletedAt: null,
          versions: { some: { status: "PUBLISHED" } },
          AND: [
            { OR: [...scopes] },
            {
              // The shipped generic EMAIL fallback can yield to the postal letter.
              // Preserve any operator-published choice in the compatible scopes.
              OR: [
                { key: { not: "generic.suppression" } },
                { createdById: { not: null } },
                { updatedById: { not: null } },
                {
                  versions: { some: { status: "PUBLISHED", createdById: { not: null } } },
                },
              ],
            },
          ],
        },
      ],
    },
    select: { id: true, key: true },
    orderBy: { key: "asc" },
  });
  if (existing) return { preserve: existing } as const;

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

/** Install the postal letter and create missing pilot brokers inactive. */
export async function importGermanyCatalogue(
  prisma: PrismaClient,
  connectionString: string,
  apply?: { preview: string }
) {
  const endpoint = catalogueEndpoint(connectionString);
  const entries = GERMANY_BROKER_PILOT.map(sourcedBrokerSeedData);
  return prisma.$transaction(
    async (tx) => {
      if (!apply) await tx.$executeRaw`SET TRANSACTION READ ONLY`;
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

      const existing = await tx.broker.findMany({
        where: { slug: { in: entries.map(({ slug }) => slug) } },
        select: { id: true, slug: true },
        orderBy: { slug: "asc" },
      });
      const occupied = new Set(existing.map(({ slug }) => slug));
      const changes = {
        create: entries.filter(({ slug }) => !occupied.has(slug)),
        preserve: existing.map(({ slug }) => slug),
        template: await planPostalTemplate(tx, jurisdiction.id, Boolean(apply)),
      };
      if (!changes.create.length && "preserve" in changes.template)
        return {
          ...scope,
          status: "no-changes",
          preserve: changes.preserve,
          template: { preserved: changes.template.preserve.key },
        } as const;

      const preview = sha256Hex(
        canonicalJson({ targetIdentity, transition, jurisdiction, existing, changes })
      );
      if (!apply) return { ...scope, status: "eligible", preview, changes } as const;
      if (apply.preview !== preview)
        return {
          ...scope,
          status: "stale",
          reason:
            "The preview does not match this target or catalogue. Run a new dry run.",
        } as const;

      const jurisdictions = new Map([["DE", jurisdiction.id]]);
      if ("create" in changes.template) {
        const installed = await tx.requestTemplate.create({
          data: changes.template.create,
          select: { id: true },
        });
        await recordAuditOrThrow(
          {
            actor: systemActor("catalogue-upgrade"),
            action: "admin.template_created",
            resourceType: "request_template",
            resourceId: installed.id,
            metadata: { transition, key: template.key, publishedVersion: 1 },
          },
          (auditEntry, hash) => appendAuditLogInTransaction(tx, auditEntry, hash)
        );
      }
      for (const entry of changes.create) {
        const broker = await tx.broker.create({
          data: resolveSourcedBrokerCoverage(entry, jurisdictions),
          select: { id: true },
        });
        await recordAuditOrThrow(
          {
            actor: systemActor("catalogue-upgrade"),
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
        created: changes.create.map(({ slug }) => slug),
        preserve: changes.preserve,
        template:
          "create" in changes.template
            ? { created: template.key }
            : { preserved: changes.template.preserve.key },
      } as const;
    },
    { isolationLevel: apply ? "ReadCommitted" : "RepeatableRead" }
  );
}
