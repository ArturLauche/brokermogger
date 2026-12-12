import type { Prisma } from "@prisma/client";
import { activeAccount } from "./access";

/** A historical report may cover all profiles. Never follow a foreign profile. */
export function ownedReportWhere(userId: string): Prisma.ReportWhereInput {
  return {
    userId,
    deletedAt: null,
    user: activeAccount,
    OR: [{ profileId: null }, { profile: { ownerUserId: userId, deletedAt: null } }],
  };
}

/** Jobs can be absent on historical reports. A present link must belong to this account. */
export function reportWithOwnedLinks(userId: string): Prisma.ReportWhereInput {
  return {
    ...ownedReportWhere(userId),
    AND: [
      {
        OR: [
          { jobId: null },
          { job: { relatedUserId: userId, type: "GENERATE_REPORT" } },
        ],
      },
      { OR: [{ evidenceFileId: null }, { evidenceFile: { userId, kind: "REPORT" } }] },
    ],
  };
}
