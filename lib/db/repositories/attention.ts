import type { Prisma } from "@prisma/client";
import { ValidationError } from "@/lib/core/errors";
import { readTimeCursor, timeCursor } from "@/lib/pagination";
import { NEEDS_USER_ACTION_STATUSES } from "@/lib/requests/stateMachine";
import { pendingOutcome } from "./followUpGuard";

type Scope = Prisma.RemovalRequestWhereInput;
type Anchor = { id: string; updatedAt: Date; deadlineAt: Date | null };

export function attentionScope(userId: string) {
  const pendingReply: Prisma.BrokerResponseWhereInput = {
    userId,
    deletedAt: null,
    OR: [
      { confirmedAt: null },
      {
        ...pendingOutcome,
        removalRequest: {
          sentAt: { not: null },
          status: { notIn: ["COMPLETED", "CLOSED"] },
        },
      },
    ],
  };
  const action: Scope = { status: { in: [...NEEDS_USER_ACTION_STATUSES] } };
  const reply: Scope = { responses: { some: pendingReply } };
  const verification: Scope = { status: "BROKER_REQUESTED_VERIFICATION" };
  const timeSensitive: Scope = {
    OR: [
      {
        status: { in: ["NO_RESPONSE", "ESCALATION_RECOMMENDED", "PARTIALLY_COMPLETED"] },
      },
      { sentAt: { not: null }, deadlineAt: { not: null } },
    ],
  };
  const filter: Scope = { OR: [action, reply] };
  // Disjoint tiers keep the first five and every subsequent task page aligned.
  const tiers: Scope[] = [
    reply,
    { AND: [verification, { NOT: reply }] },
    { AND: [timeSensitive, { NOT: [reply, verification] }] },
    { NOT: [reply, verification, timeSensitive] },
  ];
  return { filter, tiers, pendingReply };
}

function parseAnchor(value: string | undefined) {
  const cursor = readTimeCursor(value);
  if (!cursor) return null;
  const match = /^([0-3]):(-?\d{1,16}|none):([A-Za-z0-9_-]+)$/.exec(cursor.id);
  if (!match) throw new ValidationError("Open the first page of tasks and try again.");
  const deadlineAt = match[2] === "none" ? null : new Date(Number(match[2]));
  if (deadlineAt && !Number.isFinite(deadlineAt.getTime()))
    throw new ValidationError("Invalid task page.");
  return { tier: Number(match[1]), deadlineAt, updatedAt: cursor.date, id: match[3]! };
}

function after({ deadlineAt, updatedAt, id }: Anchor): Scope {
  return {
    OR: [
      ...(deadlineAt ? [{ deadlineAt: { gt: deadlineAt } }, { deadlineAt: null }] : []),
      { deadlineAt, updatedAt: { gt: updatedAt } },
      { deadlineAt, updatedAt, id: { gt: id } },
    ],
  };
}

// Bounded database reads over the caller's ownership-scoped, repeatable-read
// transaction. Sort before taking a page; never rank an already-limited sample.
export async function priorityPage<T extends Anchor>(
  scope: ReturnType<typeof attentionScope>,
  ownerAndFilters: Scope,
  limit: number,
  cursor: string | undefined,
  read: (args: {
    where: Scope;
    take: number;
    orderBy: Prisma.RemovalRequestOrderByWithRelationInput[];
  }) => Promise<T[]>
) {
  const anchor = parseAnchor(cursor);
  const items: T[] = [];
  let nextCursor: string | null = null;
  for (let tier = anchor?.tier ?? 0; tier < scope.tiers.length; tier++) {
    const rows = await read({
      where: {
        AND: [
          ownerAndFilters,
          scope.filter,
          scope.tiers[tier]!,
          ...(tier === anchor?.tier ? [after(anchor)] : []),
        ],
      },
      take: limit + 1 - items.length,
      orderBy: [
        { deadlineAt: { sort: "asc", nulls: "last" } },
        { updatedAt: "asc" },
        { id: "asc" },
      ],
    });
    for (const row of rows) {
      if (items.length === limit) return { items, nextCursor };
      items.push(row);
      if (items.length === limit)
        nextCursor = timeCursor(
          `${tier}:${row.deadlineAt?.getTime() ?? "none"}:${row.id}`,
          row.updatedAt
        );
    }
  }
  return { items, nextCursor: null };
}
