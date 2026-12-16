import { randomUUID } from "node:crypto";
import { encryptSnapshotText, readSnapshotText } from "@/lib/requests/snapshot";
import { readApprovalEnvelope, sealApprovalEnvelope } from "@/lib/requests/envelope";
import { afterEach, describe, expect, it } from "vitest";

import { messageUseBlocker } from "@/lib/db/repositories/requestApprovedMessage";
import { claimDueJobs } from "@/lib/db/repositories/jobs";
import { createPreparedDrafts } from "@/lib/db/repositories/requestGeneration";
import { getApprovedManualMessage } from "@/lib/db/repositories/requestManual";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import { clearMockOutbox, getMockOutbox } from "@/lib/email/providers/mock";
import { systemActor } from "@/lib/permissions/actor";
import { prepareRequestDrafts } from "@/lib/requests/generation";
import {
  approveRequest,
  generateRequests,
  sendApprovedRequest,
} from "@/lib/requests/lifecycle";
import { recordManualSubmission } from "@/lib/requests/manual";
import { editRequestDraft, regenerateRequestDraft } from "@/lib/requests/editing";

import { lockTemplateSeedScope } from "@/prisma/seeds/templates";
import { testPrisma as db, waitForBlockedTransaction } from "../../helpers/db";
import {
  verifyAdultProfile,
  workflowFixture,
  workflowProfileFixture,
} from "../../helpers/workflow";

afterEach(clearMockOutbox);

async function fixture(channel: "EMAIL" | "POSTAL" = "EMAIL") {
  const f = await workflowFixture();
  if (channel === "POSTAL")
    await db.brokerContactMethod.updateMany({
      where: { brokerId: f.brokers[0]!.id },
      data: { type: channel, value: "Sample postbox" },
    });
  const {
    requestIds: [id],
  } = await generateRequests(f.actor, { ...f.input, requestType: "ACCESS" });
  const request = await getOwnedRequest(f.actor, id!);
  const command = {
    requestId: request.id,
    envelopeHash: request.snapshots[0]!.envelopeHash!,
    confirmationAccepted: true,
  };
  return { ...f, request, command };
}

async function withdraw(versionId: string) {
  const version = await db.requestTemplateVersion.findUniqueOrThrow({
    where: { id: versionId },
  });
  await db.requestTemplate.update({
    where: { id: version.templateId },
    data: { isActive: false },
  });
}

function publishOverride(
  tx: Pick<typeof db, "requestTemplate">,
  jurisdictionId: string,
  createdById: string
) {
  return tx.requestTemplate.create({
    data: {
      jurisdictionId,
      key: "operator.postal",
      requestType: "ACCESS",
      channel: "POSTAL",
      name: "Local access letter",
      createdById,
      versions: {
        create: {
          version: 1,
          status: "PUBLISHED",
          subjectTemplate: "Access",
          bodyTemplate: "Request for information",
          checksum: "a".repeat(64),
        },
      },
    },
  });
}

describe("live routing of sealed letters", () => {
  it("rejects a household draft if membership ends between rendering and commit", async () => {
    const f = await workflowFixture();
    const member = await verifyAdultProfile(f);
    const { drafts, fairUse } = await prepareRequestDrafts(f.actor, f.input);
    await db.householdMember.update({
      where: { id: member.id },
      data: { deletedAt: new Date() },
    });
    await expect(createPreparedDrafts(f.actor, drafts, fairUse)).rejects.toMatchObject({
      code: "CONSENT_INVALID",
    });
    expect(await db.removalRequest.count()).toBe(0);
    expect(await db.requestSnapshot.count()).toBe(0);
  });

  it.each(["approval", "editing"])(
    "requires current recipient proof before %s of an old custom draft",
    async (action) => {
      const f = await fixture();
      const saved = await db.requestSnapshot.findUniqueOrThrow({
        where: { id: f.request.currentSnapshotId! },
      });
      const variables = saved.variables as Record<string, string>;
      const old = {
        sendingIdentityDigest: variables.sendingIdentityDigest!,
        followUpNumber: "0",
        followUpKind: "FOLLOW_UP",
      };
      const text = readSnapshotText(saved);
      const id = randomUUID();
      const previous = await db.requestSnapshot.create({
        data: {
          ...saved,
          id,
          version: saved.version + 1,
          variables: old,
          payloadEnc: encryptSnapshotText(id, text.subject, text.body),
          ...sealApprovalEnvelope({ ...readApprovalEnvelope(saved), snapshotId: id }),
        },
      });
      await db.removalRequest.update({
        where: { id: f.request.id },
        data: { currentSnapshotId: id },
      });

      await db.broker.update({
        where: { id: f.request.brokerId },
        data: { legalName: "Changed recipient", tradingNames: [] },
      });
      const attempt =
        action === "editing"
          ? editRequestDraft(f.actor, {
              requestId: f.request.id,
              previousSnapshotId: previous.id,
              subject: "Access",
              body: "Please provide a copy of my personal data.",
            })
          : approveRequest(f.actor, {
              ...f.command,
              envelopeHash: previous.envelopeHash,
            });
      await expect(attempt).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await db.requestSnapshot.count()).toBe(2);
      expect(await db.outboundEmail.count()).toBe(0);
      await regenerateRequestDraft(f.actor, f.request.id, previous.id);
      const current = (await getOwnedRequest(f.actor, f.request.id)).snapshots[0]!;
      expect(current.body).toContain("Changed recipient");
      const retained = await db.requestSnapshot.findUniqueOrThrow({
        where: { id: previous.id },
      });
      expect(retained).toEqual(previous);
      expect(readSnapshotText(retained)).toMatchObject({
        subject: text.subject,
        body: text.body,
      });
      await approveRequest(f.actor, { ...f.command, envelopeHash: current.envelopeHash });
    }
  );

  it("rolls a rendered batch back when its effective template is withdrawn", async () => {
    const f = await workflowFixture();
    const { drafts, fairUse } = await prepareRequestDrafts(f.actor, {
      ...f.input,
      requestType: "ACCESS",
    });
    await withdraw(drafts[0]!.templateVersionId);
    await expect(createPreparedDrafts(f.actor, drafts, fairUse)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await db.removalRequest.count()).toBe(0);
    expect(await db.rateLimitBucket.count()).toBe(0);
  });

  it("rejects approval of a withdrawn published version and permits explicit regeneration", async () => {
    const f = await fixture();
    const blocker = () =>
      messageUseBlocker(f.actor, f.request.id, f.request.currentSnapshotId!, "approval");
    expect(await blocker()).toBeNull();
    await withdraw(f.request.templateVersionId!);
    expect(await blocker()).toBe("CONFLICT");
    await expect(approveRequest(f.actor, f.command)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(
      await db.consentRecord.count({ where: { purpose: "REQUEST_SUBMISSION" } })
    ).toBe(0);
    expect(await db.outboundEmail.count()).toBe(0);
    await regenerateRequestDraft(f.actor, f.request.id, f.request.currentSnapshotId!);
    const fresh = await getOwnedRequest(f.actor, f.request.id);
    expect(fresh.templateVersionId).not.toBe(f.request.templateVersionId);
    expect(await blocker()).toBe("CONFLICT");
    expect(
      await messageUseBlocker(f.actor, f.request.id, fresh.currentSnapshotId!, "approval")
    ).toBeNull();
    await expect(approveRequest(f.actor, f.command)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await approveRequest(f.actor, {
      ...f.command,
      envelopeHash: fresh.snapshots[0]!.envelopeHash,
    });
    expect(await db.requestSnapshot.count()).toBe(2);
    expect(await db.outboundEmail.count()).toBe(1);
  });

  it.each(["preferred contact", "template"] as const)(
    "holds a leased send if the %s changed after approval",
    async (change) => {
      const f = await fixture();
      await approveRequest(f.actor, f.command);
      const [lease] = await claimDueJobs("stale-route", 1);
      expect(lease?.type).toBe("SEND_REQUEST");
      if (change === "template") await withdraw(f.request.templateVersionId!);
      else
        await db.brokerContactMethod.create({
          data: {
            brokerId: f.request.brokerId,
            type: "EMAIL",
            value: "new-contact@example.org",
            isVerified: true,
            isPreferred: true,
          },
        });
      await sendApprovedRequest(
        systemActor(lease!.id),
        f.request.id,
        1,
        f.request.currentSnapshotId!,
        lease!
      );
      expect(getMockOutbox()).toHaveLength(0);
      expect(await db.outboundEmail.findFirstOrThrow()).toMatchObject({
        dispatchState: "CANCELLED",
      });
      const held = await getOwnedRequest(f.actor, f.request.id);
      expect(held).toMatchObject({
        status: "NEEDS_USER_ACTION",
        approvedSnapshotId: null,
      });
      expect(held.snapshots[0]?.body).toBe(f.request.snapshots[0]?.body);
    }
  );

  it("prevents a stale postal download after the method is retired without rewriting the seal", async () => {
    const f = await fixture("POSTAL");
    await approveRequest(f.actor, f.command);
    const blocker = () =>
      messageUseBlocker(f.actor, f.request.id, f.request.currentSnapshotId!, "download");
    expect(await blocker()).toBeNull();
    expect((await getApprovedManualMessage(f.actor, f.request.id)).body).toEqual(
      f.request.snapshots[0]?.body
    );
    await db.brokerContactMethod.updateMany({
      where: { brokerId: f.request.brokerId },
      data: { isActive: false },
    });
    expect(await blocker()).toBe("BROKER_NOT_SENDABLE");
    await expect(getApprovedManualMessage(f.actor, f.request.id)).rejects.toMatchObject({
      code: "BROKER_NOT_SENDABLE",
    });
    expect(
      (await getOwnedRequest(f.actor, f.request.id)).snapshots[0]?.envelopeHash
    ).toBe(f.command.envelopeHash);
  });

  it("blocks a more specific publication even while the old fallback is still published", async () => {
    const f = await fixture("POSTAL");
    await approveRequest(f.actor, f.command);
    await publishOverride(db, f.request.jurisdictionId, f.actor.userId);
    expect(
      await db.requestTemplateVersion.findUniqueOrThrow({
        where: { id: f.request.templateVersionId! },
      })
    ).toMatchObject({ status: "PUBLISHED" });
    await expect(getApprovedManualMessage(f.actor, f.request.id)).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("waits for publication in an empty scope before accepting an older review", async () => {
    const f = await fixture("POSTAL");
    const locked = Promise.withResolvers<void>();
    const publishing = db.$transaction(async (tx) => {
      await lockTemplateSeedScope(
        tx,
        { requestType: "ACCESS", channel: "POSTAL" },
        f.request.jurisdictionId
      );
      locked.resolve();
      await waitForBlockedTransaction(tx);
      await publishOverride(tx, f.request.jurisdictionId, f.actor.userId);
    });
    await locked.promise;
    await Promise.all([
      publishing,
      expect(approveRequest(f.actor, f.command)).rejects.toMatchObject({
        code: "CONFLICT",
      }),
    ]);
    expect(
      await db.consentRecord.count({ where: { purpose: "REQUEST_SUBMISSION" } })
    ).toBe(0);
  });

  it("does not rebind edited text to a renamed recipient", async () => {
    const f = await fixture();
    await db.broker.update({
      where: { id: f.request.brokerId },
      data: { legalName: "Different controller" },
    });
    await expect(approveRequest(f.actor, f.command)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(
      editRequestDraft(f.actor, {
        requestId: f.request.id,
        previousSnapshotId: f.request.currentSnapshotId,
        subject: "Access",
        body: "Please provide a copy of my personal data.",
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await db.requestSnapshot.count()).toBe(1);
  });

  it("keeps an already submitted letter available after a publication is withdrawn", async () => {
    const f = await fixture("POSTAL");
    await approveRequest(f.actor, f.command);
    await recordManualSubmission(f.actor, {
      requestId: f.request.id,
      snapshotId: f.request.currentSnapshotId,
      submittedOn: new Date().toISOString().slice(0, 10),
      receivedOn: null,
      evidenceFileId: null,
      confirmationAccepted: true,
    });
    await withdraw(f.request.templateVersionId!);
    expect((await getApprovedManualMessage(f.actor, f.request.id)).body).toBe(
      f.request.snapshots[0]!.body
    );
  });

  it("refuses private content when an imported request points at a different owner's profile", async () => {
    const f = await fixture();
    const other = await workflowProfileFixture();
    await db.removalRequest.update({
      where: { id: f.request.id },
      data: { profileId: other.profile.id },
    });
    await expect(getOwnedRequest(f.actor, f.request.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(approveRequest(f.actor, f.command)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(
      await db.consentRecord.count({ where: { purpose: "REQUEST_SUBMISSION" } })
    ).toBe(0);
  });

  it("retains approval when an unrelated route is edited", async () => {
    const f = await fixture("POSTAL");
    await db.requestTemplate.updateMany({
      where: { requestType: "DELETION" },
      data: { isActive: false },
    });
    await approveRequest(f.actor, f.command);
    expect(
      (await getApprovedManualMessage(f.actor, f.request.id)).envelope.destination
    ).toBe("Sample postbox");
  });
});
