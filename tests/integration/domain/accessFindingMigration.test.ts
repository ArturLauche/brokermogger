import { expect, it } from "vitest";
import { rehearseMigration } from "../../helpers/migration";

it("keeps historical access replies and sealed letters unchanged without inferring findings on upgrade", async () => {
  await rehearseMigration(
    "20261212090000_access_findings",
    async (client, deploy, name) => {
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
        select: { id: true },
        data: {
          userId: user.id,
          profileId: profile.id,
          brokerId: broker.id,
          jurisdictionId: jurisdiction.id,
          requestType: "ACCESS",
          channel: "POSTAL",
          legalBasisText: "Synthetic basis",
        },
      });
      // This rehearsal stops before both review continuity and the reply calendar.
      const omit = {
        classificationSinceRevision: true,
        receivedOnTimezone: true,
      } as const;
      const reply = await client.brokerResponse.create({
        omit,
        data: {
          userId: user.id,
          brokerId: broker.id,
          removalRequestId: request.id,
          receivedAt: new Date(),
          confirmedAt: new Date(),
          confirmedById: user.id,
          classificationRevision: 1,
          classification: "CONFIRMED_COMPLETED",
          bodyPreview: "Historical reply preview",
        },
      });
      const snapshot = await client.requestSnapshot.create({
        data: {
          removalRequestId: request.id,
          version: 1,
          body: "Historical letter",
          subject: "Historical subject",
          contentHash: "historical-hash",
          identifierDigest: "historical-identifiers",
        },
      });
      deploy();
      expect(await client.accessFinding.count()).toBe(0);
      expect(
        await client.requestSnapshot.findUniqueOrThrow({ where: { id: snapshot.id } })
      ).toEqual(snapshot);
      expect(
        await client.brokerResponse.findUniqueOrThrow({ where: { id: reply.id }, omit })
      ).toEqual(reply);
      const event = await client.removalRequestEvent.create({
        data: {
          removalRequestId: request.id,
          type: "NOTE",
          actorType: "USER",
          actorUserId: user.id,
          hash: "synthetic-event",
        },
      });
      const revision = await client.accessFinding.create({
        data: {
          id: event.id,
          responseId: reply.id,
          reviewRevision: 1,
          revision: 1,
          outcomeEnc: "synthetic-ciphertext",
        },
      });
      deploy();
      expect(await client.accessFinding.findFirstOrThrow()).toEqual(revision);
      // An older app only knows how to tombstone replies.
      await client.brokerResponse.update({
        omit,
        where: { id: reply.id },
        data: { deletedAt: new Date(), bodyPreview: null },
      });
      expect(await client.accessFinding.count()).toBe(0);
      expect(await client.removalRequestEvent.count()).toBe(1);
    }
  );
}, 120_000);

it("adds review continuity without treating past decisions as current", async () => {
  await rehearseMigration(
    "20261214010000_reply_classification_history",
    async (client, deploy, name) => {
      const user = await client.user.create({ data: { email: `${name}@example.org` } });
      const reply = await client.brokerResponse.create({
        omit: { classificationSinceRevision: true, receivedOnTimezone: true },
        data: {
          userId: user.id,
          receivedAt: new Date(),
          classification: "CONFIRMED_COMPLETED",
          classificationRevision: 3,
          confirmedAt: new Date(),
          confirmedById: user.id,
          appliedStatus: "COMPLETED",
        },
      });
      deploy();
      deploy();
      expect(
        await client.brokerResponse.findUniqueOrThrow({
          where: { id: reply.id },
          omit: { receivedOnTimezone: true },
        })
      ).toEqual({
        ...reply,
        classificationSinceRevision: null,
      });
    }
  );
}, 120_000);
