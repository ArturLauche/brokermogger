import type { PrismaClient } from "@prisma/client";
import { recordAuditOrThrow } from "@/lib/audit/service";
import { appendAuditLogInTransaction } from "@/lib/db/repositories/audit";
import { systemActor } from "@/lib/permissions/actor";
import { canonicalJson, sha256Hex } from "@/lib/security/crypto";
import { GERMANY_BROKER_PILOT } from "../seeds/data/germany-brokers";
import {
  lockBrokerSeedSlot,
  resolveSourcedBrokerCoverage,
  sourcedBrokerSeedData,
} from "../seeds/realBrokers";
import { catalogueEndpoint, catalogueTargetIdentity } from "./databaseTarget";

const transition = "germany-postal-suppression-v1";

/** Create missing pilot entries inactive. A slug already owned by the instance is left alone. */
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
      };
      if (!changes.create.length)
        return { ...scope, status: "no-changes", preserve: changes.preserve } as const;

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
      } as const;
    },
    { isolationLevel: apply ? "ReadCommitted" : "RepeatableRead" }
  );
}
