import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { checkAvailability } from "@/app/availability/actions";
import { applyCatalogueInstall, resolveCatalogueTarget } from "@/lib/catalogue/install";
import { findPublishedTemplate } from "@/lib/db/repositories/catalog";
import { claimDueJobs } from "@/lib/db/repositories/jobs";
import { saveOnboardingRecord } from "@/lib/db/repositories/onboarding";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import { dateInTimeZone } from "@/lib/format/datetime";
import { createJobHandlers } from "@/lib/jobs/handlers";
import { runClaimedJob } from "@/lib/jobs/queue";
import { regenerateRequestDraft } from "@/lib/requests/editing";
import {
  approveRequest,
  generateRequests,
  prepareFollowUp,
} from "@/lib/requests/lifecycle";
import { recordManualSubmission } from "@/lib/requests/manual";
import { testActor } from "../../helpers/actor";
import { testPrisma } from "../../helpers/db";
import { TEST_DATABASE_URL } from "../../setup/integration-env";

async function installReviewedCatalogue() {
  const target = await resolveCatalogueTarget(testPrisma, TEST_DATABASE_URL);
  const result = await applyCatalogueInstall(testPrisma, target);
  expect(result.status).toBe("applied");
}

describe("France ACCESS end-to-end catalogue workflow", () => {
  it("resolves France ACCESS on /availability and prepares manual requests in English and French without SMTP", async () => {
    await installReviewedCatalogue();

    const formData = new FormData();
    formData.set("area", "FR");
    formData.set("type", "ACCESS");
    const availability = await checkAvailability(null, formData);
    expect(availability?.kind).toBe("ready");
    if (!availability || availability.kind !== "ready") return;
    const accessChoice = availability.choices.find((c) => c.type === "ACCESS");
    expect(accessChoice).toBeDefined();
    expect(accessChoice!.count).toBeGreaterThan(0);
    expect(accessChoice!.channelCounts.WEB_FORM ?? 0).toBeGreaterThan(0);

    const france = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "FR" },
    });

    // Omitted locale -> explicit English template (never arbitrary non-en fallback)
    const defaultTpl = await findPublishedTemplate({
      jurisdictionId: france.id,
      requestType: "ACCESS",
      channel: "WEB_FORM",
    });
    expect(defaultTpl?.template.key).toBe("generic.access");
    expect(defaultTpl?.version.locale).toBe("en");

    // Requested French locale -> localized French template
    const frenchTpl = await findPublishedTemplate({
      jurisdictionId: france.id,
      requestType: "ACCESS",
      channel: "WEB_FORM",
      locale: "fr",
    });
    expect(frenchTpl?.template.key).toBe("generic.access.fr");
    expect(frenchTpl?.version.locale).toBe("fr");

    // Unsupported locale -> explicit English fallback
    const fallbackTpl = await findPublishedTemplate({
      jurisdictionId: france.id,
      requestType: "ACCESS",
      channel: "WEB_FORM",
      locale: "ja",
    });
    expect(fallbackTpl?.template.key).toBe("generic.access");
    expect(fallbackTpl?.version.locale).toBe("en");

    // Prepare real manual requests for a French profile
    const user = await testPrisma.user.create({
      data: { email: `${randomUUID()}@example.org`, createdAt: new Date("2025-01-01") },
    });
    const actor = testActor(user.id);
    const setup = await saveOnboardingRecord(actor, {
      profileId: null,
      complete: true,
      identifiers: [],
      profile: {
        displayName: "France profile",
        legalName: "Camille Exemple",
        countryCode: "FR",
        region: "",
        residencyConfirmed: true,
        contactEmail: "camille@example.org",
      },
    });
    const identifier = await testPrisma.profileIdentifier.findFirstOrThrow({
      where: { profileId: setup.profileId, type: "EMAIL", isPrimary: true },
    });
    const broker = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: "kaspr" },
    });

    const frGenerated = await generateRequests(actor, {
      profileId: setup.profileId,
      brokerIds: [broker.id],
      requestType: "ACCESS",
      identifierIds: [identifier.id],
      documentLocale: "fr",
    });
    const frRequest = await getOwnedRequest(actor, frGenerated.requestIds[0]!);
    expect(frRequest.channel).toBe("WEB_FORM");
    expect(frRequest.sentAt).toBeNull();
    expect(frRequest.snapshots[0]!.body).toMatch(/Madame, Monsieur/i);
    expect(frRequest.snapshots[0]!.body).not.toMatch(/Szanowni/);

    const replacement = await regenerateRequestDraft(
      actor,
      frRequest.id,
      frRequest.currentSnapshotId!
    );
    const regenerated = await getOwnedRequest(actor, frRequest.id);
    expect(replacement.snapshotId).not.toBe(frRequest.currentSnapshotId);
    expect(regenerated.snapshots[0]).toMatchObject({
      locale: "fr",
      templateVersionId: frenchTpl!.version.id,
      body: expect.stringMatching(/Madame, Monsieur/i),
    });
    expect(regenerated.approvedSnapshotId).toBeNull();

    await approveRequest(actor, {
      requestId: regenerated.id,
      envelopeHash: regenerated.snapshots[0]!.envelopeHash,
      confirmationAccepted: true,
    });
    await recordManualSubmission(actor, {
      requestId: regenerated.id,
      snapshotId: replacement.snapshotId,
      submittedOn: dateInTimeZone(new Date(), user.timezone),
      receivedOn: null,
      evidenceFileId: null,
      confirmationAccepted: true,
    });
    await testPrisma.requestTemplate.create({
      data: {
        key: "operator.follow-up.fr",
        name: "French follow-up",
        requestType: "FOLLOW_UP",
        createdById: user.id,
        versions: {
          create: {
            version: 1,
            locale: "fr",
            status: "PUBLISHED",
            subjectTemplate: "Relance {{request.reference}}",
            bodyTemplate:
              "Madame, Monsieur, merci de confirmer la réception de ma demande.",
            checksum: "f".repeat(64),
          },
        },
      },
    });
    await prepareFollowUp(actor, regenerated.id);
    const [job] = await claimDueJobs("french-follow-up", 1);
    expect(job?.type).toBe("PREPARE_FOLLOW_UP");
    await runClaimedJob(job!, createJobHandlers());
    const followUp = await getOwnedRequest(actor, regenerated.id);
    expect(followUp.snapshots[0]).toMatchObject({
      locale: "fr",
      subject: `Relance ${frRequest.externalReference}`,
    });
    expect(followUp.approvedSnapshotId).toBeNull();

    // Unverified drafts (e.g. epsilon) remain blocked from preparation
    const unverifiedDraft = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: "epsilon" },
    });
    await expect(
      generateRequests(actor, {
        profileId: setup.profileId,
        brokerIds: [unverifiedDraft.id],
        requestType: "ACCESS",
        identifierIds: [identifier.id],
      })
    ).rejects.toMatchObject({ code: "BROKER_NOT_SENDABLE" });
  });
});
