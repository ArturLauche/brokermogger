import { describe, expect, it } from "vitest";
import {
  getInitialBrokerContext,
  listBrokersForChoice,
  selectBrokerChoiceContext,
} from "@/lib/db/repositories/catalog";
import { prepareTemplateSource } from "@/lib/templates/authoring";
import {
  getGermanyPostalPreview,
  listGermanyReadiness,
} from "@/lib/db/repositories/germanyReadiness";
import {
  importGermanyCatalogue,
  importGermanyPostalRightsCatalogue,
} from "@/prisma/catalogue/germany";
import { generateRequests } from "@/lib/requests/lifecycle";
import { regenerateRequestDraft } from "@/lib/requests/editing";
import { addIdentifier } from "@/lib/db/repositories/profiles";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import { testActor } from "../../helpers/actor";
import { testPrisma as db } from "../../helpers/db";
import { workflowFixture } from "../../helpers/workflow";
import { TEST_DATABASE_URL } from "../../setup/integration-env";

const maintainer = testActor("operator", "MAINTAINER");
async function install() {
  const f = await workflowFixture({ brokerCount: 0 });
  for (const load of [importGermanyCatalogue, importGermanyPostalRightsCatalogue]) {
    const preview = await load(db, TEST_DATABASE_URL);
    if (preview.status !== "eligible") throw new Error("Missing Germany preview");
    expect(await load(db, TEST_DATABASE_URL, preview)).toMatchObject({
      status: "applied",
    });
  }
  return f;
}
describe("Germany route inventory", () => {
  it("checks permissions and never installs a missing route or borrows a different country's settings", async () => {
    await expect(listGermanyReadiness(testActor("member"))).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const missing = await listGermanyReadiness(maintainer);
    expect(missing).toHaveLength(5);
    expect(
      missing.every((row) => row.status === "Not installed" && !row.rule && !row.template)
    ).toBe(true);
    expect(await db.broker.count()).toBe(0);
    expect(await db.jurisdiction.count()).toBe(0);
  });

  it("matches the owner catalogue, shows versions and respects a later withdrawal", async () => {
    await install();
    const before = await listGermanyReadiness(maintainer);
    expect(
      before.every((row) => row.status === "Inactive" && row.broker?.active === false)
    ).toBe(true);
    const access = before.find((row) => row.requestType === "ACCESS")!;
    expect(access).toMatchObject({
      template: { key: "de.postal-address-publisher-access", version: 1 },
      rule: { requiresLegalReview: true },
      sourceUrl: expect.stringContaining("jannausch.de"),
      matching: expect.stringContaining("employer"),
      reply: expect.stringContaining("email"),
    });
    const id = access.broker!.id!;
    await db.broker.update({
      where: { id },
      data: { isActive: true, productionSendingEnabled: false },
    });
    const actor = testActor("admin", "INSTANCE_ADMIN");
    const visible = (await listGermanyReadiness(actor)).filter(
      (row) => row.status === "Available"
    );
    expect(visible.map((row) => row.broker?.id)).toEqual([id]);
    const ctx = await selectBrokerChoiceContext(
      await getInitialBrokerContext({
        countryCode: "DE",
        region: "BY",
        residencyConfirmed: true,
      }),
      "ACCESS"
    );
    expect(ctx?.requestType).toBe("ACCESS");
    expect(
      (await listBrokersForChoice({}, ctx!, "recommended")).items.map((row) => row.id)
    ).toEqual([id]);
    await db.requestTemplate.update({
      where: { id: access.template!.id },
      data: { isActive: false },
    });
    expect(
      (await listGermanyReadiness(actor)).find((row) => row.requestType === "ACCESS")
    ).toMatchObject({ status: "Blocked", template: null, broker: { active: true } });
    expect(await db.removalRequest.count()).toBe(0);
    expect(await db.backgroundJob.count()).toBe(0);
  });

  it("blocks a downgraded suppression method instead of using a generic letter", async () => {
    const { actor, input } = await install();
    const broker = await db.broker.update({
      where: { slug: "az-direct" },
      data: { isActive: true, verificationStatus: "CONTACT_VERIFIED" },
    });
    const ctx = await selectBrokerChoiceContext(
      await getInitialBrokerContext({
        countryCode: "DE",
        region: "BY",
        residencyConfirmed: true,
      }),
      "SUPPRESSION"
    );
    const status = async () =>
      (await listGermanyReadiness(maintainer)).find(
        (row) => row.broker?.id === broker.id
      );
    const choices = async () =>
      (await listBrokersForChoice({}, ctx!, "recommended")).items.map((row) => row.id);
    expect
      .soft(await status())
      .toMatchObject({ status: "Blocked", broker: { active: true } });
    expect.soft(await choices()).not.toContain(broker.id);
    await expect
      .soft(
        generateRequests(actor, {
          ...input,
          brokerIds: [broker.id],
          requestType: "SUPPRESSION",
        })
      )
      .rejects.toMatchObject({ code: "BROKER_NOT_SENDABLE" });
    expect.soft(await db.requestSnapshot.count()).toBe(0);
    await db.broker.update({
      where: { id: broker.id },
      data: { verificationStatus: "REQUEST_METHOD_VERIFIED" },
    });
    expect(await status()).toMatchObject({ status: "Available" });
    expect(await choices()).toContain(broker.id);
  });

  it.each([
    "unverified contact",
    "no source",
    "no review date",
    "unsafe record",
    "retired contact",
    "different channel",
  ] as const)(
    "blocks regeneration after the selected postal method changes (%s)",
    async (reason) => {
      const { actor, profile, input } = await install();
      const broker = await db.broker.update({
        where: { slug: "az-direct" },
        data: { isActive: true },
      });
      const address = await addIdentifier(actor, profile.id, {
        type: "POSTAL_ADDRESS",
        value: "Sample Street 1, 12345 Sample City, Germany",
      });
      const {
        requestIds: [id],
      } = await generateRequests(actor, {
        ...input,
        brokerIds: [broker.id],
        requestType: "SUPPRESSION",
        identifierIds: [address.id],
      });
      const before = await getOwnedRequest(actor, id!);
      const method = await db.brokerContactMethod.findFirstOrThrow({
        where: { brokerId: broker.id, type: "POSTAL", isActive: true },
      });
      const toggle = async (restore: boolean) => {
        if (
          reason === "no source" ||
          reason === "no review date" ||
          reason === "unsafe record"
        ) {
          await db.broker.update({
            where: { id: broker.id },
            data: {
              sourceUrl: !restore && reason === "no source" ? null : broker.sourceUrl,
              lastVerifiedAt:
                !restore && reason === "no review date" ? null : broker.lastVerifiedAt,
              productionUnsafeFlag:
                !restore && reason === "unsafe record"
                  ? true
                  : broker.productionUnsafeFlag,
            },
          });
        } else {
          await db.brokerContactMethod.update({
            where: { id: method.id },
            data: {
              isVerified: restore || reason !== "unverified contact",
              isActive: restore || reason !== "retired contact",
              type: !restore && reason === "different channel" ? "EMAIL" : method.type,
              value:
                !restore && reason === "different channel"
                  ? "route@example.org"
                  : method.value,
            },
          });
        }
      };
      await toggle(false);
      expect(
        (await listGermanyReadiness(maintainer)).find(
          (row) => row.broker?.id === broker.id
        )?.status
      ).toBe("Blocked");
      await expect(
        regenerateRequestDraft(actor, id!, before.currentSnapshotId!)
      ).rejects.toMatchObject({
        code: "BROKER_NOT_SENDABLE",
      });
      expect((await getOwnedRequest(actor, id!)).currentSnapshotId).toBe(
        before.currentSnapshotId
      );
      expect(await db.requestSnapshot.count()).toBe(1);
      await toggle(true);
      await regenerateRequestDraft(actor, id!, before.currentSnapshotId!);
      expect(await db.requestSnapshot.count()).toBe(2);
    }
  );

  it("uses the current postal rule and matching example for an email fallback", async () => {
    await install();
    const { id: jurisdictionId } = await db.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    for (const channel of ["EMAIL", "POSTAL"]) {
      await db.legalRule.create({
        data: {
          jurisdictionId,
          key: "a-" + channel,
          lawName: "Example",
          shortName: "Example",
          basis: "STATUTORY",
          frameworkKey: "germany-readiness-test",
          versions: {
            create: {
              version: 1,
              status: "PUBLISHED",
              supportedRequestTypes: ["ACCESS"],
              verificationRequirements: { allowedChannels: [channel] },
              legalBasisText: channel + " wording",
              escalationPath: "Example",
              riskNotes: "Example",
              sourceUrl: "https://example.org",
              sourceTitle: "Test",
              lastReviewedAt: new Date(),
              reviewedBy: "Test",
              effectiveFrom: new Date("2025-01-01"),
              changeNotes: "Example",
            },
          },
        },
      });
    }
    const source = prepareTemplateSource({
      locale: "de",
      changeNotes: "Example",
      subjectTemplate: "Access",
      bodyTemplate: "{{request.legalBasis}} {{identifiers.list}} {{reply.address}}",
    });
    const template = await db.requestTemplate.create({
      data: {
        key: "de.custom-example",
        name: "Example",
        jurisdictionId,
        channel: "EMAIL",
        requestType: "ACCESS",
        versions: {
          create: {
            ...source.source,
            version: 1,
            status: "PUBLISHED",
            checksum: source.checksum,
          },
        },
      },
      include: { versions: true },
    });
    const row = (await listGermanyReadiness(maintainer)).find(
      (item) => item.requestType === "ACCESS"
    )!;
    const version = template.versions[0]!;
    expect(row.template?.id).toBe(template.id);
    const preview = (slug = row.slug) =>
      getGermanyPostalPreview(maintainer, slug, template.id, version.id);
    const postal = await preview();
    expect(postal?.rule?.legalRuleVersionId).toBe(row.rule?.versionId);
    expect(prepareTemplateSource(version, postal!.example).preview.body).toContain(
      "POSTAL wording - Employer name: Example Company GmbH"
    );
    expect(await preview("az-direct")).toBeNull();
    await expect(
      getGermanyPostalPreview(testActor("other"), row.slug, template.id, version.id)
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await db.requestTemplate.update({
      where: { id: template.id },
      data: { isActive: false },
    });
    expect(await preview()).toBeNull();
  });

  it("checks a withdrawn rule even if another instance warmed the catalogue cache", async () => {
    await install();
    const before = await getInitialBrokerContext({
      countryCode: "DE",
      region: null,
      residencyConfirmed: true,
    });
    const access = (await listGermanyReadiness(maintainer)).find(
      (row) => row.requestType === "ACCESS"
    )!;
    expect(access.rule).toBeTruthy();
    await db.legalRule.updateMany({
      where: { jurisdictionId: before.resolved.jurisdiction!.id },
      data: { isActive: false },
    });
    expect(
      (await listGermanyReadiness(maintainer)).find((row) => row.requestType === "ACCESS")
    ).toMatchObject({ status: "Blocked", rule: null });
  });

  it("does not mistake an occupied slug for a reviewed source or count an incompatible method", async () => {
    await install();
    const broker = await db.broker.findUniqueOrThrow({ where: { slug: "az-direct" } });
    await db.brokerContactMethod.updateMany({
      where: { brokerId: broker.id },
      data: { type: "EMAIL", value: "route@example.org" },
    });
    await db.broker.update({ where: { id: broker.id }, data: { isActive: true } });
    const status = async () =>
      (await listGermanyReadiness(maintainer)).find((row) => row.slug === "az-direct");
    expect(await status()).toMatchObject({
      status: "Blocked",
      reason: expect.stringContaining("postal"),
    });
    await db.brokerSeedSource.updateMany({
      where: { brokerId: broker.id },
      data: { sourceUrl: "https://example.org/other" },
    });
    expect(await status()).toMatchObject({ status: "Check record", broker: null });
  });
});
