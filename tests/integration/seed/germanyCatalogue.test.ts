import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startDraft, saveDraft, publishTemplate } from "@/lib/admin/templates";
import { updateTemplateMetadata } from "@/lib/db/repositories/adminTemplates";
import { DEFAULT_TEMPLATE_SOURCE } from "@/lib/templates/authoring";
import { testActor } from "../../helpers/actor";
import { verifyAuditChain } from "@/lib/audit/service";
import { resetEnvCacheForTests } from "@/lib/config/env";
import {
  findPublishedTemplate,
  getInitialBrokerContext,
  listBrokersForChoice,
  listEligibleContextsForBroker,
  selectBrokerChoiceContext,
} from "@/lib/db/repositories/catalog";
import { getApprovedManualMessage } from "@/lib/db/repositories/requestManual";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import { addIdentifier } from "@/lib/db/repositories/profiles";
import { regenerateRequestDraft } from "@/lib/requests/editing";
import { prepareRequestDrafts } from "@/lib/requests/generation";
import { approveRequest, generateRequests } from "@/lib/requests/lifecycle";
import { canonicalJson, sha256Hex } from "@/lib/security/crypto";
import {
  catalogueEndpoint,
  catalogueTargetIdentity,
} from "@/prisma/catalogue/databaseTarget";
import { importGermanyCatalogue } from "@/prisma/catalogue/germany";
import { GERMANY_BROKER_PILOT } from "@/prisma/seeds/data/germany-brokers";
import { GERMANY_POSTAL_SUPPRESSION_TEMPLATE } from "@/prisma/seeds/data/templates";
import { seedJurisdictions } from "@/prisma/seeds/jurisdictions";
import {
  resolveSourcedBrokerCoverage,
  seedRealBrokerDrafts,
  sourcedBrokerSeedData,
} from "@/prisma/seeds/realBrokers";
import { templateChecksum } from "@/prisma/seeds/checksum";
import { templateSeedData } from "@/prisma/seeds/templates";
import { testPrisma } from "../../helpers/db";
import { workflowFixture, workflowProfileFixture } from "../../helpers/workflow";
import { TEST_DATABASE_URL } from "../../setup/integration-env";

const originalSlugs = ["acxiom-deutschland", "az-direct"];
const deutschePostDirekt = "deutsche-post-direkt";
const slugs = [...originalSlugs, deutschePostDirekt];
const templateKey = "de.postal-suppression";
const objection = /I object under Article 21\(2\) GDPR .* for postal direct marketing\./;
const fixtureAddress = "1 Fixture Street, 00000 Example Town, Germany";
const where = { slug: { in: slugs } };
const catalogue = (apply?: { preview: string }) =>
  importGermanyCatalogue(testPrisma, TEST_DATABASE_URL, apply);

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCacheForTests();
});

function command(...args: string[]) {
  const stdout = execFileSync(
    process.execPath,
    ["--import", "tsx", "scripts/upgrade-catalogue.ts", ...args],
    { env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL }, encoding: "utf8" }
  );
  return JSON.parse(stdout);
}

describe("Germany broker catalogue import", () => {
  it("uses the CLI to preview and create inactive postal routes once", async () => {
    await seedJurisdictions(testPrisma);
    await seedRealBrokerDrafts(testPrisma);
    expect(await testPrisma.broker.count({ where })).toBe(0);

    const plan = await catalogue();
    if (plan.status !== "eligible") throw new Error("Expected an import plan");
    expect(command("--pack", "germany")).toMatchObject({
      status: "eligible",
      preview: plan.preview,
      changes: {
        preserve: [],
        template: { create: { key: templateKey, channel: "POSTAL" } },
      },
    });
    expect(plan.changes.create.map(({ slug }) => slug)).toEqual(slugs);
    const postDirekt = plan.changes.create.find(
      ({ slug }) => slug === deutschePostDirekt
    );
    expect(postDirekt).toMatchObject({
      legalName: "Deutsche Post Direkt GmbH",
      isActive: false,
      isDemoData: false,
      productionSendingEnabled: false,
      manualReviewRequired: true,
      privacyRequestUrl: null,
      webFormUrl: null,
      contactMethods: {
        create: {
          type: "POSTAL",
          value: "Deutsche Post Direkt GmbH\nJunkersring 57\n53844 Troisdorf\nGermany",
          sourceUrl:
            "https://www.deutschepost.de/dam/jcr%3Ad2c20ba5-1b40-45c3-ab68-5ab2373b4119/dp-ddp-informationen-zur-dv-fuer-av-und-adressabgleich.pdf",
          verificationNote: expect.stringContaining("no fixed mandatory matching fields"),
        },
      },
      jurisdictionCoverage: {
        create: [
          {
            code: "DE",
            coverageType: "STATUTORY",
            supportedRequestTypes: ["SUPPRESSION"],
            notes: expect.stringContaining(
              "consumer address-leasing data for postal direct marketing"
            ),
          },
        ],
      },
    });

    // Reconstruct the two-route preview against this target using the plan
    // format shipped in #100. It cannot authorize the additional entry.
    const { targetIdentity, jurisdiction } = await testPrisma.$transaction(
      async (tx) => ({
        targetIdentity: await catalogueTargetIdentity(
          tx,
          catalogueEndpoint(TEST_DATABASE_URL)
        ),
        jurisdiction: await tx.jurisdiction.findUniqueOrThrow({
          where: { code: "DE" },
          select: { id: true, countryCode: true, region: true, isActive: true },
        }),
      })
    );
    const oldPreview = sha256Hex(
      canonicalJson({
        targetIdentity,
        transition: "germany-postal-suppression-v2",
        jurisdiction,
        existing: [],
        changes: {
          ...plan.changes,
          create: plan.changes.create.filter(({ slug }) => originalSlugs.includes(slug)),
        },
      })
    );
    expect(await catalogue({ preview: oldPreview })).toMatchObject({ status: "stale" });
    expect(await testPrisma.broker.count({ where })).toBe(0);
    expect(await testPrisma.auditLog.count()).toBe(0);
    expect(await testPrisma.requestTemplate.count()).toBe(0);

    expect(command("--apply", "germany", "--preview", plan.preview)).toMatchObject({
      status: "applied",
      created: slugs,
      template: { created: templateKey },
    });
    const installed = await testPrisma.broker.findMany({
      where,
      include: {
        contactMethods: true,
        jurisdictionCoverage: { include: { jurisdiction: true } },
        seedSources: true,
      },
    });
    for (const route of GERMANY_BROKER_PILOT) {
      expect(installed.find(({ slug }) => slug === route.slug)).toMatchObject({
        isActive: false,
        isDemoData: false,
        productionSendingEnabled: false,
        manualReviewRequired: true,
        privacyEmail: null,
        webFormUrl: null,
        verificationStatus: "REQUEST_METHOD_VERIFIED",
        contactMethods: [
          {
            type: "POSTAL",
            value: route.postalAddress,
            isVerified: true,
            isPreferred: true,
            sourceUrl: route.sourceUrl,
            verifiedAt: new Date("2026-12-09T00:00:00Z"),
          },
        ],
        jurisdictionCoverage: [
          {
            coverageType: "STATUTORY",
            supportedRequestTypes: ["SUPPRESSION"],
            jurisdiction: { code: "DE", region: null },
          },
        ],
        seedSources: expect.arrayContaining([
          expect.objectContaining({ sourceUrl: route.sourceUrl, isDemo: false }),
        ]),
      });
    }

    expect(command("--apply", "germany", "--preview", plan.preview)).toMatchObject({
      status: "no-changes",
      backfill: {
        status: "pending",
        previewCommand: "npx tsx scripts/backfill-broker-routes.ts",
      },
      preserve: slugs,
    });
    expect(await testPrisma.auditLog.count()).toBe(slugs.length + 1);
    expect(await testPrisma.auditLog.count({ where: { actorUserId: null } })).toBe(
      slugs.length + 1
    );
    expect(await verifyAuditChain()).toMatchObject({ valid: true });
    expect(await testPrisma.outboundEmail.count()).toBe(0);
    expect(await testPrisma.backgroundJob.count()).toBe(0);
  });

  it("rejects a stale plan and preserves an archived operator entry for Deutsche Post Direkt", async () => {
    await seedJurisdictions(testPrisma, ["DE"]);
    const before = await catalogue();
    if (before.status !== "eligible") throw new Error("Expected an import plan");

    const custom = await testPrisma.broker.create({
      data: {
        slug: deutschePostDirekt,
        legalName: "Synthetic operator entry",
        category: "MARKETING_LIST_PROVIDER",
        notes: "Local instructions.",
        isActive: false,
        deletedAt: new Date(),
      },
    });
    expect(await catalogue(before)).toMatchObject({ status: "stale" });
    expect(await testPrisma.broker.count({ where })).toBe(1);
    expect(await testPrisma.auditLog.count()).toBe(0);

    const updated = await catalogue();
    if (updated.status !== "eligible") throw new Error("Expected an updated plan");
    expect(updated.changes.preserve).toEqual([custom.slug]);
    const applied = await Promise.all([catalogue(updated), catalogue(updated)]);
    expect(applied.map(({ status }) => status).sort()).toEqual(["applied", "no-changes"]);
    expect(await testPrisma.broker.findUnique({ where: { id: custom.id } })).toEqual(
      custom
    );
    expect(await testPrisma.auditLog.count()).toBe(slugs.length);
  });

  it("adds only Deutsche Post Direkt to the installed two-route pilot", async () => {
    await seedJurisdictions(testPrisma, ["DE"]);
    const germany = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    const jurisdictions = new Map([["DE", germany.id]]);
    for (const route of GERMANY_BROKER_PILOT.filter(({ slug }) =>
      originalSlugs.includes(slug)
    )) {
      await testPrisma.broker.create({
        data: resolveSourcedBrokerCoverage(sourcedBrokerSeedData(route), jurisdictions),
      });
    }

    const operator = await testPrisma.user.create({
      data: { email: "pilot-operator@example.org", role: "INSTANCE_ADMIN" },
    });
    await testPrisma.broker.update({
      where: { slug: "az-direct" },
      data: {
        notes: "Synthetic operator notes.",
        isActive: true,
        updatedById: operator.id,
      },
    });
    const { parent, version } = templateSeedData(
      GERMANY_POSTAL_SUPPRESSION_TEMPLATE,
      germany.id
    );
    const previousTemplate = await testPrisma.requestTemplate.create({
      data: {
        ...parent,
        key: templateKey,
        description: "Synthetic operator description.",
        updatedById: operator.id,
        isActive: true,
        versions: { create: version },
      },
      include: { versions: true },
    });
    const readOriginalBrokers = () =>
      testPrisma.broker.findMany({
        where: { slug: { in: originalSlugs } },
        orderBy: { slug: "asc" },
        include: {
          contactMethods: { orderBy: { id: "asc" } },
          jurisdictionCoverage: { orderBy: { id: "asc" } },
          seedSources: { orderBy: { id: "asc" } },
        },
      });
    const previousBrokers = await readOriginalBrokers();

    const plan = command("--pack", "germany");
    expect(plan).toMatchObject({
      status: "eligible",
      changes: {
        create: [
          { slug: deutschePostDirekt, isActive: false, productionSendingEnabled: false },
        ],
        preserve: originalSlugs,
        template: { preserve: { id: previousTemplate.id, key: templateKey } },
      },
    });
    expect(plan.changes.create).toHaveLength(1);
    expect(await testPrisma.broker.count()).toBe(2);
    expect(command("--apply", "germany", "--preview", plan.preview)).toMatchObject({
      status: "applied",
      created: [deutschePostDirekt],
      preserve: originalSlugs,
      template: { preserved: templateKey },
    });
    expect(await catalogue(plan)).toMatchObject({ status: "no-changes" });
    expect(await readOriginalBrokers()).toEqual(previousBrokers);
    expect(
      await testPrisma.requestTemplate.findUnique({
        where: { id: previousTemplate.id },
        include: { versions: true },
      })
    ).toEqual(previousTemplate);
    expect(await testPrisma.auditLog.count()).toBe(1);
  });

  it("adds only the letter to an existing pilot and preserves the earlier approved text", async () => {
    const { actor, input } = await workflowFixture({
      catalogue: ["DE", "FR"],
      brokerCount: 0,
    });
    const address = await addIdentifier(actor, input.profileId, {
      type: "POSTAL_ADDRESS",
      value: fixtureAddress,
    });
    const [germany, france] = await Promise.all([
      testPrisma.jurisdiction.findUniqueOrThrow({ where: { code: "DE" } }),
      testPrisma.jurisdiction.findUniqueOrThrow({ where: { code: "FR" } }),
    ]);
    const brokers = [];
    for (const route of GERMANY_BROKER_PILOT) {
      const data = resolveSourcedBrokerCoverage(
        sourcedBrokerSeedData(route),
        new Map([["DE", germany.id]])
      );
      brokers.push(await testPrisma.broker.create({ data: { ...data, isActive: true } }));
    }

    const prepare = async (brokerId: string) => {
      const {
        requestIds: [id],
      } = await generateRequests(actor, {
        ...input,
        identifierIds: [address.id],
        requestType: "SUPPRESSION",
        brokerIds: [brokerId],
      });
      return getOwnedRequest(actor, id!);
    };
    const earlier = await prepare(brokers[0]!.id);
    const snapshot = earlier.snapshots[0]!;
    expect(snapshot.body).not.toMatch(objection);
    await approveRequest(actor, {
      requestId: earlier.id,
      envelopeHash: snapshot.envelopeHash,
      confirmationAccepted: true,
    });

    const plan = await catalogue();
    if (plan.status !== "eligible") throw new Error("Expected a letter-only plan");
    expect(plan.changes).toMatchObject({
      create: [],
      preserve: slugs,
      template: { create: { key: templateKey } },
    });
    expect(command("--apply", "germany", "--preview", plan.preview)).toMatchObject({
      status: "applied",
      created: [],
      template: { created: templateKey },
    });
    expect(await catalogue(plan)).toMatchObject({ status: "no-changes" });

    const current = await prepare(brokers[1]!.id);
    expect(current.snapshots[0]?.body).toMatch(objection);
    expect(await getApprovedManualMessage(actor, earlier.id)).toMatchObject({
      subject: snapshot.subject,
      body: snapshot.body,
    });
    expect(await testPrisma.broker.findMany({ where, orderBy: { slug: "asc" } })).toEqual(
      brokers
    );

    for (const [jurisdictionId, channel] of [
      [germany.id, "EMAIL"],
      [germany.id, "WEB_FORM"],
      [france.id, "POSTAL"],
    ] as const) {
      const selected = await findPublishedTemplate({
        jurisdictionId,
        requestType: "SUPPRESSION",
        channel,
      });
      expect(selected?.template.key).toBe("generic.suppression");
    }

    const operator = await testPrisma.user.create({
      data: { role: "MAINTAINER", email: "letters@example.org" },
    });
    const editor = testActor(operator.id, "MAINTAINER");
    const pilot = await testPrisma.requestTemplate.findUniqueOrThrow({
      where: { key: templateKey },
      include: { versions: { where: { status: "PUBLISHED" } } },
    });
    const scope = async () => ({
      templateId: pilot.id,
      expectedUpdatedAt: (
        await testPrisma.requestTemplate.findUniqueOrThrow({ where: { id: pilot.id } })
      ).updatedAt.toISOString(),
    });
    await updateTemplateMetadata(editor, {
      ...(await scope()),
      name: "Reviewed postal label",
      description: pilot.description ?? "",
    });
    const sealed = () => getApprovedManualMessage(actor, earlier.id);
    expect(await sealed()).toMatchObject({
      subject: snapshot.subject,
      body: snapshot.body,
    });
    const draft = await startDraft(editor, {
      ...(await scope()),
      versionId: pilot.versions[0]!.id,
    });
    await saveDraft(editor, {
      ...DEFAULT_TEMPLATE_SOURCE,
      ...(await scope()),
      versionId: draft.versionId,
      changeNotes: "Synthetic replacement.",
    });
    expect(await sealed()).toMatchObject({ body: snapshot.body });
    const replacement = await testPrisma.requestTemplateVersion.findUniqueOrThrow({
      where: { id: draft.versionId },
    });
    await publishTemplate(editor, {
      ...(await scope()),
      versionId: draft.versionId,
      checksum: replacement.checksum,
      reviewed: "yes",
    });
    await expect(sealed()).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await getOwnedRequest(actor, earlier.id)).snapshots[0]).toMatchObject({
      id: snapshot.id,
      subject: snapshot.subject,
      body: snapshot.body,
    });
  });

  it.each(["POSTAL", "EMAIL"] as const)(
    "requires a selected address while preserving a published operator %s template",
    async (channel) => {
      const { user, actor, input } = await workflowFixture({ brokerCount: 0 });
      const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
        where: { code: "DE" },
      });
      const subject = "Synthetic operator suppression subject";
      const body = "Synthetic operator suppression body\n\n{{identifiers.list}}";
      const operator = await testPrisma.requestTemplate.create({
        data: {
          key: channel === "POSTAL" ? templateKey : "operator.suppression",
          name: "Synthetic operator letter",
          requestType: "SUPPRESSION",
          channel,
          jurisdictionId: jurisdiction.id,
          createdById: user.id,
          versions: {
            create: {
              version: 1,
              status: "PUBLISHED",
              subjectTemplate: subject,
              bodyTemplate: body,
              requiredVariables: ["identifiers.list"],
              checksum: templateChecksum(subject, body),
              createdById: user.id,
            },
          },
        },
        include: { versions: true },
      });
      const plan = await catalogue();
      if (plan.status !== "eligible")
        throw new Error("Expected a broker-only import plan");
      expect(plan.changes.template).toEqual({
        preserve: { id: operator.id, key: operator.key },
      });
      expect(await catalogue(plan)).toMatchObject({
        status: "applied",
        template: { preserved: operator.key },
      });
      const reservedKey = await testPrisma.requestTemplate.findUnique({
        where: { key: templateKey },
        select: { id: true },
      });
      expect(reservedKey?.id ?? null).toBe(channel === "POSTAL" ? operator.id : null);
      expect(
        await testPrisma.requestTemplate.findUnique({
          where: { id: operator.id },
          include: { versions: true },
        })
      ).toEqual(operator);
      const selected = await findPublishedTemplate({
        jurisdictionId: jurisdiction.id,
        requestType: "SUPPRESSION",
        channel: "POSTAL",
      });
      expect(selected?.version.id).toBe(operator.versions[0]!.id);

      const broker = await testPrisma.broker.update({
        where: { slug: channel === "POSTAL" ? "az-direct" : "acxiom-deutschland" },
        data: { isActive: true },
      });
      const request = {
        ...input,
        brokerIds: [broker.id],
        requestType: "SUPPRESSION",
      };
      vi.stubEnv("RESEND_RECEIVING_DOMAIN", "replies.example.org");
      vi.stubEnv("RESEND_API_KEY", "test-receiving-key");
      vi.stubEnv("RESEND_WEBHOOK_SECRET", "test-webhook-key");
      resetEnvCacheForTests();

      const writes = () =>
        Promise.all([
          testPrisma.removalRequest.count(),
          testPrisma.requestSnapshot.count(),
          testPrisma.inboundMailbox.count(),
          testPrisma.rateLimitBucket.count(),
          testPrisma.auditLog.count(),
        ]);
      const expectBlocked = async (identifierIds: string[]) => {
        const before = await writes();
        await expect(
          generateRequests(actor, { ...request, identifierIds })
        ).rejects.toMatchObject({
          code: "VALIDATION_FAILED",
          details: { fieldErrors: { identifierIds: expect.stringContaining("Vault") } },
        });
        expect(await writes()).toEqual(before);
      };
      await expectBlocked(input.identifierIds);
      const address = await addIdentifier(actor, input.profileId, {
        type: "POSTAL_ADDRESS",
        value: fixtureAddress,
      });
      const previousAddress = await addIdentifier(actor, input.profileId, {
        type: "PREVIOUS_ADDRESS",
        value: "2 Fixture Street, 00000 Example Town, Germany",
      });
      await expectBlocked([...input.identifierIds, previousAddress.id]);

      const {
        requestIds: [id],
      } = await generateRequests(actor, { ...request, identifierIds: [address.id] });
      const draft = await getOwnedRequest(actor, id!);
      expect(draft.templateVersionId).toBe(operator.versions[0]!.id);
      expect(draft.includedIdentifierIds).toEqual([address.id]);
      expect(draft.snapshots[0]?.body).toContain(
        `Synthetic operator suppression body\n\n- Postal address: ${fixtureAddress}`
      );
      expect(await testPrisma.inboundMailbox.count()).toBe(1);
      expect(await testPrisma.outboundEmail.count()).toBe(0);
    }
  );

  it("preserves unrelated postal suppression on import, regeneration and mixed batches in either order", async () => {
    const { actor, profile, input } = await workflowFixture({ brokerCount: 0 });
    const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    const reviewedAt = new Date(Date.now() - 86_400_000);
    const sourceUrl = "https://example.org/synthetic-postal-privacy";
    const broker = await testPrisma.broker.create({
      data: {
        slug: "synthetic-other-postal",
        legalName: "Synthetic other postal broker",
        category: "MARKETING_LIST_PROVIDER",
        isDemoData: false,
        verificationStatus: "REQUEST_METHOD_VERIFIED",
        sourceUrl,
        lastVerifiedAt: reviewedAt,
        contactMethods: {
          create: {
            type: "POSTAL",
            value: "1 Synthetic Street",
            isVerified: true,
            verifiedAt: reviewedAt,
            sourceUrl,
            verificationNote: "Synthetic evidence for a different postal route.",
          },
        },
        jurisdictionCoverage: {
          create: {
            jurisdictionId: jurisdiction.id,
            coverageType: "STATUTORY",
            supportedRequestTypes: ["SUPPRESSION"],
          },
        },
      },
    });
    const { requestIds } = await generateRequests(actor, {
      ...input,
      brokerIds: [broker.id],
      requestType: "SUPPRESSION",
    });
    const before = await getOwnedRequest(actor, requestIds[0]!);
    const snapshot = before.snapshots[0]!;
    const generic = await testPrisma.requestTemplate.findUniqueOrThrow({
      where: { key: "generic.suppression" },
      include: { versions: true },
    });
    expect(before).toMatchObject({
      channel: "POSTAL",
      includedIdentifierIds: input.identifierIds,
      templateVersionId: generic.versions[0]!.id,
    });
    expect(snapshot.body).toContain("on your suppression list");
    expect(snapshot.body).not.toMatch(objection);

    const plan = await catalogue();
    if (plan.status !== "eligible") throw new Error("Expected an import plan");
    expect(await catalogue(plan)).toMatchObject({
      status: "applied",
      template: { created: templateKey },
    });
    const pilot = await testPrisma.broker.update({
      where: { slug: deutschePostDirekt },
      data: { isActive: true },
    });
    const pilotTemplate = await testPrisma.requestTemplate.findUniqueOrThrow({
      where: { key: templateKey },
      include: { versions: true },
    });

    await regenerateRequestDraft(actor, before.id, snapshot.id);
    const after = await getOwnedRequest(actor, before.id);
    expect(after.templateVersionId).toBe(before.templateVersionId);
    expect(after.snapshots[0]?.subject).toBe(snapshot.subject);
    const withoutDate = (body: string) => body.replace(/^Date of this request: .*$/m, "");
    expect(withoutDate(after.snapshots[0]!.body)).toBe(withoutDate(snapshot.body));

    for (const brokerIds of [
      [pilot.id, broker.id],
      [broker.id, pilot.id],
    ]) {
      const { actor, profile } = await workflowProfileFixture();
      const address = await addIdentifier(actor, profile.id, {
        type: "POSTAL_ADDRESS",
        value: fixtureAddress,
      });
      const { requestIds } = await generateRequests(actor, {
        profileId: profile.id,
        brokerIds,
        requestType: "SUPPRESSION",
        identifierIds: [address.id],
      });
      const drafts = await Promise.all(
        requestIds.map((id) => getOwnedRequest(actor, id))
      );
      const pilotDraft = drafts.find(({ brokerId }) => brokerId === pilot.id);
      expect(pilotDraft).toMatchObject({
        channel: "POSTAL",
        templateVersionId: pilotTemplate.versions[0]!.id,
      });
      expect(pilotDraft?.snapshots[0]?.body).toMatch(objection);
      const ordinaryDraft = drafts.find(({ brokerId }) => brokerId === broker.id);
      expect(ordinaryDraft).toMatchObject({
        channel: "POSTAL",
        templateVersionId: generic.versions[0]!.id,
      });
      expect(ordinaryDraft?.snapshots[0]?.body).toContain("on your suppression list");
      expect(ordinaryDraft?.snapshots[0]?.body).not.toMatch(objection);
    }

    await testPrisma.requestTemplate.update({
      where: { id: generic.id },
      data: { isActive: false },
    });
    const initial = await getInitialBrokerContext(profile);
    const context = await selectBrokerChoiceContext(initial, "SUPPRESSION");
    const choices = await listBrokersForChoice({}, context, "recommended", [
      broker.id,
      pilot.id,
    ]);
    expect(choices.items.map(({ id }) => id)).toEqual([pilot.id]);
    expect(choices.selected.map(({ id }) => id)).toEqual([pilot.id]);
    expect(
      await listEligibleContextsForBroker(initial, broker.id, "recommended")
    ).toEqual([]);
    expect(
      await listEligibleContextsForBroker(initial, pilot.id, "recommended")
    ).toMatchObject([{ requestType: "SUPPRESSION" }]);

    // An operator can also choose a compatible fallback after the import.
    await testPrisma.requestTemplate.update({
      where: { id: generic.id },
      data: { isActive: true, updatedById: actor.userId },
    });
    const address = await addIdentifier(actor, profile.id, {
      type: "POSTAL_ADDRESS",
      value: fixtureAddress,
    });
    const { drafts } = await prepareRequestDrafts(actor, {
      ...input,
      brokerIds: [pilot.id],
      requestType: "SUPPRESSION",
      identifierIds: [address.id],
    });
    expect(drafts[0]?.templateVersionId).toBe(generic.versions[0]!.id);
  });

  it("requires the existing active Germany jurisdiction", async () => {
    expect(await catalogue()).toMatchObject({ status: "conflict" });
    await seedJurisdictions(testPrisma, ["DE"]);
    await testPrisma.jurisdiction.update({
      where: { code: "DE" },
      data: { isActive: false },
    });
    expect(await catalogue()).toMatchObject({ status: "conflict" });
    expect(await testPrisma.broker.count({ where })).toBe(0);
  });

  it("only offers suppression once active and rejects incompatible draft requests", async () => {
    const { actor, profile, input } = await workflowFixture({
      catalogue: ["DE", "FR"],
      brokerCount: 0,
    });
    const plan = await catalogue();
    if (plan.status !== "eligible") throw new Error("Expected an import plan");
    await catalogue(plan);
    const broker = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: "az-direct" },
    });
    const germany = await getInitialBrokerContext(profile);
    expect(
      await listEligibleContextsForBroker(germany, broker.id, "recommended")
    ).toEqual([]);
    await testPrisma.broker.update({
      where: { id: broker.id },
      data: { isActive: true },
    });
    expect(
      await listEligibleContextsForBroker(germany, broker.id, "recommended")
    ).toMatchObject([{ requestType: "SUPPRESSION", emailEnabled: false }]);
    await expect(
      generateRequests(actor, { ...input, brokerIds: [broker.id] })
    ).rejects.toMatchObject({ code: "BROKER_NOT_SENDABLE" });

    const outsideGermany = await testPrisma.userProfile.update({
      where: { id: profile.id },
      data: { countryCode: "FR" },
    });
    const france = await getInitialBrokerContext(outsideGermany);
    expect(await listEligibleContextsForBroker(france, broker.id, "recommended")).toEqual(
      []
    );
    await expect(
      generateRequests(actor, {
        ...input,
        brokerIds: [broker.id],
        requestType: "SUPPRESSION",
      })
    ).rejects.toMatchObject({ code: "BROKER_NOT_SENDABLE" });
    expect(await testPrisma.removalRequest.count()).toBe(0);
  });
});
