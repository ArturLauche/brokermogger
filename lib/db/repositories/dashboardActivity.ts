import type { Prisma } from "@prisma/client";

import type { PrismaTransaction } from "@/lib/db/client";
import { WAITING_STATUSES } from "@/lib/requests/stateMachine";

const requestLink = { id: true, broker: { select: { legalName: true } } } as const;
const latest = [{ createdAt: "desc" }, { id: "desc" }] as const;
const limit = 8;

export function dashboardSubmissionEvidence(userId: string) {
  const manual: Prisma.ManualSubmissionWhereInput = { recordedByUserId: userId };
  const provider: Prisma.OutboundEmailWhereInput = {
    userId,
    purpose: { in: ["BROKER_REQUEST", "BROKER_FOLLOW_UP"] },
    provider: "RESEND",
    dispatchState: "ACCEPTED",
    status: { in: ["SENT", "DELIVERED", "COMPLAINED"] },
    bouncedAt: null,
    sentAt: { not: null },
    OR: [
      { providerMessageId: { not: "" } },
      { reconciledAt: { not: null }, reconciledById: userId },
    ],
  };
  return { manual, provider };
}

/** Each source contributes at most the size of the merged preview. */
export async function listDashboardActivity(
  tx: PrismaTransaction,
  where: Prisma.RemovalRequestWhereInput,
  userId: string,
  evidence: ReturnType<typeof dashboardSubmissionEvidence>
) {
  const events = await tx.removalRequestEvent.findMany({
    where: {
      removalRequest: where,
      OR: [
        {
          type: {
            in: ["CREATED", "RESPONSE_RECEIVED", "EMAIL_DELIVERED", "EMAIL_FAILED"],
          },
        },
        { type: "STATUS_CHANGE", toStatus: { notIn: [...WAITING_STATUSES] } },
      ],
    },
    select: {
      id: true,
      createdAt: true,
      type: true,
      toStatus: true,
      removalRequest: { select: requestLink },
    },
    orderBy: [...latest],
    take: limit,
  });
  const manual = await tx.manualSubmission.findMany({
    where: { ...evidence.manual, removalRequest: where },
    select: {
      id: true,
      createdAt: true,
      submittedOn: true,
      removalRequest: { select: requestLink },
    },
    orderBy: [...latest],
    take: limit,
  });
  const mailSelect = {
    id: true,
    sentAt: true,
    reconciledAt: true,
    provider: true,
    removalRequest: { select: requestLink },
  } as const;
  const mail = await tx.outboundEmail.findMany({
    where: {
      removalRequest: where,
      reconciledAt: null,
      OR: [
        evidence.provider,
        {
          userId,
          purpose: { in: ["BROKER_REQUEST", "BROKER_FOLLOW_UP"] },
          provider: { in: ["MOCK", "SANDBOX"] },
          dispatchState: "ACCEPTED",
          sentAt: { not: null },
        },
      ],
    },
    select: mailSelect,
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    take: limit,
  });
  const reconciled = await tx.outboundEmail.findMany({
    where: { ...evidence.provider, reconciledAt: { not: null }, removalRequest: where },
    select: mailSelect,
    orderBy: [{ reconciledAt: "desc" }, { id: "desc" }],
    take: limit,
  });
  const replies = await tx.brokerResponse.findMany({
    where: {
      userId,
      deletedAt: null,
      confirmedAt: { not: null },
      confirmedById: userId,
      removalRequest: where,
    },
    select: {
      id: true,
      confirmedAt: true,
      classification: true,
      removalRequest: { select: requestLink },
    },
    orderBy: [{ confirmedAt: "desc" }, { id: "desc" }],
    take: limit,
  });
  return [
    ...events.map((entry) => ({ ...entry, kind: "event" as const, at: entry.createdAt })),
    ...manual.map((entry) => ({
      ...entry,
      kind: "manual" as const,
      at: entry.createdAt,
    })),
    ...[...mail, ...reconciled].flatMap((entry) => {
      const at = entry.reconciledAt ?? entry.sentAt;
      return entry.removalRequest && at
        ? [{ ...entry, kind: "mail" as const, removalRequest: entry.removalRequest, at }]
        : [];
    }),
    ...replies.flatMap((entry) =>
      entry.removalRequest && entry.confirmedAt
        ? [
            {
              ...entry,
              kind: "reply" as const,
              at: entry.confirmedAt,
              removalRequest: entry.removalRequest,
            },
          ]
        : []
    ),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime() || b.id.localeCompare(a.id))
    .slice(0, limit);
}
