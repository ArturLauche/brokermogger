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

/** Narrow known IDs in SQL. Lists also validate the key and payload per row
 * before pagination because the job's target depends on its parent ID. */
export function reportWithOwnedLinks(
  userId: string,
  reportId?: string
): Prisma.ReportWhereInput {
  return {
    ...ownedReportWhere(userId),
    AND: [
      {
        OR: [
          { jobId: null },
          {
            job: {
              relatedUserId: userId,
              type: "GENERATE_REPORT",
              ...(reportId
                ? {
                    idempotencyKey: `report:${reportId}`,
                    payloadJson: { path: ["reportId"], equals: reportId },
                  }
                : {}),
            },
          },
        ],
      },
      { OR: [{ evidenceFileId: null }, { evidenceFile: { userId, kind: "REPORT" } }] },
    ],
  };
}
