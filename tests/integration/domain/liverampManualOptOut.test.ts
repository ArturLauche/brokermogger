import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";

import { claimDueJobs } from "@/lib/db/repositories/jobs";
import { saveOnboardingRecord } from "@/lib/db/repositories/onboarding";
import { getApprovedManualMessage } from "@/lib/db/repositories/requestManual";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import { uploadEvidence } from "@/lib/evidence/service";
import { dateInTimeZone } from "@/lib/format/datetime";
import { systemActor } from "@/lib/permissions/actor";
import {
  approveRequest,
  generateRequests,
  prepareFollowUp,
  prepareFollowUpDraft,
} from "@/lib/requests/lifecycle";
import { recordManualSubmission } from "@/lib/requests/manual";
import { clearMemoryStorage } from "@/lib/storage";
import { seedJurisdictions } from "@/prisma/seeds/jurisdictions";
import { seedLegalRules } from "@/prisma/seeds/legalRules";
import { seedRealBrokerDrafts } from "@/prisma/seeds/realBrokers";
import { seedRequestTemplates } from "@/prisma/seeds/templates";
import { testActor } from "../../helpers/actor";
import { testPrisma } from "../../helpers/db";

afterEach(() => clearMemoryStorage());

async function fixture(region = "CA") {
  await seedJurisdictions(testPrisma);
  await seedLegalRules(testPrisma);
  await seedRequestTemplates(testPrisma);
  await seedRealBrokerDrafts(testPrisma);
  const user = await testPrisma.user.create({
    data: { email: `${randomUUID()}@example.org`, createdAt: new Date("2025-01-01") },
  });
  const actor = testActor(user.id);
  const setup = await saveOnboardingRecord(actor, {
    profileId: null,
    complete: true,
    identifiers: [],
    profile: {
      displayName: "My profile",
      legalName: "Alex Sample",
      countryCode: "US",
      region,
      residencyConfirmed: true,
      contactEmail: "alex@example.org",
    },
  });
  const profile = await testPrisma.userProfile.findUniqueOrThrow({
    where: { id: setup.profileId },
  });
  const identifier = await testPrisma.profileIdentifier.findFirstOrThrow({
    where: { profileId: profile.id, type: "EMAIL", isPrimary: true },
  });
  const broker = await testPrisma.broker.findUniqueOrThrow({
    where: { slug: "liveramp" },
  });
  return { user, actor, profile, identifier, broker };
}

describe("LiveRamp California opt-out manual route", () => {
  it("prepares, approves and records a synthetic manual submission with evidence and a follow-up", async () => {
    const f = await fixture();
    const {
      requestIds: [id],
    } = await generateRequests(f.actor, {
      profileId: f.profile.id,
      brokerIds: [f.broker.id],
      requestType: "OPT_OUT",
      identifierIds: [f.identifier.id],
    });
    const requestId = id!;
    const request = await getOwnedRequest(f.actor, requestId);

    expect(request.channel).toBe("WEB_FORM");
    expect(request.destinationType).toBe("PRIVACY_PORTAL_URL");
    expect(request.destinationValue).toBe(
      "https://liveramp.com/privacy/my-privacy-choices"
    );
    expect(request.status).toBe("MANUAL_REVIEW_REQUIRED");
    expect(request.manualReviewReasons.join(" ")).toMatch(/manual review/i);
    expect(request.sentAt).toBeNull();
    expect(request.approvedSnapshotId).toBeNull();
    expect(request.deadlineAt).toBeNull();
    expect(request.snapshots[0]!.body).toMatch(/stop selling and sharing/i);
    expect(request.snapshots[0]!.body).toMatch(
      /An opt out request does not need the same verification as a deletion request/i
    );
    expect(request.snapshots[0]!.body).not.toMatch(/guarantee|will be removed/i);
    expect(
      await testPrisma.outboundEmail.count({ where: { removalRequestId: requestId } })
    ).toBe(0);
    expect(
      await testPrisma.manualSubmission.count({ where: { removalRequestId: requestId } })
    ).toBe(0);

    await approveRequest(f.actor, {
      requestId,
      envelopeHash: request.snapshots[0]!.envelopeHash,
      confirmationAccepted: true,
    });
    const approved = await getOwnedRequest(f.actor, requestId);
    expect(approved.status).toBe("NEEDS_USER_ACTION");
    expect(approved.approvedSnapshotId).toBe(request.currentSnapshotId);
    expect(approved.sentAt).toBeNull();
    expect(approved.deadlineAt).toBeNull();
    expect(
      await testPrisma.outboundEmail.count({ where: { removalRequestId: requestId } })
    ).toBe(0);
    expect(
      await testPrisma.manualSubmission.count({ where: { removalRequestId: requestId } })
    ).toBe(0);
    expect(
      await testPrisma.removalRequestEvent.findFirst({
        where: {
          removalRequestId: requestId,
          message: { contains: "nothing has been submitted" },
        },
      })
    ).not.toBeNull();

    const letter = await getApprovedManualMessage(f.actor, requestId);
    expect(letter.body).toBe(request.snapshots[0]!.body);

    const evidence = await uploadEvidence(f.actor, {
      requestId,
      kind: "OTHER",
      filename: "liveramp-opt-out-confirmation.pdf",
      contentType: "application/pdf",
      body: Buffer.from("%PDF-1.7\nSynthetic LiveRamp opt-out confirmation\n%%EOF"),
    });
    expect(evidence.storageState).toBe("READY");

    const today = dateInTimeZone(new Date(), "UTC");
    await recordManualSubmission(f.actor, {
      requestId,
      snapshotId: approved.currentSnapshotId!,
      submittedOn: today,
      receivedOn: today,
      evidenceFileId: evidence.id,
      confirmationAccepted: true,
    });
    const submitted = await getOwnedRequest(f.actor, requestId);
    expect(submitted.status).toBe("WAITING_FOR_BROKER");
    expect(submitted.sentAt).not.toBeNull();
    expect(submitted.deadlineAt).not.toBeNull();
    expect(submitted.deadlineIsEstimate).toBe(true);
    const submission = await testPrisma.manualSubmission.findFirstOrThrow({
      where: { removalRequestId: requestId },
    });
    expect(submission).toMatchObject({
      snapshotId: approved.currentSnapshotId,
      evidenceFileId: evidence.id,
      submittedOn: new Date(`${today}T00:00:00.000Z`),
    });
    expect(
      await testPrisma.removalRequestEvent.findFirst({
        where: {
          removalRequestId: requestId,
          message: { contains: "not confirmed by the broker" },
        },
      })
    ).not.toBeNull();
    expect(
      await testPrisma.outboundEmail.count({ where: { removalRequestId: requestId } })
    ).toBe(0);

    const deadlineBeforeFollowUp = submitted.deadlineAt;
    await prepareFollowUp(f.actor, requestId);
    const [job] = await claimDueJobs("liveramp-follow-up", 1);
    expect(job?.type).toBe("PREPARE_FOLLOW_UP");
    await prepareFollowUpDraft(systemActor(job!.id), requestId, 1, job!);
    const followedUp = await getOwnedRequest(f.actor, requestId);
    expect(followedUp.currentSnapshotId).not.toBe(approved.currentSnapshotId);
    expect(["MANUAL_REVIEW_REQUIRED", "AWAITING_USER_APPROVAL"]).toContain(
      followedUp.status
    );
    expect(followedUp.deadlineAt).toEqual(deadlineBeforeFollowUp);
    expect(
      await testPrisma.removalRequestEvent.findFirst({
        where: {
          removalRequestId: requestId,
          message: { contains: "Nothing will be sent without fresh approval" },
        },
      })
    ).not.toBeNull();

    const broker = await testPrisma.broker.findUniqueOrThrow({
      where: { id: f.broker.id },
    });
    expect(broker.notes).toMatch(/not a deletion/i);
    expect(broker.notes).toMatch(/does not guarantee removal/i);
    const legalVersion = await testPrisma.legalRuleVersion.findUniqueOrThrow({
      where: { id: request.legalRuleVersionId! },
    });
    expect(legalVersion.riskNotes).toMatch(/not a deletion/i);
  });

  it("rejects the reviewed route for a non-California profile", async () => {
    const f = await fixture("NY");
    await expect(
      generateRequests(f.actor, {
        profileId: f.profile.id,
        brokerIds: [f.broker.id],
        requestType: "OPT_OUT",
        identifierIds: [f.identifier.id],
      })
    ).rejects.toMatchObject({ code: "BROKER_NOT_SENDABLE" });
    expect(
      await testPrisma.removalRequest.count({ where: { profileId: f.profile.id } })
    ).toBe(0);
  });

  it("rejects a California deletion because only opt-out was reviewed", async () => {
    const f = await fixture();
    await expect(
      generateRequests(f.actor, {
        profileId: f.profile.id,
        brokerIds: [f.broker.id],
        requestType: "DELETION",
        identifierIds: [f.identifier.id],
      })
    ).rejects.toMatchObject({ code: "BROKER_NOT_SENDABLE" });
    expect(
      await testPrisma.removalRequest.count({ where: { profileId: f.profile.id } })
    ).toBe(0);
  });
});
