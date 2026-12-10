import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { GERMANY_POSTAL_RIGHTS } from "@/lib/brokers/requirements";
import {
  findPublishedTemplate,
  getInitialBrokerContext,
  listBrokersForChoice,
  listEligibleContextsForBroker,
  selectBrokerChoiceContext,
} from "@/lib/db/repositories/catalog";
import { addIdentifier } from "@/lib/db/repositories/profiles";
import { getApprovedManualMessage } from "@/lib/db/repositories/requestManual";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import { uploadEvidence } from "@/lib/evidence/service";
import { dateInTimeZone } from "@/lib/format/datetime";
import { approveRequest, generateRequests } from "@/lib/requests/lifecycle";
import { recordManualSubmission } from "@/lib/requests/manual";
import {
  importGermanyCatalogue,
  importGermanyPostalRightsCatalogue,
} from "@/prisma/catalogue/germany";
import { TEST_DATABASE_URL } from "../../setup/integration-env";
import { testPrisma } from "../../helpers/db";
import { workflowFixture } from "../../helpers/workflow";

const accessSlug = "jannausch-dialogmarketing";
const erasureSlug = "media-information-systems-deutschland";
const companyName = "Example Company Fixture";
const postalAddress = "1 Fixture Street, 00000 Example Town, Germany";
const expansion = (apply?: { preview: string }) =>
  importGermanyPostalRightsCatalogue(testPrisma, TEST_DATABASE_URL, apply);
const pilot = (apply?: { preview: string }) =>
  importGermanyCatalogue(testPrisma, TEST_DATABASE_URL, apply);

function command(...args: string[]) {
  return JSON.parse(
    execFileSync(
      process.execPath,
      ["--import", "tsx", "scripts/upgrade-catalogue.ts", ...args],
      { env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL }, encoding: "utf8" }
    )
  );
}

describe("Germany postal access and erasure catalogue", () => {
  it("uses a separate preview and installs inactive routes alongside the existing pilot", async () => {
    const { actor, input } = await workflowFixture({ brokerCount: 0 });
    const pilotPlan = await pilot();
    const plan = await expansion();
    if (pilotPlan.status !== "eligible" || plan.status !== "eligible")
      throw new Error("Expected both pack previews");

    expect(await expansion(pilotPlan)).toMatchObject({ status: "stale" });
    expect(await pilot(plan)).toMatchObject({ status: "stale" });
    expect(await testPrisma.broker.count()).toBe(0);
    expect(await testPrisma.auditLog.count()).toBe(0);
    expect(await pilot(pilotPlan)).toMatchObject({
      status: "applied",
      created: ["acxiom-deutschland", "az-direct", "deutsche-post-direkt"],
    });
    const acxiom = await testPrisma.broker.update({
      where: { slug: "acxiom-deutschland" },
      data: { isActive: true, notes: "Operator-reviewed pilot choice" },
    });
    const address = await addIdentifier(actor, input.profileId, {
      type: "POSTAL_ADDRESS",
      value: postalAddress,
    });
    const {
      requestIds: [oldId],
    } = await generateRequests(actor, {
      ...input,
      brokerIds: [acxiom.id],
      requestType: "SUPPRESSION",
      identifierIds: [address.id],
    });
    const approvedDraft = (await getOwnedRequest(actor, oldId!)).snapshots[0]!;
    await approveRequest(actor, {
      requestId: oldId,
      envelopeHash: approvedDraft.envelopeHash,
      confirmationAccepted: true,
    });
    const existing = await testPrisma.broker.findMany({ orderBy: { slug: "asc" } });

    expect(command("--pack", "germany-postal-rights")).toMatchObject({
      preview: plan.preview,
      changes: {
        create: [
          { slug: accessSlug, isActive: false, productionSendingEnabled: false },
          { slug: erasureSlug, isActive: false, productionSendingEnabled: false },
        ],
        templates: [
          {
            create: { key: GERMANY_POSTAL_RIGHTS.access.templateKey, channel: "POSTAL" },
          },
          {
            create: { key: GERMANY_POSTAL_RIGHTS.erasure.templateKey, channel: "POSTAL" },
          },
        ],
      },
    });
    expect(
      command("--apply", "germany-postal-rights", "--preview", plan.preview)
    ).toMatchObject({ status: "applied", created: [accessSlug, erasureSlug] });
    expect(
      await testPrisma.broker.findMany({
        where: { id: { in: existing.map(({ id }) => id) } },
        orderBy: { slug: "asc" },
      })
    ).toEqual(existing);
    expect(await getApprovedManualMessage(actor, oldId!)).toMatchObject({
      subject: approvedDraft.subject,
      body: approvedDraft.body,
    });
    const installed = await testPrisma.broker.findMany({
      where: { slug: { in: [accessSlug, erasureSlug] } },
      orderBy: { slug: "asc" },
      include: { contactMethods: true, jurisdictionCoverage: true, seedSources: true },
    });
    for (const [index, right] of Object.values(GERMANY_POSTAL_RIGHTS).entries()) {
      expect(installed[index]).toMatchObject({
        isActive: false,
        productionSendingEnabled: false,
        manualReviewRequired: true,
        contactMethods: [
          { type: "POSTAL", isVerified: true, sourceUrl: right.sourceUrl },
        ],
        jurisdictionCoverage: [{ supportedRequestTypes: [right.requestType] }],
        seedSources: expect.arrayContaining([
          expect.objectContaining({ sourceUrl: right.sourceUrl }),
        ]),
      });
    }
    const auditCount = await testPrisma.auditLog.count();
    expect(await expansion(plan)).toMatchObject({ status: "no-changes" });
    expect(await pilot()).toMatchObject({ status: "no-changes" });
    expect(await testPrisma.auditLog.count()).toBe(auditCount);
  });

  it("preserves occupied broker slugs, modified fallbacks and retired template keys", async () => {
    const { user, profile } = await workflowFixture({ brokerCount: 0 });
    const plan = await expansion();
    if (plan.status !== "eligible") throw new Error("Expected an expansion preview");
    const customBroker = await testPrisma.broker.create({
      data: {
        slug: accessSlug,
        legalName: "Synthetic operator entry",
        category: "MARKETING_LIST_PROVIDER",
        notes: "Keep this archived record",
        deletedAt: new Date(),
      },
    });
    const custom = await testPrisma.requestTemplate.update({
      where: { key: "de.access" },
      data: { updatedById: user.id },
    });
    const retired = await testPrisma.requestTemplate.create({
      data: {
        key: GERMANY_POSTAL_RIGHTS.erasure.templateKey,
        name: "Retired operator letter",
        requestType: "DELETION",
        channel: "POSTAL",
        isActive: false,
      },
    });
    expect(await expansion(plan)).toMatchObject({ status: "stale" });
    const fresh = await expansion();
    if (fresh.status !== "eligible") throw new Error("Expected a partial plan");
    expect(await expansion(fresh)).toMatchObject({
      status: "applied",
      created: [erasureSlug],
      preserve: [accessSlug],
      templates: [{ preserved: custom.key }, { preserved: retired.key }],
    });
    expect(await testPrisma.broker.findUnique({ where: { slug: accessSlug } })).toEqual(
      customBroker
    );
    for (const template of [custom, retired])
      expect(
        await testPrisma.requestTemplate.findUnique({ where: { id: template.id } })
      ).toEqual(template);
    const erasure = await testPrisma.broker.update({
      where: { slug: erasureSlug },
      data: { isActive: true },
    });
    expect(
      await listEligibleContextsForBroker(
        await getInitialBrokerContext(profile),
        erasure.id,
        "recommended"
      )
    ).toEqual([]);
    expect(await expansion()).toMatchObject({ status: "no-changes" });
  });

  it.each([
    [
      accessSlug,
      GERMANY_POSTAL_RIGHTS.access,
      /Article 15 GDPR.*business address catalogue/,
    ],
    [
      erasureSlug,
      GERMANY_POSTAL_RIGHTS.erasure,
      /consumer marketing database where Article 17 GDPR applies/,
    ],
  ] as const)(
    "prepares and records only the reviewed postal request for %s",
    async (slug, right, wording) => {
      const { actor, profile, input } = await workflowFixture({
        brokerCount: 0,
        catalogue: ["DE", "FR"],
      });
      const plan = await expansion();
      if (plan.status !== "eligible") throw new Error("Expected an expansion preview");
      expect(await expansion(plan)).toMatchObject({ status: "applied" });
      const broker = await testPrisma.broker.findUniqueOrThrow({ where: { slug } });
      const initial = await getInitialBrokerContext({ ...profile, region: "BY" });
      expect(
        await listEligibleContextsForBroker(initial, broker.id, "recommended")
      ).toEqual([]);
      await testPrisma.broker.update({
        where: { id: broker.id },
        data: { isActive: true },
      });
      expect(
        await listEligibleContextsForBroker(initial, broker.id, "recommended")
      ).toMatchObject([{ requestType: right.requestType }]);
      const context = await selectBrokerChoiceContext(initial, right.requestType);
      expect(
        (await listBrokersForChoice({}, context, "recommended", [broker.id])).selected
      ).toMatchObject([
        {
          id: broker.id,
          choice: { route: "manual", postalRightMatchingDetail: right.matchingDetail },
        },
      ]);
      const france = await getInitialBrokerContext({
        ...profile,
        countryCode: "FR",
        region: null,
      });
      expect(
        await listEligibleContextsForBroker(france, broker.id, "recommended")
      ).toEqual([]);
      const scoped = { ...input, brokerIds: [broker.id], requestType: right.requestType };
      const fallback = await findPublishedTemplate({
        jurisdictionId: initial.resolved.jurisdiction.id,
        requestType: right.requestType,
        channel: "POSTAL",
      });
      expect(fallback?.template.key).toBe(right.fallbackKeys[0]);
      const wrongType = right.requestType === "ACCESS" ? "DELETION" : "ACCESS";
      await expect(
        generateRequests(actor, { ...scoped, requestType: wrongType })
      ).rejects.toMatchObject({ code: "BROKER_NOT_SENDABLE" });
      await testPrisma.userProfile.update({
        where: { id: profile.id },
        data: { countryCode: "FR" },
      });
      await expect(generateRequests(actor, scoped)).rejects.toMatchObject({
        code: "BROKER_NOT_SENDABLE",
      });
      await testPrisma.userProfile.update({
        where: { id: profile.id },
        data: { countryCode: "DE", region: "BY" },
      });

      const isAccess = right.requestType === "ACCESS";
      const wrongIdentifier = await addIdentifier(
        actor,
        profile.id,
        isAccess
          ? { type: "OTHER", label: "Unrelated note", value: "Synthetic note" }
          : { type: "PREVIOUS_ADDRESS", value: postalAddress }
      );
      const matching = await addIdentifier(
        actor,
        profile.id,
        isAccess
          ? { type: "OTHER", label: "Company name", value: companyName }
          : { type: "POSTAL_ADDRESS", value: postalAddress }
      );
      const writes = () =>
        Promise.all([
          testPrisma.removalRequest.count(),
          testPrisma.requestSnapshot.count(),
          testPrisma.inboundMailbox.count(),
          testPrisma.rateLimitBucket.count(),
          testPrisma.auditLog.count(),
        ]);
      const before = await writes();
      await expect(
        generateRequests(actor, {
          ...scoped,
          identifierIds: [...input.identifierIds, wrongIdentifier.id],
        })
      ).rejects.toMatchObject({
        code: "VALIDATION_FAILED",
        message: isAccess
          ? "Select a company name to prepare this request."
          : "Select a current postal address to prepare this request.",
      });
      if (isAccess)
        await expect(
          generateRequests(actor, { ...scoped, identifierIds: [matching.id] })
        ).rejects.toMatchObject({
          message: "Select an email or current postal address for the reply.",
        });
      expect(await writes()).toEqual(before);
      const {
        requestIds: [id],
      } = await generateRequests(actor, {
        ...scoped,
        identifierIds: isAccess ? [matching.id, ...input.identifierIds] : [matching.id],
      });
      const request = await getOwnedRequest(actor, id!);
      const draft = request.snapshots[0]!;
      expect(request).toMatchObject({
        channel: "POSTAL",
        legalRuleVersion: { requiresLegalReview: true },
      });
      expect(draft.body).toMatch(wording);
      expect(draft.body).toContain(
        isAccess ? `Company name: ${companyName}` : `Postal address: ${postalAddress}`
      );
      await approveRequest(actor, {
        requestId: id,
        envelopeHash: draft.envelopeHash,
        confirmationAccepted: true,
      });
      expect(await getApprovedManualMessage(actor, id!)).toMatchObject({
        subject: draft.subject,
        body: draft.body,
      });
      expect(await testPrisma.manualSubmission.count()).toBe(0);
      const receipt = await uploadEvidence(actor, {
        kind: "OTHER",
        requestId: id!,
        filename: "fixture-receipt.pdf",
        contentType: "application/pdf",
        body: Buffer.from("%PDF-1.7\nSynthetic postal receipt\n%%EOF"),
      });
      const today = dateInTimeZone(new Date(), "UTC");
      await recordManualSubmission(actor, {
        requestId: id,
        snapshotId: draft.id,
        submittedOn: today,
        receivedOn: today,
        evidenceFileId: receipt.id,
        confirmationAccepted: true,
      });
      expect(await testPrisma.manualSubmission.findFirst()).toMatchObject({
        snapshotId: draft.id,
        evidenceFileId: receipt.id,
      });
      expect(await getOwnedRequest(actor, id!)).toMatchObject({
        status: "WAITING_FOR_BROKER",
        deadlineBasis: "RECORDED_RECEIPT",
      });
      expect(await testPrisma.outboundEmail.count()).toBe(0);
      expect(
        await testPrisma.backgroundJob.count({ where: { type: "SEND_REQUEST" } })
      ).toBe(0);
    }
  );
});
