import { Prisma } from "@prisma/client";

import { DEMO_BROKER_SENDABILITY_REASON } from "@/lib/brokers/sendable";

import type { PrismaTransaction } from "@/lib/db/client";
import { WAITING_STATUSES } from "@/lib/requests/stateMachine";

const requestLink = { id: true, broker: { select: { legalName: true } } } as const;
const latest = [{ createdAt: "desc" }, { id: "desc" }] as const;
const limit = 8;
const deliveryEventTypes = ["EMAIL_DELIVERED", "EMAIL_FAILED"] as const;

function jsonField(value: Prisma.JsonValue, key: string) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value[key]
    : undefined;
}

function deliveryEmailId(type: string, payload: Prisma.JsonValue) {
  if (type !== "EMAIL_DELIVERED" && type !== "EMAIL_FAILED") return null;
  const id = jsonField(payload, "outboundEmailId");
  return typeof id === "string" ? id : null;
}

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
  const sentRequest: Prisma.RemovalRequestWhereInput = {
    OR: [
      {
        broker: { isDemoData: false },
        manualSubmissions: { some: manual },
        OR: [
          { metadata: { path: ["sendableReasons"], equals: Prisma.AnyNull } },
          {
            NOT: {
              metadata: {
                path: ["sendableReasons"],
                array_contains: [DEMO_BROKER_SENDABILITY_REASON],
              },
            },
          },
        ],
      },
      { outboundEmails: { some: provider } },
    ],
  };
  return { manual, provider, sentRequest };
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
            in: ["CREATED", "RESPONSE_RECEIVED", ...deliveryEventTypes],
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
      payload: true,
      removalRequest: { select: requestLink },
    },
    orderBy: [...latest],
    take: limit,
  });
  const eventRows = events.map(({ payload, ...entry }) => ({
    ...entry,
    outboundEmailId: deliveryEmailId(entry.type, payload),
  }));
  const emailIds = eventRows.flatMap((entry) => entry.outboundEmailId ?? []);
  const eventEmails = emailIds.length
    ? await tx.outboundEmail.findMany({
        where: { id: { in: emailIds }, userId, removalRequest: where },
        select: { id: true, provider: true, removalRequestId: true },
      })
    : [];
  const emailById = new Map(eventEmails.map((email) => [email.id, email]));
  const manual = await tx.manualSubmission.findMany({
    where: { ...evidence.manual, removalRequest: where },
    select: {
      id: true,
      createdAt: true,
      submittedOn: true,
      removalRequest: {
        select: {
          ...requestLink,
          metadata: true,
          broker: { select: { legalName: true, isDemoData: true } },
        },
      },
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
    ...eventRows.map(({ outboundEmailId, ...entry }) => {
      const email = outboundEmailId ? emailById.get(outboundEmailId) : undefined;
      return {
        ...entry,
        kind: "event" as const,
        at: entry.createdAt,
        deliveryProvider:
          email?.removalRequestId === entry.removalRequest.id ? email.provider : null,
      };
    }),
    ...manual.map(({ removalRequest, ...entry }) => {
      const reasons = jsonField(removalRequest.metadata, "sendableReasons");
      return {
        ...entry,
        kind: "manual" as const,
        at: entry.createdAt,
        removalRequest: {
          id: removalRequest.id,
          broker: { legalName: removalRequest.broker.legalName },
        },
        practice:
          removalRequest.broker.isDemoData ||
          (Array.isArray(reasons) && reasons.includes(DEMO_BROKER_SENDABILITY_REASON)),
      };
    }),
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
