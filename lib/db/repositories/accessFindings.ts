import { lockRequestProof } from "./evidenceScope";
import { dateInTimeZone, formatIsoDate } from "@/lib/format/datetime";
import { recordAuditOrThrow } from "@/lib/audit/service";
import { assertCurrentProfileConsent } from "@/lib/consent/current";
import { AppError, NotFoundError } from "@/lib/core/errors";
import { prisma, type PrismaTransaction } from "@/lib/db/client";
import type { ActorContext } from "@/lib/permissions/actor";
import { readResponseContent } from "@/lib/responses/content";
import { findingIsCurrent, findingSchema } from "@/lib/responses/findings";
import { parseWithSchema } from "@/lib/validation/form";
import { appendAuditLogInTransaction } from "./audit";
import { requirePermission } from "@/lib/permissions/policy";
import { entityIdSchema } from "@/lib/validation/ids";
import {
  accessFindingBlocker,
  findingEligibility,
  findingSelect,
  readFinding,
  sealOutcome,
  visibleFindingSource,
} from "./findingSource";
import { loadRequestForDecision } from "./requestDecision";
import { appendRequestEventInTx } from "./requests";
import { ownedResponseInTx } from "./responses";

function conflict(message: string): never {
  throw new AppError({ code: "CONFLICT", message });
}

/** Serialize review, correction, erasure and revocation on the existing account lock. */
export async function recordAccessFinding(actor: ActorContext, raw: unknown) {
  const input = parseWithSchema(findingSchema, raw);
  return prisma.$transaction(async (tx) => {
    const response = await ownedResponseInTx(
      tx,
      actor,
      input.responseId,
      "response:confirm"
    );
    if (response.removalRequestId !== input.requestId)
      throw new NotFoundError("This reply does not belong to that request.");
    const request = await loadRequestForDecision(
      tx,
      actor,
      input.requestId,
      "request:recordOutcome"
    );
    assertCurrentProfileConsent(request.profile);
    if (response.classificationRevision !== input.expectedReviewRevision)
      conflict(
        "The reply review changed. Reload the reply and check the new classification."
      );

    const content = readResponseContent(response);
    let sourceFileId: string | null = null;
    if ((!content.body.trim() || content.previewOnly) && response.evidenceFileId) {
      const file = await lockRequestProof(tx, request, response.evidenceFileId);
      sourceFileId = file?.id ?? null;
    }
    const blocker = await accessFindingBlocker(
      tx,
      request,
      response,
      Boolean((content.body.trim() && !content.previewOnly) || sourceFileId)
    );
    if (blocker) conflict(blocker);

    const latest = await tx.accessFinding.findFirst({
      where: { responseId: response.id },
      orderBy: { revision: "desc" },
      select: findingSelect,
    });
    const revision = (latest?.revision ?? 0) + 1;
    const same =
      latest &&
      findingIsCurrent(response, latest) &&
      readFinding(latest).outcome === input.outcome;
    if ((latest?.revision ?? 0) !== input.expectedFindingRevision) {
      if (same && latest.revision === input.expectedFindingRevision + 1) return;
      conflict("The finding changed. Reload the reply before making a correction.");
    }
    if (same) return;
    if (
      input.outcome === "UNCONFIRMED" &&
      (!latest || !findingIsCurrent(response, latest))
    )
      conflict("This reply has no current finding to withdraw.");

    const event = await appendRequestEventInTx(tx, {
      removalRequestId: request.id,
      type: latest ? "CORRECTION" : "NOTE",
      fromStatus: request.status,
      toStatus: request.status,
      actorType: "USER",
      actorUserId: actor.userId,
      message: latest
        ? "The account holder corrected an access finding."
        : "The account holder recorded an access finding.",
      payload: {
        responseId: response.id,
        revision,
        reviewRevision: response.classificationRevision,
      },
      ...(latest ? { correctsEventId: latest.id } : {}),
    });
    await tx.accessFinding.create({
      data: {
        id: event.id,
        responseId: response.id,
        revision,
        reviewRevision: response.classificationRevision,
        sourceFileId,
        outcomeEnc: sealOutcome(event.id, input.outcome),
      },
    });
    await recordAuditOrThrow(
      {
        actor,
        action: "broker_response.finding_recorded",
        resourceType: "broker_response",
        resourceId: response.id,
        metadata: { revision, eventId: event.id },
      },
      (entry, hash) => appendAuditLogInTransaction(tx, entry, hash)
    );
  });
}

/** Report each source independently. Different replies can give different answers. */
export async function listRequestFindings(actor: ActorContext, rawId: string) {
  requirePermission(actor, "response:read", { ownerUserId: actor.userId });
  const requestId = parseWithSchema(entityIdSchema, rawId);
  const scope = {
    event: { removalRequestId: requestId, actorUserId: actor.userId },
    ...visibleFindingSource(actor.userId, requestId),
  };
  // A manually recorded date has no time of day. Each ordered stream can
  // contribute at most three rows to the combined result.
  const read = (tx: PrismaTransaction, manual: boolean) =>
    tx.brokerResponse.findMany({
      where: {
        userId: actor.userId,
        deletedAt: null,
        removalRequestId: requestId,
        accessFindings: { some: scope },
        receivedOn: manual ? { not: null } : null,
      },
      select: {
        id: true,
        brokerId: true,
        userId: true,
        confirmedAt: true,
        confirmedById: true,
        classification: true,
        receivedOnTimezone: true,
        classificationRevision: true,
        classificationSinceRevision: true,
        receivedOn: true,
        receivedAt: true,

        accessFindings: {
          where: scope,
          select: findingSelect,
          orderBy: { revision: "desc" },
          take: 1,
        },
      },
      orderBy: [
        ...(manual ? [{ receivedOn: "desc" as const }] : []),
        { receivedAt: "desc" },
        { id: "desc" },
      ],
      take: 3,
    });
  return prisma.$transaction(
    async (tx) => {
      const request = await tx.removalRequest.findFirst({
        where: {
          id: requestId,
          userId: actor.userId,
          requestType: "ACCESS",
          deletedAt: null,
          user: { status: "ACTIVE", deletedAt: null, deletionRequestedAt: null },
          profile: { ownerUserId: actor.userId, deletedAt: null },
        },
        select: {
          id: true,
          userId: true,
          requestType: true,
          brokerId: true,
          broker: { select: { isDemoData: true } },
          deadlineSnapshotId: true,
          deadlineBasis: true,
          sentAt: true,
          metadata: true,
          user: { select: { timezone: true } },
        },
      });
      if (!request) return [];
      const manual = await read(tx, true);
      const inbound = await read(tx, false);
      if (!manual.length && !inbound.length) return [];
      const check = await findingEligibility(tx, request);
      const rows = [...manual, ...inbound]
        .map((row) => ({
          row,
          day: row.receivedOn
            ? formatIsoDate(row.receivedOn)
            : dateInTimeZone(row.receivedAt, request.user.timezone),
        }))
        .sort(
          (a, b) =>
            b.day.localeCompare(a.day) ||
            b.row.receivedAt.getTime() - a.row.receivedAt.getTime() ||
            b.row.id.localeCompare(a.row.id)
        )
        .slice(0, 3)
        .map((item) => item.row);
      return rows.flatMap((row) => {
        const latest = row.accessFindings[0];
        if (!latest || row.brokerId !== request.brokerId) return [];
        return [
          {
            responseId: row.id,
            receivedOn: row.receivedOn,
            receivedAt: row.receivedAt,
            // The visibility predicate already requires retained proof for a
            // file-only source. Avoid fetching or decrypting private reply bodies.
            finding:
              !check(row, true) && findingIsCurrent(row, latest)
                ? readFinding(latest)
                : null,
          },
        ];
      });
    },
    { isolationLevel: "RepeatableRead" }
  );
}
