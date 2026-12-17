import { expect, it } from "vitest";
import { rehearseMigration, legacyPostalRequest } from "../../helpers/migration";

it("preserves existing targets and handled warnings at revision zero on upgrade and replay", async () => {
  await rehearseMigration(
    "20261216020000_deadline_notice_revision",
    async (client, deploy, name) => {
      const target = new Date("2025-03-05T00:30:00Z");
      const { request } = await legacyPostalRequest(client, name, target);
      deploy();
      deploy();
      expect(
        await client.removalRequest.findUniqueOrThrow({
          where: { id: request.id },
          select: {
            id: true,
            deadlineAt: true,
            deadlineWarningForAt: true,
            deadlineRevision: true,
          },
        })
      ).toEqual({ ...request, deadlineRevision: 0 });
    }
  );
}, 120_000);
