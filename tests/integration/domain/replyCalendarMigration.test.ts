import { expect, it } from "vitest";
import { rehearseMigration } from "../../helpers/migration";

it("keeps historical reply dates without guessing a timezone on upgrade or replay", async () => {
  await rehearseMigration(
    "20261216010000_record_reply_date_zone",
    async (client, deploy, name) => {
      const user = await client.user.create({
        data: { email: `${name}@example.org`, timezone: "America/Los_Angeles" },
      });
      const day = new Date("2025-03-05");
      const previous = await client.brokerResponse.create({
        data: {
          userId: user.id,
          receivedOn: day,
          receivedAt: new Date("2025-03-05T00:30:00Z"),
        },
        select: { id: true, receivedAt: true, receivedOn: true },
      });
      deploy();
      deploy();
      expect(
        await client.brokerResponse.findUniqueOrThrow({
          where: { id: previous.id },
          select: {
            id: true,
            receivedAt: true,
            receivedOn: true,
            receivedOnTimezone: true,
          },
        })
      ).toEqual({ ...previous, receivedOnTimezone: null });
    }
  );
}, 120_000);
