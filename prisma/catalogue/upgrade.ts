import type { Prisma, PrismaClient } from "@prisma/client";
import { recordAuditOrThrow } from "@/lib/audit/service";
import { appendAuditLogInTransaction } from "@/lib/db/repositories/audit";
import { canonicalJson, sha256Hex } from "@/lib/security/crypto";
import { systemActor } from "@/lib/permissions/actor";
import { lockBrokerSeedSlot } from "../seeds/realBrokers";
import { catalogueEndpoint, catalogueTargetIdentity } from "./databaseTarget";
import { LEGACY_LIVERAMP } from "./legacyLiveRamp";
import {
  changedFields,
  changedValues,
  legacy,
  LIVERAMP_UPGRADE,
  reviewedConfiguration,
  withoutRowMetadata,
} from "./liveramp";

export const CATALOGUE_UPGRADE_SLUG = LEGACY_LIVERAMP.slug;

const include = {
  aliases: { orderBy: { id: "asc" } },
  contactMethods: { orderBy: { id: "asc" } },
  jurisdictionCoverage: {
    orderBy: { id: "asc" },
    include: {
      jurisdiction: {
        select: {
          code: true,
          countryCode: true,
          region: true,
          isActive: true,
          updatedAt: true,
        },
      },
    },
  },
  seedSources: { orderBy: { id: "asc" } },
} as const satisfies Prisma.BrokerInclude;

type RecordState = Prisma.BrokerGetPayload<{ include: typeof include }>;
type Configuration = typeof legacy;

function differences(
  { aliases, contactMethods, jurisdictionCoverage, seedSources, ...broker }: RecordState,
  expected: Configuration
): string[] {
  const issues = changedFields(withoutRowMetadata(broker), expected.broker).map(
    ({ field }) => `broker.${field} differs`
  );
  if (aliases.length) issues.push("Unexpected aliases exist.");
  if (contactMethods.length !== 1)
    issues.push("Expected exactly one contact, including archived contacts.");
  else {
    issues.push(
      ...changedFields(withoutRowMetadata(contactMethods[0]!), expected.contact).map(
        ({ field }) => `contact.${field} differs`
      )
    );
  }
  if (
    canonicalJson(seedSources.map(withoutRowMetadata)) !==
    canonicalJson(expected.provenance)
  )
    issues.push("The provenance rows differ.");
  const coverage = Object.fromEntries(
    jurisdictionCoverage.map(({ jurisdiction, jurisdictionId: _id, ...row }) => [
      jurisdiction.code,
      withoutRowMetadata(row),
    ])
  );
  if (canonicalJson(coverage) !== canonicalJson(expected.coverage))
    issues.push("The coverage codes or coverage fields differ.");
  if (
    jurisdictionCoverage.some(
      ({ jurisdiction }) =>
        jurisdiction.countryCode !== "US" ||
        jurisdiction.region !==
          (jurisdiction.code === "US-OTHER" ? null : jurisdiction.code.slice(3)) ||
        (jurisdiction.code === "US-CA" && !jurisdiction.isActive)
    )
  )
    issues.push("The coverage jurisdictions differ or California is inactive.");
  return issues;
}

function reviewedPlan(reviewed: Configuration) {
  const california = "US-CA";
  return {
    broker: changedFields(legacy.broker, reviewed.broker),
    contact: changedFields(legacy.contact, reviewed.contact),
    provenance: changedFields(legacy.provenance[0]!, reviewed.provenance[0]!),
    coverage: {
      [california]: changedFields(
        legacy.coverage[california]!,
        reviewed.coverage[california]!
      ),
      remove: Object.entries(legacy.coverage)
        .filter(([code]) => code !== california)
        .map(([code, before]) => ({ code, before, after: null })),
    },
    sourceUrl: reviewed.broker.sourceUrl,
    productionSendingEnabled: false,
  };
}

/**
 * The CLI runs under deployment database authority. App and seed writes take
 * the broker lock first. Lock existing dependents too so a direct SQL edit
 * cannot slip between the guarded read and the update.
 */
async function lockCatalogue(tx: Prisma.TransactionClient) {
  await lockBrokerSeedSlot(tx, CATALOGUE_UPGRADE_SLUG);
  const { id } =
    (await tx.broker.findUnique({
      where: { slug: CATALOGUE_UPGRADE_SLUG },
      select: { id: true },
    })) ?? {};
  if (!id) return;
  await tx.$executeRaw`SELECT 1 FROM "BrokerAlias" WHERE "brokerId" = ${id} FOR UPDATE`;
  await tx.$executeRaw`SELECT 1 FROM "BrokerContactMethod" WHERE "brokerId" = ${id} FOR UPDATE`;
  await tx.$executeRaw`SELECT 1 FROM "BrokerSeedSource" WHERE "brokerId" = ${id} FOR UPDATE`;
  await tx.$executeRaw`SELECT 1 FROM "BrokerJurisdictionCoverage" WHERE "brokerId" = ${id} FOR UPDATE`;
  await tx.$executeRaw`
    SELECT 1 FROM "Jurisdiction" WHERE id IN (
      SELECT "jurisdictionId" FROM "BrokerJurisdictionCoverage" WHERE "brokerId" = ${id}
    ) ORDER BY id FOR SHARE
  `;
}

async function writeUpgrade(
  tx: Prisma.TransactionClient,
  row: RecordState,
  reviewed: Configuration
) {
  const california = row.jurisdictionCoverage.find(
    ({ jurisdiction }) => jurisdiction.code === "US-CA"
  )!;
  const removed = row.jurisdictionCoverage.filter(({ id }) => id !== california.id);
  await tx.brokerContactMethod.update({
    where: { id: row.contactMethods[0]!.id },
    data: changedValues(legacy.contact, reviewed.contact),
  });
  await tx.brokerSeedSource.update({
    where: { id: row.seedSources[0]!.id },
    data: changedValues(legacy.provenance[0]!, reviewed.provenance[0]!),
  });
  await tx.brokerJurisdictionCoverage.update({
    where: { id: california.id },
    data: changedValues(legacy.coverage["US-CA"]!, reviewed.coverage["US-CA"]!),
  });
  await tx.brokerJurisdictionCoverage.deleteMany({
    where: { id: { in: removed.map(({ id }) => id) }, brokerId: row.id },
  });
  await tx.broker.update({
    where: { id: row.id },
    data: {
      ...changedValues(legacy.broker, reviewed.broker),
      updatedAt: new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1)),
    },
  });
  await recordAuditOrThrow(
    {
      actor: systemActor("catalogue-upgrade"),
      action: "admin.broker_catalogue_upgraded",
      resourceType: "broker",
      resourceId: row.id,
      metadata: {
        transition: LIVERAMP_UPGRADE,
        slug: CATALOGUE_UPGRADE_SLUG,
        coverageRowsRemoved: removed.length,
      },
    },
    (entry, hash) => appendAuditLogInTransaction(tx, entry, hash)
  );
}

/** Only the local command supplies an apply token. A preview uses a read-only snapshot. */
export async function upgradeLiveRampCatalogue(
  prisma: PrismaClient,
  connectionString: string,
  apply?: { preview: string }
) {
  const endpoint = catalogueEndpoint(connectionString);
  const reviewed = reviewedConfiguration();
  return prisma.$transaction(
    async (tx) => {
      if (!apply) await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const targetIdentity = await catalogueTargetIdentity(tx, endpoint);
      const scope = {
        transition: LIVERAMP_UPGRADE,
        slug: CATALOGUE_UPGRADE_SLUG,
        target: `db-${targetIdentity.slice(0, 12)}`,
      };
      if (apply) await lockCatalogue(tx);

      const row = await tx.broker.findUnique({ where: { slug: scope.slug }, include });
      if (!row)
        return {
          ...scope,
          status: "missing",
          reason:
            "No LiveRamp entry exists. The current seed creates it on a fresh installation.",
        } as const;
      if (!differences(row, reviewed).length)
        return {
          ...scope,
          status: "already-current",
          reason: "The entry matches the current reviewed seed.",
        } as const;

      const issues = differences(row, legacy);
      const children = [
        ...row.contactMethods,
        ...row.jurisdictionCoverage,
        ...row.seedSources,
      ];
      if (
        children.some(
          (child) =>
            child.createdAt.getTime() !== row.createdAt.getTime() ||
            child.updatedAt.getTime() !== row.updatedAt.getTime()
        )
      )
        issues.push("The entry and its children do not share the original seed write.");
      if (issues.length) return { ...scope, status: "conflict", issues } as const;

      const changes = reviewedPlan(reviewed);
      const preview = sha256Hex(
        canonicalJson({ ...scope, targetIdentity, row, changes })
      );
      if (!apply) return { ...scope, status: "eligible", preview, changes } as const;
      if (apply.preview !== preview)
        return {
          ...scope,
          status: "stale",
          reason:
            "The preview does not match this target or catalogue revision. Run a new dry run before applying.",
        } as const;
      await writeUpgrade(tx, row, reviewed);
      return { ...scope, status: "applied", changes } as const;
    },
    { isolationLevel: apply ? "ReadCommitted" : "RepeatableRead" }
  );
}
