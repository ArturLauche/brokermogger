import { expect, it } from "vitest";
import { rehearseMigration } from "../../helpers/migration";

it("preserves existing targets and handled warnings at revision zero on upgrade and replay", async () => {
  await rehearseMigration(
    "20261216020000_deadline_notice_revision",
    async (client, deploy, name) => {
      const target = new Date("2025-03-05T00:30:00Z");
      const user = await client.user.create({ data: { email: `${name}@example.org` } });
      const profile = await client.userProfile.create({
        data: {
          ownerUserId: user.id,
          kind: "SELF",
          consentStatus: "SELF",
          displayName: "Synthetic upgrade profile",
          countryCode: "DE",
        },
      });
      const jurisdiction = await client.jurisdiction.create({
        data: { code: "DE", name: "Synthetic Germany", countryCode: "DE" },
      });
      const broker = await client.broker.create({
        data: {
          slug: name,
          legalName: "Synthetic migration broker",
          category: "PEOPLE_SEARCH",
          isDemoData: true,
          productionSendingEnabled: false,
        },
      });

      const request = await client.removalRequest.create({
        select: { id: true, deadlineAt: true, deadlineWarningForAt: true },
        data: {
          userId: user.id,
          profileId: profile.id,
          brokerId: broker.id,
          jurisdictionId: jurisdiction.id,
          requestType: "ACCESS",
          channel: "POSTAL",
          deadlineAt: target,
          deadlineWarningForAt: target,
          legalBasisText: "Synthetic basis",
        },
      });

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
