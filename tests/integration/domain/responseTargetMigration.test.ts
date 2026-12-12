import { expect, it } from "vitest";
import { rehearseMigration } from "../../helpers/migration";

it("rehearses the additive response-clock upgrade with submitted and unsent legacy history", async () => {
  await rehearseMigration(
    "20260930010000_response_targets",
    async (client, migrate, name) => {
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
      const deadline = new Date("2026-10-31T12:00:00Z");
      const sentAt = new Date("2026-10-01T12:00:00Z");
      for (const id of ["legacy-sent", "legacy-draft"])
        await client.$executeRaw`INSERT INTO "RemovalRequest" (id, "userId", "profileId", "brokerId", "jurisdictionId", "requestType", channel, status, "legalBasisText", "deadlineAt", "sentAt", "approvedAt", "approvedByUserId", "updatedAt")
        VALUES (${id}, ${user.id}, ${profile.id}, ${broker.id}, ${jurisdiction.id}, ${id === "legacy-sent" ? "DELETION" : "ACCESS"}::"RequestType", 'EMAIL', ${id === "legacy-sent" ? "SENT" : "DRAFT"}::"RequestStatus", 'Synthetic historical basis', ${deadline}, ${id === "legacy-sent" ? sentAt : null}, ${id === "legacy-sent" ? sentAt : null}, ${id === "legacy-sent" ? user.id : null}, NOW())`;
      const snapshot = await client.requestSnapshot.create({
        data: {
          removalRequestId: "legacy-sent",
          version: 1,
          subject: "Historical synthetic subject",
          body: "Historical synthetic approved text",
          contentHash: "historical-hash",
          identifierDigest: "historical-identifiers",
        },
      });
      await client.$executeRaw`UPDATE "RemovalRequest" SET "currentSnapshotId" = ${snapshot.id}, "approvedSnapshotId" = ${snapshot.id} WHERE id = 'legacy-sent'`;
      await client.notification.create({
        data: {
          userId: user.id,
          removalRequestId: "legacy-sent",
          type: "DEADLINE_APPROACHING",
          title: "Synthetic old reminder",
          body: "Synthetic old reminder.",
          dedupeKey: "deadline-warning:legacy-sent",
        },
      });
      migrate();
      const sent = await client.removalRequest.findUniqueOrThrow({
        where: { id: "legacy-sent" },
        select: {
          status: true,
          sentAt: true,
          deadlineAt: true,
          deadlineOn: true,
          deadlineBasis: true,
          deadlineIsEstimate: true,
          deadlinePolicyVersion: true,
          currentSnapshotId: true,
          approvedSnapshotId: true,
          deadlineWarningForAt: true,
        },
      });
      expect(sent).toMatchObject({
        status: "SENT",
        sentAt,
        deadlineAt: deadline,
        deadlineOn: new Date("2026-10-31"),
        deadlineBasis: "LEGACY_ESTIMATE",
        deadlineIsEstimate: true,
        deadlinePolicyVersion: null,
        currentSnapshotId: snapshot.id,
        approvedSnapshotId: snapshot.id,
        deadlineWarningForAt: deadline,
      });
      const draft = await client.removalRequest.findUniqueOrThrow({
        where: { id: "legacy-draft" },
        select: {
          status: true,
          sentAt: true,
          deadlineAt: true,
          deadlineOn: true,
          deadlineBasis: true,
        },
      });
      expect(draft).toMatchObject({
        status: "DRAFT",
        sentAt: null,
        deadlineAt: null,
        deadlineOn: null,
        deadlineBasis: null,
      });
      expect(
        await client.requestSnapshot.findUniqueOrThrow({ where: { id: snapshot.id } })
      ).toMatchObject({
        body: snapshot.body,
        contentHash: snapshot.contentHash,
        version: 1,
      });
      expect(await client.removalRequest.count()).toBe(2);
      migrate(); // Deployment re-entry is idempotent.
      expect(await client.requestSnapshot.count()).toBe(1);
    }
  );
}, 120_000);
