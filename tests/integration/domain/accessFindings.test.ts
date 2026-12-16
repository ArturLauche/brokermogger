import { DEMO_BROKER_SENDABILITY_REASON } from "@/lib/brokers/sendable";
import { readRequestWithWork } from "@/lib/db/repositories/requestWork";
import { randomUUID } from "node:crypto";
import type { BrokerResponseClassification } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  listRequestFindings,
  recordAccessFinding,
} from "@/lib/db/repositories/accessFindings";
import {
  anonymiseDeletedAccount,
  markAccountDeletionRequested,
} from "@/lib/db/repositories/account";
import { eraseProfileContent } from "@/lib/db/repositories/profileErasure";
import { deleteRequestHistoryForRetention } from "@/lib/db/repositories/retention";
import { getRequestReceiptContext } from "@/lib/db/repositories/requestReceipt";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import { getOwnedResponse } from "@/lib/db/repositories/responses";
import { deleteEvidence, uploadEvidence } from "@/lib/evidence/service";
import {
  requestAccountExport,
  exportMaskedAccount,
  generateAccountExport,
  downloadAccountExport,
} from "@/lib/exports/service";
import { clearMockOutbox } from "@/lib/email/providers/mock";
import { createJobHandlers } from "@/lib/jobs/handlers";
import { runClaimedJob } from "@/lib/jobs/queue";
import { systemActor } from "@/lib/permissions/actor";
import {
  approveRequest,
  generateRequests,
  closeRequest,
  prepareFollowUp,
} from "@/lib/requests/lifecycle";
import { recordRequestReceipt } from "@/lib/requests/receipt";
import { recordManualSubmission } from "@/lib/requests/manual";
import { confirmResponse, recordResponse, deleteResponse } from "@/lib/responses/service";
import { clearMemoryStorage } from "@/lib/storage";
import { accessBroker } from "../../helpers/access";
import { testActor } from "../../helpers/actor";
import { testPrisma as db } from "../../helpers/db";
import { takeJob, submittedRequest } from "../../helpers/submitted";
import { workflowFixture, workflowProfileFixture } from "../../helpers/workflow";

afterEach(clearMemoryStorage);
afterEach(clearMockOutbox);

async function fixture(submit = true) {
  const f = await workflowFixture({ brokerCount: 0 });
  const de = await db.jurisdiction.findUniqueOrThrow({ where: { code: "DE" } });
  const broker = await db.broker.create({ data: accessBroker(de.id) });
  const { requestIds } = await generateRequests(f.actor, {
    ...f.input,
    brokerIds: [broker.id],
    requestType: "ACCESS",
  });
  const requestId = requestIds[0]!;
  const request = () => getOwnedRequest(f.actor, requestId);
  const draft = await request();
  const today = new Date().toISOString().slice(0, 10);
  if (submit) {
    await approveRequest(f.actor, {
      requestId,
      envelopeHash: draft.snapshots[0]!.envelopeHash,
      confirmationAccepted: true,
    });
    await recordManualSubmission(f.actor, {
      requestId,
      snapshotId: draft.currentSnapshotId,
      submittedOn: today,
      receivedOn: null,
      evidenceFileId: null,
      confirmationAccepted: true,
    });
  }
  const reply = async (
    classification: BrokerResponseClassification | null = "CONFIRMED_COMPLETED",
    body = "A private synthetic answer about our record.",
    fileId: string | null = null,
    receivedOn = today
  ) => {
    const { id: responseId } = await recordResponse(f.actor, {
      requestId,
      submissionKey: randomUUID(),
      receivedOn,
      channel: "WEB_FORM",
      fromAddress: "",
      subject: "Private access answer",
      body,
      evidenceFileId: fileId,
    });
    const confirm = (category: BrokerResponseClassification, expectedRevision: number) =>
      confirmResponse(f.actor, {
        responseId,
        classification: category,
        expectedRevision,
        expectedRequestStatus: null,
        applyToRequest: false,
        confirmationAccepted: true,
      });
    if (classification) await confirm(classification, 0);
    const input = {
      requestId,
      responseId,
      expectedReviewRevision: 1,
      expectedFindingRevision: 0,
      outcome: "HOLDS_DATA",
      confirmationAccepted: true,
    };
    return {
      input,
      responseId,
      confirm,
      view: () => getOwnedResponse(f.actor, responseId),
    };
  };
  return {
    ...f,
    broker,
    requestId,
    request,
    reply,
    findings: () => listRequestFindings(f.actor, requestId),
  };
}

async function switchToPortal(
  f: Awaited<ReturnType<typeof submittedRequest>>,
  jurisdictionId: string
) {
  const broker = f.brokers[0]!;
  const { contactMethods, jurisdictionCoverage, ...details } =
    accessBroker(jurisdictionId);
  await db.broker.update({ where: { id: broker.id }, data: details });
  await db.brokerContactMethod.updateMany({
    where: { brokerId: broker.id },
    data: contactMethods.create,
  });
  await db.brokerJurisdictionCoverage.updateMany({
    where: { brokerId: broker.id },
    data: jurisdictionCoverage.create,
  });
}

describe("access findings belong to individual replies", () => {
  it.each(["HOLDS_DATA", "NO_RECORD"] as const)(
    "keeps a retained practice finding (%s) historical on both screens",
    async (outcome) => {
      const f = await fixture();
      const r = await f.reply();
      await recordAccessFinding(f.actor, { ...r.input, outcome });
      expect(await f.findings()).toMatchObject([{ finding: { outcome } }]);
      const view = await r.view();
      expect(view.finding?.current?.outcome).toBe(outcome);
      const history = view.finding!.history;
      expect(history).toMatchObject([{ outcome }]);
      // Model a retained pre-upgrade finding with its original practice provenance.
      await db.removalRequest.update({
        where: { id: f.requestId },
        data: { metadata: { sendableReasons: [DEMO_BROKER_SENDABILITY_REASON] } },
      });
      expect(await f.findings()).toMatchObject([
        { responseId: r.responseId, finding: null },
      ]);
      expect((await r.view()).finding).toMatchObject({
        blocker: expect.stringMatching(/practice/i),
        current: null,
        history,
      });
      await expect(
        recordAccessFinding(f.actor, {
          ...r.input,
          expectedFindingRevision: 1,
          outcome: "UNCONFIRMED",
        })
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await db.accessFinding.count()).toBe(1);
    }
  );
  it.each(["HOLDS_DATA", "NO_RECORD"] as const)(
    "preserves %s across a status-only review but never revives it after reclassification",
    async (outcome) => {
      const f = await fixture();
      const r = await f.reply();
      await recordAccessFinding(f.actor, { ...r.input, outcome });
      const first = await db.accessFinding.findFirstOrThrow();
      const apply = {
        responseId: r.responseId,
        expectedRevision: 1,
        expectedRequestStatus: "WAITING_FOR_BROKER",
        classification: "CONFIRMED_COMPLETED",
        applyToRequest: true,
        confirmationAccepted: true,
      };
      await confirmResponse(f.actor, apply);
      expect((await f.request()).status).toBe("COMPLETED");
      expect(await f.findings()).toMatchObject([{ finding: { id: first.id, outcome } }]);
      await confirmResponse(f.actor, {
        ...apply,
        expectedRevision: 2,
        expectedRequestStatus: "COMPLETED",
      });
      expect(await f.findings()).toMatchObject([{ finding: { id: first.id, outcome } }]);
      expect((await r.view()).finding?.history).toHaveLength(1);
      expect(await db.accessFinding.findMany()).toEqual([first]);
      const copy = JSON.parse((await exportMaskedAccount(f.actor)).toString());
      expect(copy.responses).toMatchObject([
        { classificationRevision: 3, classificationSinceRevision: 1 },
      ]);
      expect(copy.accessFindings).toMatchObject([{ reviewRevision: 1 }]);
      expect(copy.accessFindings[0]).not.toHaveProperty("outcome");
      // The finding is still current, but stale forms cannot write through a new review.
      const correction = {
        ...r.input,
        expectedFindingRevision: 1,
        outcome: "UNCONFIRMED",
      };
      await expect(recordAccessFinding(f.actor, correction)).rejects.toMatchObject({
        code: "CONFLICT",
      });
      await recordAccessFinding(f.actor, {
        ...r.input,
        expectedFindingRevision: 1,
        expectedReviewRevision: 3,
        outcome,
      });
      expect(await db.accessFinding.count()).toBe(1);
      await r.confirm("AUTO_ACKNOWLEDGEMENT", 3);
      await r.confirm("CONFIRMED_COMPLETED", 4);
      expect(await f.findings()).toMatchObject([{ finding: null }]);
      await expect(
        recordAccessFinding(f.actor, { ...correction, expectedReviewRevision: 5 })
      ).rejects.toMatchObject({ code: "CONFLICT" });
      await recordAccessFinding(f.actor, {
        ...r.input,
        expectedReviewRevision: 5,
        expectedFindingRevision: 1,
        outcome,
      });
      await r.confirm("CONFIRMED_COMPLETED", 5);
      await recordAccessFinding(f.actor, {
        ...correction,
        expectedReviewRevision: 6,
        expectedFindingRevision: 2,
      });
      expect(await f.findings()).toMatchObject([
        { finding: { outcome: "UNCONFIRMED", revision: 3 } },
      ]);
    }
  );

  it.each([
    "postal practice",
    "legacy mock",
    "legacy sandbox",
    "legacy unknown",
  ] as const)(
    "keeps %s ineligible for a finding after a catalogue edit",
    async (origin) => {
      const practice = origin === "postal practice";
      const f = await submittedRequest(practice ? "POSTAL" : "EMAIL");
      await db.broker.update({
        where: { id: f.brokers[0]!.id },
        data: { isDemoData: false },
      });
      if (!practice) {
        // Rehearse a historical message imported without the modern basis or demo marker.
        await db.removalRequest.update({
          where: { id: f.id },
          data: {
            deadlineSnapshotId: null,
            deadlineBasis: origin === "legacy mock" ? "LEGACY_ESTIMATE" : null,
            metadata: {},
          },
        });
        if (origin === "legacy unknown")
          await db.outboundEmail.deleteMany({ where: { removalRequestId: f.id } });
        if (origin === "legacy sandbox")
          await db.outboundEmail.updateMany({
            where: { removalRequestId: f.id },
            data: { provider: "SANDBOX" },
          });
      }
      const responseId = await f.reply("CONFIRMED_COMPLETED");
      const reply = await getOwnedResponse(f.actor, responseId);
      expect.soft(reply.finding?.blocker).toBeTruthy();
      await expect(
        recordAccessFinding(f.actor, {
          requestId: f.id,
          responseId,
          expectedReviewRevision: 1,
          expectedFindingRevision: 0,
          outcome: "HOLDS_DATA",
          confirmationAccepted: true,
        })
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await db.accessFinding.count()).toBe(0);
    }
  );

  it("accepts a legacy access reply with a retained initial delivery record", async () => {
    const f = await submittedRequest("EMAIL");
    const { sentAt } = await f.current();
    // Import synthetic proof only. The test itself uses the mock transport.
    await db.broker.update({
      where: { id: f.brokers[0]!.id },
      data: { isDemoData: false },
    });
    await db.removalRequest.update({
      where: { id: f.id },
      data: { deadlineSnapshotId: null, deadlineBasis: "LEGACY_ESTIMATE", metadata: {} },
    });
    await db.outboundEmail.updateMany({
      where: { removalRequestId: f.id },
      data: { provider: "RESEND", sentAt },
    });
    expect(await getRequestReceiptContext(f.actor, f.id)).toMatchObject({
      snapshotId: (await f.current()).currentSnapshotId,
    });
    const responseId = await f.reply("CONFIRMED_COMPLETED");
    await recordAccessFinding(f.actor, {
      requestId: f.id,
      responseId,
      expectedReviewRevision: 1,
      expectedFindingRevision: 0,
      outcome: "NO_RECORD",
      confirmationAccepted: true,
    });
    expect(await listRequestFindings(f.actor, f.id)).toMatchObject([
      { finding: { outcome: "NO_RECORD" } },
    ]);
  });

  it("orders mixed reply dates before limiting the summary, including late backfill and ties", async () => {
    const day = (ago: number) =>
      new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    const f = await fixture();
    vi.setSystemTime(new Date(Date.now() + 6 * 86_400_000));
    try {
      async function add(ago: number, inbound = false) {
        const reply = await f.reply(undefined, undefined, null, day(ago));
        await db.brokerResponse.update({
          where: { id: reply.responseId },
          data: inbound
            ? {
                receivedOn: null,
                receivedAt: new Date(day(ago) + "T12:00:00Z"),
                channel: "EMAIL",
              }
            : { receivedAt: new Date(day(0) + "T12:00:00Z") },
        });
        await recordAccessFinding(f.actor, reply.input);
        return reply.responseId;
      }
      const newest = await add(1, true);
      const tied = [await add(2), await add(2)].sort().reverse();
      await add(5);
      await add(4);
      expect((await f.findings()).map((row) => row.responseId)).toEqual([
        newest,
        ...tied,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses explicit answers, separate sources, append-only corrections and withdrawal without changing delivery", async () => {
    const f = await fixture();
    const first = await f.reply();
    const second = await f.reply(
      "PARTIALLY_COMPLETED",
      "We found no record for the requested identifier."
    );
    const before = await f.request();
    expect(await f.findings()).toEqual([]);
    expect((await first.view()).finding?.history).toEqual([]);
    await expect(
      recordAccessFinding(f.actor, { ...first.input, confirmationAccepted: false })
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(
      recordAccessFinding(f.actor, { ...first.input, outcome: "UNCONFIRMED" })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await Promise.all([
      recordAccessFinding(f.actor, first.input),
      recordAccessFinding(f.actor, first.input),
    ]);
    expect(await db.accessFinding.count()).toBe(1);
    await recordAccessFinding(f.actor, { ...second.input, outcome: "NO_RECORD" });
    expect(await f.findings()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          responseId: first.responseId,
          finding: expect.objectContaining({ outcome: "HOLDS_DATA" }),
        }),
        expect.objectContaining({
          responseId: second.responseId,
          finding: expect.objectContaining({ outcome: "NO_RECORD" }),
        }),
      ])
    );
    const correction = {
      ...first.input,
      outcome: "NO_RECORD",
      expectedFindingRevision: 1,
    };
    await recordAccessFinding(f.actor, correction);
    await expect(recordAccessFinding(f.actor, first.input)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const history = (await first.view()).finding!.history;
    expect(history).toMatchObject([
      { revision: 2, outcome: "NO_RECORD" },
      { revision: 1, outcome: "HOLDS_DATA" },
    ]);
    const events = await db.removalRequestEvent.findMany({
      where: { id: { in: history.map((row) => row.id) } },
      orderBy: { createdAt: "desc" },
    });
    expect(events).toMatchObject([
      {
        type: "CORRECTION",
        correctsEventId: history[1]!.id,
        actorUserId: f.user.id,
        payload: {
          responseId: first.responseId,
          revision: 2,
          correctsEventId: history[1]!.id,
        },
      },
      {
        type: "NOTE",
        actorUserId: f.user.id,
        payload: { responseId: first.responseId, revision: 1 },
      },
    ]);
    const audit = await db.auditLog.findMany({
      where: { action: "broker_response.finding_recorded" },
    });
    expect(audit).toHaveLength(3);
    const rows = await db.accessFinding.findMany();
    expect(
      JSON.stringify({ events, audit, rows }, (_key, value) =>
        typeof value === "bigint" ? String(value) : value
      )
    ).not.toMatch(/HOLDS_DATA|NO_RECORD|private synthetic answer|Private access answer/);
    await expect(
      db.accessFinding.update({ where: { id: history[0]!.id }, data: { revision: 9 } })
    ).rejects.toThrow();
    await recordAccessFinding(f.actor, {
      ...correction,
      outcome: "UNCONFIRMED",
      expectedFindingRevision: 2,
    });
    expect((await first.view()).finding!.history[0]!.outcome).toBe("UNCONFIRMED");
    expect(await f.request()).toMatchObject({
      status: before.status,
      sentAt: before.sentAt,
      deadlineOn: before.deadlineOn,
      currentSnapshotId: before.currentSnapshotId,
    });
  });

  it("refuses a stale review, competing corrections, another owner, an operator and a worker", async () => {
    const f = await fixture();
    const r = await f.reply();
    const foreign = await workflowProfileFixture();
    for (const actor of [
      foreign.actor,
      testActor(foreign.user.id, "INSTANCE_ADMIN"),
      systemActor("worker"),
    ]) {
      await expect(recordAccessFinding(actor, r.input)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      expect(await listRequestFindings(actor, f.requestId)).toHaveLength(0);
    }
    await expect(
      recordAccessFinding(f.actor, { ...r.input, requestId: f.profile.id })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await recordAccessFinding(f.actor, r.input);
    expect(await listRequestFindings(foreign.actor, f.requestId)).toHaveLength(0);
    const attempts = await Promise.allSettled(
      ["NO_RECORD", "UNCONFIRMED"].map((outcome) =>
        recordAccessFinding(f.actor, { ...r.input, outcome, expectedFindingRevision: 1 })
      )
    );
    expect(attempts.map((row) => row.status).sort()).toEqual(["fulfilled", "rejected"]);
    await r.confirm("AUTO_ACKNOWLEDGEMENT", 1);
    await expect(
      recordAccessFinding(f.actor, { ...r.input, expectedFindingRevision: 2 })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await f.findings())[0]!.finding).toBeNull();
    expect((await r.view()).finding!.history).toHaveLength(2);
    await db.removalRequest.update({
      where: { id: f.requestId },
      data: { profileId: foreign.profile.id },
    });
    await expect(r.view()).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await f.findings()).toEqual([]);
    await expect(
      recordAccessFinding(f.actor, {
        ...r.input,
        expectedReviewRevision: 2,
        expectedFindingRevision: 2,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rejects unconfirmed, ambiguous, unrelated, acknowledgement, rejection, verification and pre-submission sources", async () => {
    const f = await fixture();
    for (const classification of [
      null,
      "AUTO_ACKNOWLEDGEMENT",
      "UNCLEAR",
      "OUT_OF_SCOPE",
      "REJECTED",
      "VERIFICATION_REQUESTED",
    ] as const) {
      const source = await f.reply(classification);
      expect((await source.view()).finding?.blocker).toBeTruthy();
      await expect(recordAccessFinding(f.actor, source.input)).rejects.toMatchObject({
        code: "CONFLICT",
      });
    }
    const earlier = await f.reply(
      "CONFIRMED_COMPLETED",
      "Unrelated date",
      null,
      "2000-01-01"
    );
    await expect(recordAccessFinding(f.actor, earlier.input)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await db.accessFinding.count()).toBe(0);
  });

  it("keeps a portal submission on its recorded calendar day after switching to email", async () => {
    const f = await fixture();
    const first = await f.request();
    await db.user.update({
      where: { id: f.user.id },
      data: { timezone: "America/Los_Angeles" },
    });
    await db.brokerContactMethod.updateMany({
      where: { brokerId: f.broker.id },
      data: { type: "EMAIL", value: "privacy@example.org" },
    });
    await prepareFollowUp(f.actor, f.requestId);
    await createJobHandlers().PREPARE_FOLLOW_UP!(await takeJob("PREPARE_FOLLOW_UP"));
    expect(await f.request()).toMatchObject({
      channel: "EMAIL",
      followUpCount: 1,
      deadlineSnapshotId: first.deadlineSnapshotId,
    });
    const earlier = new Date(first.sentAt!.getTime() - 86400_000)
      .toISOString()
      .slice(0, 10);
    const old = await f.reply("CONFIRMED_COMPLETED", "Older record", null, earlier);
    expect.soft((await old.view()).finding?.blocker).toMatch(/predates/);
    await expect(recordAccessFinding(f.actor, old.input)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await db.accessFinding.count()).toBe(0);
  });

  it.each(["later portal", "same-day portal", "accepted email"] as const)(
    "never substitutes the %s follow-up for an unverified initial submission",
    async (route) => {
      const f = await submittedRequest("EMAIL");
      const initial = await f.current();
      // Rehearse a legacy mock with no snapshot pin. Include the calendar collision
      // where the first email and the later manual day have the same timestamp.
      const sentAt =
        route === "same-day portal"
          ? new Date(f.today)
          : new Date("2025-03-04T15:00:00.000Z");
      await db.removalRequest.update({
        where: { id: f.id },
        data: {
          deadlineSnapshotId: null,
          deadlineAnchorOn: null,
          deadlineBasis: "LEGACY_ESTIMATE",
          sentAt,
          metadata: {},
        },
      });
      if (route !== "accepted email") await switchToPortal(f, initial.jurisdictionId);
      await prepareFollowUp(f.actor, f.id);
      await createJobHandlers().PREPARE_FOLLOW_UP!(await takeJob("PREPARE_FOLLOW_UP"));
      await f.approve();
      const snapshotId = (await f.current()).currentSnapshotId!;
      expect(snapshotId).not.toBe(initial.currentSnapshotId);
      if (route === "accepted email") {
        await f.submit();
        // Only import provider metadata. Both messages used the mock transport.
        const later = await db.outboundEmail.updateMany({
          where: { removalRequestId: f.id, snapshotId, purpose: "BROKER_FOLLOW_UP" },
          data: { provider: "RESEND", sentAt },
        });
        expect(later.count).toBe(1);
        await db.broker.update({
          where: { id: f.brokers[0]!.id },
          data: { isDemoData: false },
        });
      } else {
        await recordManualSubmission(f.actor, {
          requestId: f.id,
          snapshotId,
          submittedOn: f.today,
          receivedOn: null,
          evidenceFileId: null,
          confirmationAccepted: true,
        });
      }
      const before = await f.current();
      expect(before).toMatchObject({
        deadlineBasis: "LEGACY_ESTIMATE",
        deadlineSnapshotId: null,
        sentAt,
      });
      expect.soft(await getRequestReceiptContext(f.actor, f.id)).toBeNull();
      await expect
        .soft(
          recordRequestReceipt(f.actor, {
            requestId: f.id,
            previousBasis: before.deadlineBasis,
            previousAnchorOn: null,
            receivedOn: f.today,
            confirmationAccepted: true,
          })
        )
        .rejects.toMatchObject({ code: "CONFLICT" });
      expect.soft(await f.current()).toMatchObject({
        deadlineAt: before.deadlineAt,
        deadlineBasis: before.deadlineBasis,
        deadlineSnapshotId: null,
        deadlineAnchorOn: null,
        sentAt,
      });

      // Also fail closed if an earlier version already attached this follow-up.
      await db.removalRequest.update({
        where: { id: f.id },
        data: { deadlineBasis: "RECORDED_RECEIPT", deadlineSnapshotId: snapshotId },
      });
      const responseId = await f.reply("CONFIRMED_COMPLETED");
      expect
        .soft((await getOwnedResponse(f.actor, responseId)).finding?.blocker)
        .toBeTruthy();
      await expect(
        recordAccessFinding(f.actor, {
          requestId: f.id,
          responseId,
          expectedReviewRevision: 1,
          expectedFindingRevision: 0,
          outcome: "HOLDS_DATA",
          confirmationAccepted: true,
        })
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await db.accessFinding.count()).toBe(0);
    }
  );

  it("keeps the reply calendar stable across midnight, receipt updates and account timezone changes", async () => {
    const f = await submittedRequest("EMAIL");
    const initial = await f.current();
    const sentAt = new Date("2025-03-05T00:30:00Z");
    // This is synthetic imported delivery history. The transport stays mocked.
    await db.broker.update({
      where: { id: initial.brokerId },
      data: { isDemoData: false },
    });
    await db.outboundEmail.updateMany({
      where: { removalRequestId: f.id },
      data: { provider: "RESEND", sentAt },
    });
    await db.removalRequest.update({
      where: { id: f.id },
      data: {
        sentAt,
        deadlineBasis: "DISPATCH_ESTIMATE",
        deadlineTimezone: "UTC",
        deadlineAnchorOn: new Date("2025-03-05"),
        metadata: { sendableReasons: [] },
      },
    });
    await db.user.update({
      where: { id: f.user.id },
      data: { timezone: "America/Los_Angeles" },
    });
    const { id: responseId } = await recordResponse(f.actor, {
      requestId: f.id,
      submissionKey: randomUUID(),
      receivedOn: "2025-03-04",
      channel: "EMAIL",
      fromAddress: "privacy@example.org",
      subject: "Answer",
      body: "Synthetic access answer.",
      evidenceFileId: null,
    });
    await confirmResponse(f.actor, {
      responseId,
      classification: "CONFIRMED_COMPLETED",
      expectedRevision: 0,
      expectedRequestStatus: null,
      applyToRequest: false,
      confirmationAccepted: true,
    });
    const input = {
      requestId: f.id,
      responseId,
      expectedReviewRevision: 1,
      expectedFindingRevision: 0,
      outcome: "HOLDS_DATA",
      confirmationAccepted: true,
    };
    const view = async () => (await getOwnedResponse(f.actor, responseId)).finding;
    expect((await view())?.blocker).toBeNull();
    await recordAccessFinding(f.actor, input);
    await db.user.update({ where: { id: f.user.id }, data: { timezone: "Asia/Tokyo" } });
    await recordRequestReceipt(f.actor, {
      requestId: f.id,
      receivedOn: "2025-03-05",
      previousBasis: "DISPATCH_ESTIMATE",
      previousAnchorOn: "2025-03-05",
      confirmationAccepted: true,
    });
    expect((await f.current()).deadlineTimezone).toBe("Asia/Tokyo");
    expect((await view())?.blocker).toBeNull();
    await recordAccessFinding(f.actor, {
      ...input,
      expectedFindingRevision: 1,
      outcome: "NO_RECORD",
    });
    expect((await view())?.history).toHaveLength(2);
  });

  it("keeps the first dispatch instant after switching to a portal and retiring email logs", async () => {
    const f = await submittedRequest("EMAIL");
    const initial = await f.current();
    // Import synthetic delivery metadata only. The test transport remains the local mock.
    const sentAt = new Date("2025-03-04T15:00:00.000Z");
    await db.outboundEmail.updateMany({
      where: { removalRequestId: f.id },
      data: { provider: "RESEND", sentAt },
    });
    await db.removalRequest.update({
      where: { id: f.id },
      // This fixture represents a real historical source. Practice origin is
      // tested separately and must never be treated as a real submission.
      data: {
        sentAt,
        deadlineBasis: "DISPATCH_ESTIMATE",
        deadlineTimezone: "UTC",
        metadata: { sendableReasons: [] },
      },
    });
    await switchToPortal(f, initial.jurisdictionId);
    await prepareFollowUp(f.actor, f.id);
    await createJobHandlers().PREPARE_FOLLOW_UP!(await takeJob("PREPARE_FOLLOW_UP"));
    expect(await f.current()).toMatchObject({
      channel: "WEB_FORM",
      followUpCount: 1,
      deadlineSnapshotId: initial.deadlineSnapshotId,
    });
    await db.outboundEmail.deleteMany({ where: { removalRequestId: f.id } });
    const responseId = await f.reply("CONFIRMED_COMPLETED");
    await db.brokerResponse.update({
      where: { id: responseId },
      data: { receivedOn: null, receivedAt: new Date("2025-03-04T10:00:00.000Z") },
    });
    const input = {
      requestId: f.id,
      responseId,
      expectedReviewRevision: 1,
      expectedFindingRevision: 0,
      outcome: "NO_RECORD",
      confirmationAccepted: true,
    };
    expect
      .soft((await getOwnedResponse(f.actor, responseId)).finding?.blocker)
      .toMatch(/predates/);
    await expect(recordAccessFinding(f.actor, input)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const later = await f.reply("CONFIRMED_COMPLETED");
    await recordAccessFinding(f.actor, { ...input, responseId: later });
    expect(await db.accessFinding.count()).toBe(1);
  });

  it("requires a submitted access request and full source material", async () => {
    const f = await fixture(false);
    const r = await f.reply();
    // A reply may be classified before submission. Only a new revision
    // during the read should interrupt the page, never a stable old one.
    const page = await readRequestWithWork(f.actor, f.requestId, f.request);
    expect(page.detail.sentAt).toBeNull();
    expect(page.work.lastOutcomeId).toBeTruthy();
    await expect(recordAccessFinding(f.actor, r.input)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect((await r.view()).finding?.blocker).toMatch(/submission/);
    const deletion = await submittedRequest("POSTAL", "DELETION");
    const id = await deletion.reply("CONFIRMED_COMPLETED");
    expect((await getOwnedResponse(deletion.actor, id)).finding).toBeNull();
    await expect(
      recordAccessFinding(deletion.actor, {
        ...r.input,
        responseId: id,
        requestId: deletion.id,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await db.accessFinding.count()).toBe(0);
  });

  it("removes file-only findings on evidence erasure and blocks expired or preview-only evidence", async () => {
    const f = await fixture();
    const file = await uploadEvidence(f.actor, {
      requestId: f.requestId,
      kind: "BROKER_RESPONSE",
      filename: "reply.pdf",
      contentType: "application/pdf",
      body: Buffer.from("%PDF-1.7 Private file-only answer"),
    });
    const source = await f.reply("CONFIRMED_COMPLETED", "", file.id);
    await recordAccessFinding(f.actor, source.input);
    expect((await db.accessFinding.findFirstOrThrow()).sourceFileId).toBe(file.id);
    const exported = async () =>
      JSON.parse((await exportMaskedAccount(f.actor)).toString()).accessFindings;
    expect(await exported()).toHaveLength(1);
    const second = await db.broker.create({
      data: accessBroker((await f.request()).jurisdictionId),
    });
    const other = await generateRequests(f.actor, {
      ...f.input,
      brokerIds: [second.id],
      requestType: "ACCESS",
    });
    await db.evidenceFile.update({
      where: { id: file.id },
      data: { removalRequestId: other.requestIds[0]! },
    });
    expect(await f.findings()).toEqual([]);
    expect((await source.view()).finding?.history).toEqual([]);
    expect(await exported()).toEqual([]);
    await db.evidenceFile.update({
      where: { id: file.id },
      data: { removalRequestId: null },
    });
    expect(await f.findings()).toEqual([]);
    expect(await exported()).toEqual([]);
    expect((await source.view()).finding?.history).toEqual([]);
    await db.evidenceFile.update({
      where: { id: file.id },
      data: { removalRequestId: f.requestId },
    });
    expect(await f.findings()).toHaveLength(1);
    await db.evidenceFile.update({
      where: { id: file.id },
      data: { expiresAt: new Date(0) },
    });
    expect(await f.findings()).toEqual([]);
    await expect(
      recordAccessFinding(f.actor, {
        ...source.input,
        outcome: "NO_RECORD",
        expectedFindingRevision: 1,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await deleteEvidence(f.actor, file.id);
    expect(await db.accessFinding.count()).toBe(0);
    await db.brokerResponse.update({
      where: { id: source.responseId },
      data: { bodyPreview: "Only part of an old message" },
    });
    await expect(recordAccessFinding(f.actor, source.input)).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("exports the correction chain without copying private text, invalidates the copy and erases outcomes with the reply", async () => {
    const f = await fixture();
    const r = await f.reply();
    await recordAccessFinding(f.actor, r.input);
    await recordAccessFinding(f.actor, {
      ...r.input,
      expectedFindingRevision: 1,
      outcome: "NO_RECORD",
    });
    const masked = JSON.parse((await exportMaskedAccount(f.actor)).toString());
    expect(masked.accessFindings).toHaveLength(2);
    expect(JSON.stringify(masked)).not.toMatch(
      /HOLDS_DATA|NO_RECORD|outcomeEnc|private synthetic answer/
    );
    const other = await workflowProfileFixture();
    expect(
      JSON.parse((await exportMaskedAccount(other.actor)).toString()).accessFindings
    ).toEqual([]);
    const task = await requestAccountExport(f.actor, {
      mode: "SENSITIVE",
      confirmationAccepted: true,
      submissionKey: randomUUID(),
    });
    const job = await takeJob("GENERATE_ACCOUNT_EXPORT");
    await runClaimedJob(job, { GENERATE_ACCOUNT_EXPORT: generateAccountExport });
    const copy = JSON.parse(
      (await downloadAccountExport(f.actor, task.id)).body.toString()
    );
    expect(
      copy.accessFindings.map((row: { outcome: string }) => row.outcome).sort()
    ).toEqual(["HOLDS_DATA", "NO_RECORD"]);
    expect(JSON.stringify(copy.accessFindings)).not.toMatch(
      /private synthetic answer|outcomeEnc/
    );
    expect(copy.responses[0].content.body).toContain("private synthetic answer");
    await deleteResponse(f.actor, r.responseId);
    expect(await db.accessFinding.count()).toBe(0);
    expect(
      await db.removalRequestEvent.count({
        where: { removalRequestId: f.requestId, type: "CORRECTION" },
      })
    ).toBe(1);
    expect(
      JSON.parse((await exportMaskedAccount(f.actor)).toString()).accessFindings
    ).toEqual([]);
    await expect(downloadAccountExport(f.actor, task.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(recordAccessFinding(f.actor, r.input)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it.each(["profile", "account", "retention"] as const)(
    "expires finding history with %s erasure",
    async (mode) => {
      const f = await fixture();
      const r = await f.reply();
      await recordAccessFinding(f.actor, r.input);
      if (mode === "profile") await eraseProfileContent(f.actor, f.profile.id);
      if (mode === "account") {
        await markAccountDeletionRequested(f.actor);
        await expect(recordAccessFinding(f.actor, r.input)).rejects.toMatchObject({
          code: "FORBIDDEN",
        });
        await anonymiseDeletedAccount(systemActor("erase"), f.user.id);
      }
      if (mode === "retention") {
        await closeRequest(f.actor, f.requestId);
        await deleteRequestHistoryForRetention(
          [f.requestId],
          new Date(Date.now() + 1000)
        );
      }
      expect(await db.accessFinding.count()).toBe(0);
      expect(await db.brokerResponse.count({ where: { id: r.responseId } })).toBe(0);
    }
  );
});
