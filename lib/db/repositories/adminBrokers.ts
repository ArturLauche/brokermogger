import type { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  brokerCommandSchema,
  reviewDate,
  type brokerEditScope,
  contactCommandSchema,
  coverageCommandSchema,
  sendingCommandSchema,
} from "@/lib/admin/brokerCommands";
import { evaluateBrokerActivation } from "@/lib/brokers/readiness";
import { assertRouteTransition, isReviewedInForceVersion } from "@/lib/brokers/routes";
import { BROKER_REVIEW_INTERVAL_DAYS, reviewCutoff } from "@/lib/catalogue/reviewAge";
import { BROKER_READINESS_SELECT, withBrokerReadiness } from "./brokerReadiness";
import { AppError, NotFoundError } from "@/lib/core/errors";
import { recordAuditOrThrow } from "@/lib/audit/service";
import { appendAuditLogInTransaction } from "./audit";
import { prisma, type PrismaTransaction } from "@/lib/db/client";
import { pageInputSchema, createdBeforeCursor, cursorPage } from "@/lib/pagination";
import type { ActorContext } from "@/lib/permissions/actor";
import { canonicalJson } from "@/lib/security/crypto";
import { requirePermission } from "@/lib/permissions/policy";
import { optionalPublicUrlSchema } from "@/lib/validation/publicUrl";
import { parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";
import { nextRevisionDate } from "./revision";
import { lockAuthorizedAccount } from "./access";

const listSchema = pageInputSchema.extend({
  search: z.string().trim().max(100).default(""),
  status: z
    .enum(["all", "sending", "unverified", "inactive", "real_drafts", "stale"])
    .default("all"),
});

/**
 * D2 coverage review metadata, extended locally because
 * lib/admin/brokerCommands.ts is merged centrally. Fields are optional: when
 * the admin command does not send them the satellite row is left untouched
 * (absence stays fail-closed: requiresLegalReview=true).
 */
const reviewFlag = z.enum(["true", "false"]).transform((value) => value === "true");
const coverageReviewCommandSchema = coverageCommandSchema.extend({
  sourceUrl: optionalPublicUrlSchema.optional(),
  reviewedAt: reviewDate.optional(),
  requiresLegalReview: reviewFlag.optional(),
  legalRuleVersionId: entityIdSchema.or(z.literal("")).optional(),
});
export async function listBrokerAdministration(actor: ActorContext, raw: unknown = {}) {
  requirePermission(actor, "admin:broker:read");
  const input = parseWithSchema(listSchema, raw);
  const now = new Date();
  const cutoff = reviewCutoff(BROKER_REVIEW_INTERVAL_DAYS, now);
  const where: Prisma.BrokerWhereInput = {
    deletedAt: null,
    ...(input.search
      ? {
          OR: [
            { legalName: { contains: input.search, mode: "insensitive" } },
            { slug: { contains: input.search, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(input.status === "real_drafts"
      ? {
          isDemoData: false,
          isActive: false,
          verificationStatus: { in: ["UNVERIFIED", "SOURCE_FOUND"] },
        }
      : {}),
    ...(input.status === "stale"
      ? {
          AND: [
            { isDemoData: false },
            {
              OR: [
                { lastVerifiedAt: null },
                { lastVerifiedAt: { lte: cutoff } },
                { lastVerifiedAt: { gt: now } },
                {
                  contactMethods: {
                    some: {
                      isActive: true,
                      isVerified: true,
                      deletedAt: null,
                      OR: [
                        { verifiedAt: null },
                        { verifiedAt: { lte: cutoff } },
                        { verifiedAt: { gt: now } },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        }
      : {}),
    ...(input.status === "sending"
      ? { productionSendingEnabled: true }
      : input.status === "inactive"
        ? { isActive: false }
        : input.status === "unverified"
          ? { verificationStatus: { in: ["UNVERIFIED", "SOURCE_FOUND"] } }
          : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.broker.findMany({
      where: { AND: [where, createdBeforeCursor(input.cursor)] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit + 1,
      select: {
        ...BROKER_READINESS_SELECT,
        createdAt: true,
        legalName: true,
        category: true,
        verificationStatus: true,
        productionSendingEnabled: true,
        isDemoData: true,
        isActive: true,
      },
    }),
    prisma.broker.count({ where }),
  ]);
  const page = cursorPage(rows, input.limit);
  return {
    ...page,
    items: page.items.map((row) => withBrokerReadiness(row, now)),
    total,
  };
}

export async function getBrokerAdministration(actor: ActorContext, rawId: string) {
  requirePermission(actor, "admin:broker:read");
  const id = parseWithSchema(entityIdSchema, rawId);
  const broker = await prisma.broker.findFirst({
    where: { id, deletedAt: null },
    include: {
      contactMethods: {
        where: { deletedAt: null },
        orderBy: [{ priority: "asc" }, { id: "asc" }],
      },
      jurisdictionCoverage: {
        include: { jurisdiction: { select: { name: true, code: true, isActive: true } } },
        orderBy: { jurisdictionId: "asc" },
      },
      seedSources: { orderBy: { retrievedAt: "desc" } },
    },
  });
  if (!broker) throw new NotFoundError("This broker does not exist.");
  return broker;
}

async function lockBroker(
  tx: PrismaTransaction,
  actor: ActorContext,
  scope: z.infer<typeof brokerEditScope>
) {
  await lockAuthorizedAccount(tx, actor, "admin:broker:manage");
  await tx.$executeRaw`SELECT 1 FROM "Broker" WHERE id = ${scope.brokerId} FOR UPDATE`;
  const broker = await tx.broker.findFirst({
    where: { id: scope.brokerId, deletedAt: null },
  });
  if (!broker) throw new NotFoundError("This broker does not exist.");
  if (broker.updatedAt.toISOString() !== scope.expectedUpdatedAt)
    throw new AppError({
      code: "CONFLICT",
      message:
        "This broker changed in another session. Reload to review its current configuration before saving.",
    });
  return broker;
}

async function translateConflict<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002")
      throw new AppError({
        code: "CONFLICT",
        message:
          "This broker slug or contact method already exists. Edit the existing entry instead.",
      });
    throw error;
  }
}

/**
 * D2: a catalogue edit invalidates the human review of every affected route,
 * mirroring the existing "every catalogue edit disables sending until review"
 * rule. RETIRED routes stay retired (terminal state); UNVERIFIED routes are
 * already reset. Every status write goes through assertRouteTransition (Q4).
 */
async function resetRoutesToUnverified(
  tx: PrismaTransaction,
  actor: ActorContext,
  where: Prisma.BrokerRequestRouteWhereInput,
  reason: "broker" | "contact" | "coverage"
) {
  const routes = await tx.brokerRequestRoute.findMany({
    where: {
      ...where,
      deletedAt: null,
      status: { notIn: ["UNVERIFIED", "RETIRED"] },
    },
    select: {
      id: true,
      status: true,
      reviewedAt: true,
      reviewedBy: true,
      activatedAt: true,
      activatedById: true,
    },
  });
  for (const route of routes) {
    assertRouteTransition(route.status, "UNVERIFIED", "ADMIN");
    await tx.brokerRequestRoute.update({
      where: { id: route.id },
      data: {
        status: "UNVERIFIED",
        reviewedAt: null,
        reviewedBy: null,
        activatedAt: null,
        activatedById: null,
        updatedById: actor.userId,
      },
    });
    // The audit chain retains prior review and activation evidence. Only
    // current evidence belongs in these columns on the operational row.
    const { id, status, ...history } = route;
    await recordAuditOrThrow(
      {
        actor,
        action: "admin.broker_route_invalidated",
        resourceType: "broker_request_route",
        resourceId: id,
        metadata: { reason, from: status, ...history },
      },
      (entry, hash) => appendAuditLogInTransaction(tx, entry, hash)
    );
  }
}

/** Every catalogue edit disables sending until an operator reviews the final configuration. */
export async function saveBrokerRecord(actor: ActorContext, raw: unknown) {
  requirePermission(actor, "admin:broker:manage");
  const {
    brokerId,
    expectedUpdatedAt,
    expectsIdentityDocument,
    accountRequired,
    notarisationRequired,
    verificationInstructions,
    ...command
  } = parseWithSchema(brokerCommandSchema, raw);
  const data = {
    ...command,
    websiteUrl: command.websiteUrl || null,
    sourceUrl: command.sourceUrl || null,
    lastVerifiedAt: command.lastVerifiedAt
      ? new Date(`${command.lastVerifiedAt}T00:00:00Z`)
      : null,
    productionSendingEnabled: false,
    updatedById: actor.userId,
    verificationRequirements: {
      identityDocument: expectsIdentityDocument,
      accountRequired,
      notarised: notarisationRequired,
      notes: verificationInstructions,
    },
  };
  return translateConflict(() =>
    prisma.$transaction(async (tx) => {
      if (brokerId) {
        const current = await lockBroker(tx, actor, { brokerId, expectedUpdatedAt });
        const changesReview = (Object.keys(data) as (keyof typeof data)[]).some(
          (key) =>
            key !== "updatedById" &&
            key !== "productionSendingEnabled" &&
            canonicalJson(current[key]) !== canonicalJson(data[key])
        );
        if (changesReview)
          await resetRoutesToUnverified(tx, actor, { brokerId }, "broker");
        return tx.broker.update({
          where: { id: brokerId },
          data: { ...data, updatedAt: nextRevisionDate(current.updatedAt) },
          select: { id: true, updatedAt: true },
        });
      }
      await lockAuthorizedAccount(tx, actor, "admin:broker:manage");
      return tx.broker.create({
        data: { ...data, createdById: actor.userId },
        select: { id: true, updatedAt: true },
      });
    })
  );
}

export async function saveBrokerContact(actor: ActorContext, raw: unknown) {
  requirePermission(actor, "admin:broker:manage");
  const { brokerId, expectedUpdatedAt, contactId, ...command } = parseWithSchema(
    contactCommandSchema,
    raw
  );
  return translateConflict(() =>
    prisma.$transaction(async (tx) => {
      const current = await lockBroker(tx, actor, { brokerId, expectedUpdatedAt });
      if (
        contactId &&
        !(await tx.brokerContactMethod.findFirst({
          where: { id: contactId, brokerId, deletedAt: null },
          select: { id: true },
        }))
      )
        throw new NotFoundError("This contact does not belong to this broker.");
      if (command.isPreferred)
        await tx.brokerContactMethod.updateMany({
          where: { brokerId, isPreferred: true },
          data: { isPreferred: false, updatedById: actor.userId },
        });
      const data = {
        ...command,
        sourceUrl: command.sourceUrl || null,
        verifiedAt:
          command.isVerified && command.verifiedAt
            ? new Date(`${command.verifiedAt}T00:00:00Z`)
            : null,
        verifiedBy: command.isVerified ? actor.userId : null,
        updatedById: actor.userId,
      };
      if (contactId)
        await tx.brokerContactMethod.update({ where: { id: contactId }, data });
      else
        await tx.brokerContactMethod.create({
          data: { ...data, brokerId, createdById: actor.userId },
        });
      // D2: editing a contact invalidates the review of routes bound to it.
      if (contactId)
        await resetRoutesToUnverified(
          tx,
          actor,
          { brokerId, contactMethodId: contactId },
          "contact"
        );
      return tx.broker.update({
        where: { id: brokerId },
        data: {
          productionSendingEnabled: false,
          updatedById: actor.userId,
          updatedAt: nextRevisionDate(current.updatedAt),
        },
        select: { id: true, updatedAt: true },
      });
    })
  );
}

export async function saveBrokerCoverage(actor: ActorContext, raw: unknown) {
  requirePermission(actor, "admin:broker:manage");
  const {
    brokerId,
    expectedUpdatedAt,
    jurisdictionId,
    sourceUrl,
    reviewedAt,
    requiresLegalReview,
    legalRuleVersionId,
    ...data
  } = parseWithSchema(coverageReviewCommandSchema, raw);
  return prisma.$transaction(async (tx) => {
    const current = await lockBroker(tx, actor, { brokerId, expectedUpdatedAt });
    if (
      !(await tx.jurisdiction.findFirst({
        where: { id: jurisdictionId, ...(data.isActive ? { isActive: true } : {}) },
        select: { id: true },
      }))
    )
      throw new NotFoundError("Choose an active jurisdiction.");

    // D2 write-time rule: an explicitly provided legal-rule binding must be a
    // reviewed in-force version for this jurisdiction that covers every
    // supported request type, and clearing the review flag on a STATUTORY
    // claim requires such a binding. Commands that do not send the new D2
    // fields keep working unchanged; satellite absence stays fail-closed
    // (requiresLegalReview=true) until an explicit human review clears it.
    const now = new Date();
    // B4: load the current coverage row and its satellite under the same
    // broker lock so the RESULTING state (after this edit) can be validated —
    // an omitted-review-fields edit must not leave a cleared STATUTORY claim
    // whose binding no longer supports every resulting request type.
    const existingCoverage = await tx.brokerJurisdictionCoverage.findUnique({
      where: { brokerId_jurisdictionId: { brokerId, jurisdictionId } },
      include: { review: true },
    });
    const boundVersion = legalRuleVersionId
      ? await tx.legalRuleVersion.findFirst({
          where: { id: legalRuleVersionId },
          include: { legalRule: true },
        })
      : null;
    if (legalRuleVersionId && !boundVersion)
      throw new AppError({
        code: "VALIDATION_FAILED",
        message:
          "The selected legal rule version does not exist. Reload and choose a current version.",
      });
    const bindingValid =
      !!boundVersion &&
      data.supportedRequestTypes.every((type) =>
        isReviewedInForceVersion(boundVersion, jurisdictionId, type, now)
      );
    if (boundVersion && !bindingValid)
      throw new AppError({
        code: "VALIDATION_FAILED",
        message:
          "The selected legal rule version is not a reviewed in-force version for this jurisdiction and these request types.",
      });

    // Resulting review state after this edit: supplied fields win, otherwise
    // the pre-existing satellite state carries over untouched.
    if (
      existingCoverage?.review?.requiresLegalReview === false &&
      requiresLegalReview === undefined &&
      (existingCoverage.coverageType !== data.coverageType ||
        data.supportedRequestTypes.some(
          (type) => !existingCoverage.supportedRequestTypes.includes(type)
        ))
    ) {
      throw new AppError({
        code: "VALIDATION_FAILED",
        message:
          "A changed coverage claim needs a new review. Confirm the new scope or restore the review flag.",
      });
    }
    const resultingFlag =
      requiresLegalReview !== undefined
        ? requiresLegalReview
        : (existingCoverage?.review?.requiresLegalReview ?? true);
    const resultingBindingId =
      legalRuleVersionId !== undefined
        ? legalRuleVersionId === ""
          ? null
          : boundVersion!.id
        : (existingCoverage?.review?.legalRuleVersionId ?? null);
    let resultingBinding = boundVersion;
    if (legalRuleVersionId === undefined && resultingBindingId) {
      resultingBinding = await tx.legalRuleVersion.findFirst({
        where: { id: resultingBindingId },
        include: { legalRule: true },
      });
    }
    const resultingBindingValid =
      !!resultingBinding &&
      data.supportedRequestTypes.every((type) =>
        isReviewedInForceVersion(resultingBinding, jurisdictionId, type, now)
      );
    // A cleared STATUTORY claim always needs a reviewed in-force binding that
    // supports every RESULTING request type — whether the clearance and
    // binding were supplied now or pre-existed. Reject atomically rather than
    // silently weakening or overwriting operator review.
    if (
      data.coverageType === "STATUTORY" &&
      resultingFlag === false &&
      !resultingBindingValid
    )
      throw new AppError({
        code: "VALIDATION_FAILED",
        message:
          "A STATUTORY claim with a cleared review flag needs a reviewed in-force legal rule version binding that supports every resulting request type. Supply a valid binding or restore the review flag.",
      });

    const reviewMetadata: {
      sourceUrl?: string | null;
      requiresLegalReview?: boolean;
      legalRuleVersionId?: string | null;
      reviewedAt?: Date;
      reviewedBy?: string;
    } = {
      ...(sourceUrl !== undefined ? { sourceUrl: sourceUrl || null } : {}),
      ...(requiresLegalReview !== undefined ? { requiresLegalReview } : {}),
      ...(legalRuleVersionId !== undefined
        ? { legalRuleVersionId: legalRuleVersionId === "" ? null : boundVersion!.id }
        : {}),
    };
    // Clearing the review flag records the acting admin as the reviewer.
    if (requiresLegalReview === false || reviewedAt) {
      reviewMetadata.reviewedAt = reviewedAt ? new Date(`${reviewedAt}T00:00:00Z`) : now;
      reviewMetadata.reviewedBy = actor.userId;
    }

    const coverage = await tx.brokerJurisdictionCoverage.upsert({
      where: { brokerId_jurisdictionId: { brokerId, jurisdictionId } },
      create: { brokerId, jurisdictionId, ...data },
      update: data,
    });
    // D2: review metadata lives on the one-to-one satellite row, written in
    // the same transaction under the same broker lock. Commands that omit
    // every review field leave the satellite untouched; provided fields update
    // only those fields (missing values keep their current state).
    if (Object.keys(reviewMetadata).length > 0) {
      await tx.brokerJurisdictionCoverageReview.upsert({
        where: { coverageId: coverage.id },
        create: { coverageId: coverage.id, ...reviewMetadata },
        update: reviewMetadata,
      });
    }
    // D2: a coverage edit invalidates the review of this jurisdiction's routes.
    await resetRoutesToUnverified(tx, actor, { brokerId, jurisdictionId }, "coverage");
    return tx.broker.update({
      where: { id: brokerId },
      data: {
        productionSendingEnabled: false,
        updatedById: actor.userId,
        updatedAt: nextRevisionDate(current.updatedAt),
      },
      select: { id: true, updatedAt: true },
    });
  });
}

export async function changeBrokerSending(actor: ActorContext, raw: unknown) {
  requirePermission(actor, "admin:broker:manage");
  const command = parseWithSchema(sendingCommandSchema, raw);
  return prisma.$transaction(async (tx) => {
    const broker = await lockBroker(tx, actor, command);
    if (command.enabled) {
      const contactMethods = await tx.brokerContactMethod.findMany({
        where: { brokerId: broker.id, isActive: true, deletedAt: null },
      });
      const jurisdictionCoverage = await tx.brokerJurisdictionCoverage.findMany({
        where: {
          brokerId: broker.id,
          isActive: true,
          supportedRequestTypes: { isEmpty: false },
          coverageType: { in: ["STATUTORY", "VOLUNTARY_OPT_OUT"] },
          jurisdiction: { isActive: true },
        },
        include: { jurisdiction: { select: { isActive: true } } },
      });
      const decision = evaluateBrokerActivation({
        ...broker,
        contactMethods,
        jurisdictionCoverage,
      });
      if (!decision.sendable)
        throw new AppError({
          code: "BROKER_NOT_SENDABLE",
          message: decision.reasons.join(" "),
        });
    }
    const updated = await tx.broker.update({
      where: { id: broker.id },
      data: {
        productionSendingEnabled: command.enabled,
        updatedById: actor.userId,
        updatedAt: nextRevisionDate(broker.updatedAt),
      },
      select: { id: true, updatedAt: true },
    });
    await recordAuditOrThrow(
      {
        actor,
        action: "admin.broker_production_sending_changed",
        resourceType: "broker",
        resourceId: updated.id,
      },
      (entry, hash) => appendAuditLogInTransaction(tx, entry, hash)
    );
    return updated;
  });
}
