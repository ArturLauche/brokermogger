import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GERMANY_POSTAL_RIGHTS } from "@/lib/brokers/requirements";
import { PRIVATE_POSTAL_REPLY } from "@/lib/requests/replyContactChoice";
import {
  findPublishedTemplate,
  getInitialBrokerContext,
  listBrokersForChoice,
  listEligibleContextsForBroker,
  selectBrokerChoiceContext,
} from "@/lib/db/repositories/catalog";
import { addIdentifier, updateOwnedIdentifier } from "@/lib/db/repositories/profiles";
import { printablePostalText, renderPostalPdf } from "@/lib/requests/postalPdf";
import { getApprovedManualMessage } from "@/lib/db/repositories/requestManual";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import { uploadEvidence } from "@/lib/evidence/service";
import { dateInTimeZone } from "@/lib/format/datetime";
import {
  approveRequest,
  generateRequests,
  prepareFollowUp,
  prepareFollowUpDraft,
} from "@/lib/requests/lifecycle";
import { regenerateRequestDraft, editRequestDraft } from "@/lib/requests/editing";
import { readApprovalEnvelope } from "@/lib/requests/envelope";
import { claimDueJobs } from "@/lib/db/repositories/jobs";
import { receivingOwner } from "@/lib/db/repositories/inboundMailboxes";
import { systemActor } from "@/lib/permissions/actor";
import { resetEnvCacheForTests } from "@/lib/config/env";
import { publishTemplate, saveDraft, startDraft } from "@/lib/admin/templates";
import { testActor } from "../../helpers/actor";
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
const alternateAddress = "2 Reply Lane, 00000 Sample City, Germany";
const alternateEmail = "selected@example.org";

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCacheForTests();
});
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

  it("preserves occupied broker slugs and reports a retired letter as blocked", async () => {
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
      templates: [
        { created: GERMANY_POSTAL_RIGHTS.access.templateKey },
        { blocked: { key: retired.key, reason: expect.stringContaining("occupied") } },
      ],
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

  it("uses the scoped letter until an operator publishes a fallback override", async () => {
    const { user, profile } = await workflowFixture({ brokerCount: 0 });
    await testPrisma.user.update({
      where: { id: user.id },
      data: { role: "INSTANCE_ADMIN" },
    });
    const actor = testActor(user.id, "INSTANCE_ADMIN");
    const plan = await expansion();
    if (plan.status !== "eligible") throw new Error("Expected an expansion preview");
    await expansion(plan);
    const right = GERMANY_POSTAL_RIGHTS.erasure;
    const shipped = await testPrisma.requestTemplate.findUniqueOrThrow({
      where: { key: "de.deletion" },
      include: { versions: true },
    });
    const scoped = {
      jurisdictionId: shipped.jurisdictionId,
      requestType: "DELETION",
      channel: "POSTAL",
      germanyPostalRight: right,
    } as const;
    expect((await findPublishedTemplate(scoped))?.template.key).toBe(right.templateKey);
    const draft = await startDraft(actor, {
      templateId: shipped.id,
      versionId: shipped.versions[0]!.id,
      expectedUpdatedAt: shipped.updatedAt.toISOString(),
    });
    const revision = async () =>
      (
        await testPrisma.requestTemplate.findUniqueOrThrow({
          where: { id: shipped.id },
        })
      ).updatedAt.toISOString();
    await saveDraft(actor, {
      ...draft,
      expectedUpdatedAt: await revision(),
      ...shipped.versions[0],
      bodyTemplate:
        shipped.versions[0]!.bodyTemplate + "\n\nSynthetic operator scope review.",
      changeNotes: "Review the synthetic postal route.",
    });
    const broker = await testPrisma.broker.update({
      where: { slug: erasureSlug },
      data: { isActive: true },
    });
    expect((await findPublishedTemplate(scoped))?.template.key).toBe(right.templateKey);
    expect(await expansion()).toMatchObject({
      status: "no-changes",
      templates: [
        { preserved: GERMANY_POSTAL_RIGHTS.access.templateKey },
        { preserved: right.templateKey },
      ],
    });
    const edited = await testPrisma.requestTemplateVersion.findUniqueOrThrow({
      where: { id: draft.versionId },
    });
    await publishTemplate(actor, {
      ...draft,
      expectedUpdatedAt: await revision(),
      checksum: edited.checksum,
      reviewed: "yes",
    });
    expect((await findPublishedTemplate(scoped))?.version.id).toBe(edited.id);
    expect(await expansion()).toMatchObject({
      status: "no-changes",
      templates: [
        { preserved: GERMANY_POSTAL_RIGHTS.access.templateKey },
        {
          preserved: shipped.key,
          published: { version: edited.version, checksum: edited.checksum },
        },
      ],
    });
    expect(
      await listEligibleContextsForBroker(
        await getInitialBrokerContext(profile),
        broker.id,
        "recommended"
      )
    ).toMatchObject([{ requestType: "DELETION" }]);
  });

  it("offers a configured private receiving alias without disclosing Vault contacts", async () => {
    const { actor, profile, input } = await workflowFixture({ brokerCount: 0 });
    const plan = await expansion();
    if (plan.status !== "eligible") throw new Error("Expected an expansion preview");
    await expansion(plan);
    const broker = await testPrisma.broker.update({
      where: { slug: accessSlug },
      data: { isActive: true },
    });
    const employer = await addIdentifier(actor, profile.id, {
      type: "EMPLOYER",
      value: companyName,
    });
    await addIdentifier(actor, profile.id, {
      type: "POSTAL_ADDRESS",
      value: postalAddress,
    });
    const access = {
      ...input,
      requestType: "ACCESS",
      brokerIds: [broker.id],
      identifierIds: [employer.id],
      replyContactId: PRIVATE_POSTAL_REPLY,
    };
    await expect(generateRequests(actor, access)).rejects.toMatchObject({
      details: { fieldErrors: { replyContactId: expect.any(String) } },
    });
    vi.stubEnv("RESEND_RECEIVING_DOMAIN", "replies.example.org");
    vi.stubEnv("RESEND_API_KEY", "test-receiving-key");
    vi.stubEnv("RESEND_WEBHOOK_SECRET", "test-webhook-key");
    resetEnvCacheForTests();
    const {
      requestIds: [id],
    } = await generateRequests(actor, access);
    const request = await getOwnedRequest(actor, id!);
    const draft = request.snapshots[0]!;
    const envelope = readApprovalEnvelope(draft);
    const alias = envelope.postalReply!.value;
    expect(alias).toMatch(/^bm-[a-f0-9]+@replies\.example\.org$/);
    expect(envelope.replyTo).not.toBe(alias);
    expect(envelope.identifierIds).toEqual([employer.id]);
    expect(envelope.postalReply).toMatchObject({
      type: "EMAIL",
      replyIdentifierId: null,
    });
    expect(draft.body).toContain(`Please use ${alias} to arrange a secure response.`);
    expect(draft.body).toContain(`Employer name: ${companyName}`);
    expect(draft.body).not.toContain("alex@example.org");
    expect(draft.body).not.toContain(postalAddress);
    expect(await receivingOwner([alias])).toBe(actor.userId);
    await approveRequest(actor, {
      requestId: id,
      envelopeHash: draft.envelopeHash,
      confirmationAccepted: true,
    });
    vi.stubEnv("RESEND_RECEIVING_DOMAIN", "");
    resetEnvCacheForTests();
    await expect(getApprovedManualMessage(actor, id!)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    // The owner posted this exact letter before the alias was retired.
    await recordManualSubmission(actor, {
      requestId: id!,
      snapshotId: draft.id,
      submittedOn: dateInTimeZone(new Date(), "UTC"),
      receivedOn: null,
      evidenceFileId: null,
      confirmationAccepted: true,
    });
    expect(await getOwnedRequest(actor, id!)).toMatchObject({
      status: "WAITING_FOR_BROKER",
      currentSnapshotId: draft.id,
      approvedSnapshotId: draft.id,
    });
    expect(await getApprovedManualMessage(actor, id!)).toMatchObject({
      body: draft.body,
      envelope,
    });
    expect(await testPrisma.outboundEmail.count()).toBe(0);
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
      const {
        actor,
        profile,
        input,
        brokers: [otherBroker],
      } = await workflowFixture({
        brokerCount: 1,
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
        jurisdictionId: initial.resolved.jurisdiction!.id,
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
      const replyValue = isAccess ? alternateEmail : alternateAddress;
      const chosenReply = await addIdentifier(actor, profile.id, {
        type: isAccess ? "EMAIL" : "POSTAL_ADDRESS",
        value: replyValue,
      });
      const matchingRequest = { ...scoped, identifierIds: [matching.id] };
      const addressed = { ...matchingRequest, replyContactId: chosenReply.id };
      const before = await writes();
      await testPrisma.broker.update({
        where: { id: broker.id },
        data: { verificationStatus: "CONTACT_VERIFIED" },
      });
      expect(
        await listEligibleContextsForBroker(initial, broker.id, "recommended")
      ).toEqual([]);
      await expect(generateRequests(actor, addressed)).rejects.toMatchObject({
        code: "BROKER_NOT_SENDABLE",
      });
      await testPrisma.broker.update({
        where: { id: broker.id },
        data: { verificationStatus: "REQUEST_METHOD_VERIFIED" },
      });
      await expect(
        generateRequests(actor, { ...addressed, brokerIds: [otherBroker!.id, broker.id] })
      ).rejects.toMatchObject({
        details: { fieldErrors: { brokerIds: expect.any(String) } },
      });
      await expect(
        generateRequests(actor, { ...addressed, identifierIds: [wrongIdentifier.id] })
      ).rejects.toMatchObject({
        details: { fieldErrors: { identifierIds: expect.any(String) } },
      });
      await expect(generateRequests(actor, matchingRequest)).rejects.toMatchObject({
        details: { fieldErrors: { replyContactId: expect.any(String) } },
      });
      await expect(
        generateRequests(actor, {
          ...addressed,
          replyContactId: [chosenReply.id, input.identifierIds[0]],
        })
      ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
      expect(await writes()).toEqual(before);
      const {
        requestIds: [id],
      } = await generateRequests(actor, addressed);
      const currentDraft = async () => (await getOwnedRequest(actor, id!)).snapshots[0]!;
      const approve = async () =>
        approveRequest(actor, {
          requestId: id,
          envelopeHash: (await currentDraft()).envelopeHash,
          confirmationAccepted: true,
        });
      const employerLabel = (label: string) =>
        updateOwnedIdentifier(actor, matching.id, {
          type: "OTHER",
          label,
          value: companyName,
        });
      if (isAccess) {
        await employerLabel("Unrelated note");
        await expect(approve()).rejects.toMatchObject({ code: "CONFLICT" });
        await employerLabel("company NAME");
      }
      await regenerateRequestDraft(actor, id!, (await currentDraft()).id);
      let draft = await currentDraft();
      const request = await getOwnedRequest(actor, id!);
      expect(request).toMatchObject({
        channel: "POSTAL",
        legalRuleVersion: { requiresLegalReview: true },
        includedIdentifierIds: expect.arrayContaining([matching.id, chosenReply.id]),
        includedIdentifiers: [{ masked: matching.maskedPreview }],
      });
      const envelope = readApprovalEnvelope(draft);
      expect(envelope.replyTo).not.toBe(replyValue);
      expect(envelope.postalReply).toEqual({
        matchingIdentifierId: matching.id,
        replyIdentifierId: chosenReply.id,
        type: isAccess ? "EMAIL" : "POSTAL_ADDRESS",
        value: replyValue,
      });
      expect(draft.body).toMatch(wording);
      expect(draft.body).toContain(
        isAccess ? `Employer name: ${companyName}` : `Postal address: ${postalAddress}`
      );
      expect(draft.body).toContain(
        isAccess
          ? `Please use ${replyValue} to arrange a secure response.`
          : `Please reply by post to ${replyValue} and confirm what action you took.`
      );
      expect(draft.body).not.toContain(`: ${replyValue}`);
      expect(draft.body).not.toContain("alex@example.org");
      await expect(
        editRequestDraft(actor, {
          requestId: id,
          previousSnapshotId: draft.id,
          subject: draft.subject,
          body: draft.body.replace(replyValue, "wrong@example.org"),
        })
      ).rejects.toMatchObject({ code: "CONFLICT" });
      await approve();
      if (isAccess) {
        await employerLabel("Company Name");
        expect((await getOwnedRequest(actor, id!)).approvedSnapshotId).toBe(draft.id);
        await employerLabel("Unrelated note");
        expect((await getOwnedRequest(actor, id!)).approvedSnapshotId).toBeNull();
        await expect(
          recordManualSubmission(actor, {
            requestId: id!,
            snapshotId: draft.id,
            submittedOn: dateInTimeZone(new Date(), "UTC"),
            receivedOn: null,
            evidenceFileId: null,
            confirmationAccepted: true,
          })
        ).rejects.toMatchObject({ code: "CONFLICT" });
        await employerLabel("Company name");
        await regenerateRequestDraft(actor, id!, draft.id);
        draft = await currentDraft();
        await approve();
      }
      const download = { snapshotId: draft.id, postalPdf: true };
      const approved = await getApprovedManualMessage(actor, id!, download);
      await expect(
        getApprovedManualMessage(testActor("another-owner"), id!, download)
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        getApprovedManualMessage(actor, id!, { ...download, snapshotId: "previous" })
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(approved).toMatchObject({
        subject: draft.subject,
        body: draft.body,
        envelope: { postalReply: envelope.postalReply },
      });
      if (isAccess) {
        expect(printablePostalText("Grüße aus Köln, Łódź und München")).toBe(true);
        const pdf = Buffer.from(
          await renderPostalPdf({
            ...approved,
            body: "Grüße aus Köln.\n".repeat(150) + draft.body,
          })
        ).toString("latin1");
        expect(pdf.match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(2);
        expect(pdf).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
        await expect(
          renderPostalPdf({ ...approved, body: "東京" })
        ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
      }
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
      const beforeMove = await getOwnedRequest(actor, id!);
      const move = (countryCode: string) =>
        testPrisma.userProfile.update({
          where: { id: profile.id },
          data: { countryCode, region: null },
        });
      await move("CA");
      await expect(prepareFollowUp(actor, id!)).rejects.toMatchObject({
        code: "LEGAL_RULE_UNAVAILABLE",
      });
      expect(await getOwnedRequest(actor, id!)).toMatchObject({
        status: "WAITING_FOR_BROKER",
        deadlineAt: beforeMove.deadlineAt,
        deadlineSnapshotId: draft.id,
        currentSnapshotId: draft.id,
      });
      await move("DE");
      const changeEmployer = (value: string) =>
        updateOwnedIdentifier(actor, matching.id, { type: "EMPLOYER", value });
      const changed = isAccess ? await changeEmployer("North GmbH") : null;
      await prepareFollowUp(actor, id!);
      const [job] = await claimDueJobs("synthetic-postal-follow-up", 1);
      const prepare = () => prepareFollowUpDraft(systemActor(job!.id), id!, 1, job!);
      const method = await testPrisma.brokerContactMethod.findFirstOrThrow({
        where: { brokerId: broker.id, type: "POSTAL", isActive: true },
      });
      const setSource = (sourceUrl: string | null) =>
        testPrisma.brokerContactMethod.update({
          where: { id: method.id },
          data: { sourceUrl },
        });
      await setSource(null);
      await expect(prepare()).rejects.toMatchObject({ code: "BROKER_NOT_SENDABLE" });
      expect((await currentDraft()).id).toBe(draft.id);
      await setSource(method.sourceUrl);
      const review = await testPrisma.broker.update({
        where: { id: broker.id },
        data: { lastVerifiedAt: null },
      });
      expect(review.lastVerifiedAt).toBeNull();
      await expect(prepare()).rejects.toMatchObject({ code: "BROKER_NOT_SENDABLE" });
      expect((await currentDraft()).id).toBe(draft.id);
      await testPrisma.broker.update({
        where: { id: broker.id },
        data: { lastVerifiedAt: broker.lastVerifiedAt },
      });
      await prepare();
      const reminder = await currentDraft();
      expect(reminder.id).not.toBe(draft.id);
      expect(reminder.body).toContain(
        `Please reply in writing to ${replyValue} and confirm`
      );
      expect(reminder.body).toContain(
        isAccess ? "Employer name: North GmbH" : `Postal address: ${postalAddress}`
      );
      const checkMask = async (masked: string) => {
        expect
          .soft((await getOwnedRequest(actor, id!)).includedIdentifiers)
          .toEqual([{ type: "EMPLOYER", masked }]);
      };
      if (changed) {
        await checkMask(changed.maskedPreview);
        // Simulate a pre-upgrade follow-up with the original letter's display fields.
        await testPrisma.removalRequest.update({
          where: { id: id! },
          data: {
            includedIdentifiers: [
              { type: matching.type, masked: matching.maskedPreview },
            ],
          },
        });
        await expect.soft(approve()).rejects.toMatchObject({ code: "CONFLICT" });
      }
      const revised = isAccess ? await changeEmployer("West AG") : null;
      await regenerateRequestDraft(actor, id!, reminder.id);
      const regeneratedReminder = await currentDraft();
      if (revised) {
        expect(regeneratedReminder.body).toContain("Employer name: West AG");
        await checkMask(revised.maskedPreview);
      }
      expect(readApprovalEnvelope(regeneratedReminder).postalReply).toEqual(
        envelope.postalReply
      );
      expect(regeneratedReminder.body).toContain(
        `Please reply in writing to ${replyValue} and confirm`
      );
      await approve();
      expect(await testPrisma.outboundEmail.count()).toBe(0);
      expect(
        await testPrisma.backgroundJob.count({ where: { type: "SEND_REQUEST" } })
      ).toBe(0);
    }
  );
});
