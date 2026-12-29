import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  claimDueJobs,
  expireStaleLocks,
  markJobCompleted,
} from "@/lib/db/repositories/jobs";
import { getWebhookEventById } from "@/lib/db/repositories/outboundEmail";
import { requeueUnmatchedDeliveryInTx } from "@/lib/db/repositories/deliveryEvents";
import { getOwnedDashboard } from "@/lib/db/repositories/dashboard";
import { setPersonalReminder } from "@/lib/db/repositories/requestReminders";
import { getRequestWork } from "@/lib/db/repositories/requestWork";
import { resetRuntimeSettingsCacheForTests } from "@/lib/config/runtimeSettings";
import { getEscalationSummary } from "@/lib/db/repositories/requestEscalation";
import { prepareEscalation } from "@/lib/requests/escalation";
import { createJobHandlers } from "@/lib/jobs/handlers";
import { enqueueJob } from "@/lib/jobs/queue";
import { addCalendarDays } from "@/lib/format/calendar";
import { applyRequestStatusInTx, getOwnedRequest } from "@/lib/db/repositories/requests";
import { listRequestEvents } from "@/lib/db/repositories/requestHistory";
import { backfillPrivatePayloads } from "@/lib/db/repositories/privacyMigration";
import {
  countExpiredUnmatchedDelivery,
  expireUnmatchedDelivery,
} from "@/lib/db/repositories/retention";
import {
  processStoredEmailWebhook,
  storeAndQueueEmailWebhook,
} from "@/lib/jobs/emailWebhook";
import type { ClaimedJob } from "@/lib/jobs/types";
import { clearMockOutbox } from "@/lib/email/providers/mock";
import { systemActor } from "@/lib/permissions/actor";
import {
  approveRequest,
  generateRequests,
  prepareFollowUp,
  prepareFollowUpDraft,
  sendApprovedRequest,
} from "@/lib/requests/lifecycle";
import { encryptField } from "@/lib/security/crypto";
import { recordRequestReceipt } from "@/lib/requests/receipt";
import { dateInTimeZone, formatIsoDate } from "@/lib/format/datetime";
import { testPrisma } from "../../helpers/db";
import { workflowFixture } from "../../helpers/workflow";

afterEach(() => {
  clearMockOutbox();
  resetRuntimeSettingsCacheForTests();
});

async function sent(provider: "RESEND" | "SANDBOX" = "RESEND") {
  const f = await workflowFixture();
  const {
    requestIds: [id],
  } = await generateRequests(f.actor, f.input);
  const request = await getOwnedRequest(f.actor, id!);
  await approveRequest(f.actor, {
    requestId: id,
    envelopeHash: request.snapshots[0]!.envelopeHash,
    confirmationAccepted: true,
  });
  const [job] = await claimDueJobs("mock-send", 1);
  const payload = (job as ClaimedJob<"SEND_REQUEST">).payload;
  await sendApprovedRequest(
    systemActor(job!.id),
    id!,
    payload.attempt,
    payload.snapshotId,
    job!
  );
  await markJobCompleted(job!, { message: "Simulated submission." }, 1);
  const ledger = await testPrisma.outboundEmail.findFirstOrThrow({
    where: { removalRequestId: id! },
  });
  const providerMessageId = randomUUID();
  // Only the provider receipt is simulated; nothing calls the external sending API.
  await testPrisma.outboundEmail.update({
    where: { id: ledger.id },
    data: { provider, providerMessageId },
  });
  return {
    ...f,
    request: await getOwnedRequest(f.actor, id!),
    ledger,
    providerMessageId,
  };
}

async function receipt(providerMessageId: string, type = "email.delivered") {
  const stored = await storeAndQueueEmailWebhook({
    provider: "resend",
    eventId: `resend:${randomUUID()}`,
    eventType: type,
    signatureVerified: true,
    payloadJson: {
      type,
      created_at: new Date().toISOString(),
      data: {
        email_id: providerMessageId,
        to: ["private-recipient@example.org"],
        subject: "Private subject",
        bounce: { message: "Private diagnostic" },
      },
    },
  });
  const [job] = await claimDueJobs("delivery", 1);
  expect(job?.type).toBe("PROCESS_EMAIL_WEBHOOK");
  return { stored, job: job as ClaimedJob<"PROCESS_EMAIL_WEBHOOK"> };
}

// Passing the optional scan instant uses the same persisted checkpoint shape as
// a resumed watch, without changing the app clock or the worker lease.
async function watchDeadline(scanAt?: Date) {
  await enqueueJob({
    type: "DEADLINE_WATCH",
    payload: {
      windowDays: 14,
      ...(scanAt
        ? {
            progress: {
              now: scanAt.toISOString(),
              warningBefore: new Date(scanAt.getTime() + 2 * 86_400_000).toISOString(),
              warningsDone: false,
            },
          }
        : {}),
    },
    idempotencyKey: `late-watch:${randomUUID()}`,
    priority: 0,
  });
  const [watch] = await claimDueJobs("delivery-watch", 1);
  expect(watch?.type).toBe("DEADLINE_WATCH");
  await createJobHandlers().DEADLINE_WATCH!(watch as ClaimedJob<"DEADLINE_WATCH">);
  expect(await markJobCompleted(watch!, { message: "Target checked." }, 1)).toBe(true);
}

async function makeEstimateOverdue(requestId: string) {
  await testPrisma.removalRequest.update({
    where: { id: requestId },
    data: {
      deadlineBasis: "DISPATCH_ESTIMATE",
      deadlineAt: new Date(Date.now() - 14 * 86_400_000),
    },
  });
}

describe("atomic provider delivery receipts", () => {
  it("retires a leased automatic follow-up when a late delivery moves the deadline", async () => {
    const f = await sent();
    const requestId = f.request.id;
    const oldTarget = new Date(Date.now() - 14 * 86_400_000);
    await testPrisma.removalRequest.update({
      where: { id: requestId },
      data: { deadlineBasis: "DISPATCH_ESTIMATE", deadlineAt: oldTarget },
    });
    await setPersonalReminder(f.actor, {
      requestId,
      snapshotId: f.request.currentSnapshotId,
      expectedStatus: f.request.status,
      expectedVersion: null,
      remindOn: addCalendarDays(dateInTimeZone(new Date(), f.user.timezone), 3),
    });
    const reminder = (await getRequestWork(f.actor, requestId)).reminder;
    expect(reminder?.active).toBe(true);
    await watchDeadline();
    const [automatic] = await claimDueJobs("delivery-follow-up", 1);
    expect(automatic?.type).toBe("PREPARE_FOLLOW_UP");
    const scheduled = await getOwnedRequest(f.actor, requestId);
    expect(scheduled.status).toBe("FOLLOW_UP_SCHEDULED");
    const delivery = await receipt(f.providerMessageId);
    await processStoredEmailWebhook(delivery.stored.id, delivery.job);
    const current = await getOwnedRequest(f.actor, requestId);
    expect(current.deadlineAt!.getTime()).toBeGreaterThan(Date.now());
    expect(current).toMatchObject({
      status: "WAITING_FOR_BROKER",
      deadlineBasis: "PROVIDER_DELIVERY_ESTIMATE",
      deadlineRevision: scheduled.deadlineRevision + 1,
      deadlineHandledForAt: null,
      deadlineHandledFollowUpCount: null,
      nextFollowUpAt: null,
      currentSnapshotId: scheduled.currentSnapshotId,
    });
    expect((await getRequestWork(f.actor, requestId)).reminder).toEqual(reminder);
    expect(await markJobCompleted(automatic!, { message: "Stale work." }, 1)).toBe(false);
    const notice = await testPrisma.notification.findFirstOrThrow({
      where: {
        removalRequestId: requestId,
        dedupeKey: { startsWith: "deadline-handled:" },
      },
    });
    expect(notice.dismissedAt).not.toBeNull();
    const events = await listRequestEvents(f.actor, requestId);
    expect(events.items).toContainEqual(
      expect.objectContaining({
        type: "EMAIL_DELIVERED",
        fromStatus: current.status,
        toStatus: current.status,
      })
    );
  });

  it("retains the claimed lease when a still-open form adopts the same automatic follow-up", async () => {
    const f = await sent();
    const id = f.request.id;
    await makeEstimateOverdue(id);
    await watchDeadline();
    const [worker] = await claimDueJobs("existing-automatic-worker", 1);
    expect(worker?.type).toBe("PREPARE_FOLLOW_UP");
    const claimed = worker as ClaimedJob<"PREPARE_FOLLOW_UP">;
    expect(claimed.payload.origin).toBe("DEADLINE");

    await prepareFollowUp(f.actor, id, "FOLLOW_UP", f.request.currentSnapshotId!, null);
    const delivery = await receipt(f.providerMessageId);
    await processStoredEmailWebhook(delivery.stored.id, delivery.job);
    expect(await getOwnedRequest(f.actor, id)).toMatchObject({
      status: "FOLLOW_UP_SCHEDULED",
    });
    const jobs = await testPrisma.backgroundJob.findMany({
      where: { type: "PREPARE_FOLLOW_UP", relatedRequestId: id },
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      id: claimed.id,
      leaseToken: claimed.leaseToken,
      status: "RUNNING",
      payloadJson: { origin: "MANUAL", kind: "FOLLOW_UP", followUpNumber: 1 },
    });
    // The worker still holds its original (automatic) in-memory payload.
    await createJobHandlers().PREPARE_FOLLOW_UP!(claimed);
    expect(
      await markJobCompleted(claimed, { message: "Owner-requested draft prepared." }, 1)
    ).toBe(true);
    expect(await getOwnedRequest(f.actor, id)).toMatchObject({ followUpCount: 1 });
    expect(
      await testPrisma.requestSnapshot.count({ where: { removalRequestId: id } })
    ).toBe(2);
    expect(
      await testPrisma.outboundEmail.count({ where: { removalRequestId: id } })
    ).toBe(1);
  });

  it.each([false, true])(
    "reconciles an automatic escalation after delivery (owner adopted: %s)",
    async (adopted) => {
      const f = await sent();
      const id = f.request.id;
      await makeEstimateOverdue(id);
      await testPrisma.systemSetting.create({
        data: {
          key: "follow_up.max_attempts",
          valueJson: 0,
          description: "Test setting",
        },
      });
      resetRuntimeSettingsCacheForTests();
      await watchDeadline();
      expect((await getOwnedRequest(f.actor, id)).status).toBe("ESCALATION_RECOMMENDED");
      const limitNotices = {
        removalRequestId: id,
        dedupeKey: { startsWith: "follow-up-limit:" },
      };
      expect(
        await testPrisma.notification.count({
          where: { ...limitNotices, dismissedAt: null },
        })
      ).toBe(1);
      if (adopted) {
        await prepareEscalation(f.actor, id);
        await prepareEscalation(f.actor, id);
        expect(
          await testPrisma.removalRequestEvent.count({
            where: {
              removalRequestId: id,
              type: "NOTE",
              payload: { path: ["escalationPrepared"], equals: true },
            },
          })
        ).toBe(1);
      }
      const delivery = await receipt(f.providerMessageId);
      await processStoredEmailWebhook(delivery.stored.id, delivery.job);
      const current = await getOwnedRequest(f.actor, id);
      expect(current.deadlineAt!.getTime()).toBeGreaterThan(Date.now());
      if (adopted) {
        expect(current.status).toBe("ESCALATION_RECOMMENDED");
        expect((await getEscalationSummary(f.actor, id)).previousStatus).toBe(
          "NO_RESPONSE"
        );
        return;
      }
      expect(current.status).toBe("WAITING_FOR_BROKER");
      expect(
        await testPrisma.notification.count({
          where: { ...limitNotices, dismissedAt: null },
        })
      ).toBe(0);
      // The new target must actually remain eligible, not just look correct in the UI.
      const target = current.deadlineAt!.getTime();
      await watchDeadline(new Date(target - 86_400_000));
      expect((await getOwnedRequest(f.actor, id)).deadlineWarningForAt).toEqual(
        current.deadlineAt
      );
      await watchDeadline(new Date(target + 86_400_000));
      expect((await getOwnedRequest(f.actor, id)).status).toBe("ESCALATION_RECOMMENDED");
      expect(
        await testPrisma.notification.count({
          where: { ...limitNotices, dismissedAt: null },
        })
      ).toBe(1);
      expect(await testPrisma.notification.count({ where: limitNotices })).toBe(2);
    }
  );

  it("keeps a requested follow-up when the provider refines an old estimate", async () => {
    const f = await sent();
    const delivery = await receipt(f.providerMessageId);
    await testPrisma.removalRequest.update({
      where: { id: f.request.id },
      data: {
        deadlineBasis: "DISPATCH_ESTIMATE",
        deadlineAt: new Date(Date.now() - 86_400_000),
      },
    });
    await prepareFollowUp(f.actor, f.request.id, "FOLLOW_UP");
    const before = await getOwnedRequest(f.actor, f.request.id);
    await processStoredEmailWebhook(delivery.stored.id, delivery.job);
    const current = await getOwnedRequest(f.actor, f.request.id);
    expect(current.deadlineAt).not.toEqual(before.deadlineAt);
    expect(current.status).toBe("FOLLOW_UP_SCHEDULED");
    expect(current.nextFollowUpAt).toEqual(before.nextFollowUpAt);
    expect((await getRequestWork(f.actor, f.request.id)).followUp?.status).toBe(
      "PENDING"
    );
  });

  it("returns an overdue request without scheduled work to waiting after a later delivery", async () => {
    const f = await sent();
    const delivery = await receipt(f.providerMessageId);
    await testPrisma.removalRequest.update({
      where: { id: f.request.id },
      data: {
        deadlineBasis: "DISPATCH_ESTIMATE",
        deadlineAt: new Date(Date.now() - 86_400_000),
      },
    });
    await testPrisma.$transaction((tx) =>
      applyRequestStatusInTx(tx, {
        requestId: f.request.id,
        from: f.request.status,
        to: "NO_RESPONSE",
        actor: "SYSTEM",
        actorUserId: null,
        message: "Synthetic overdue request.",
      })
    );
    await processStoredEmailWebhook(delivery.stored.id, delivery.job);
    const current = await getOwnedRequest(f.actor, f.request.id);
    expect(current.deadlineAt!.getTime()).toBeGreaterThan(Date.now());
    expect(current.status).toBe("WAITING_FOR_BROKER");
    expect((await listRequestEvents(f.actor, f.request.id)).items).toContainEqual(
      expect.objectContaining({
        type: "STATUS_CHANGE",
        actorType: "SYSTEM",
        fromStatus: "NO_RESPONSE",
        toStatus: "WAITING_FOR_BROKER",
      })
    );
  });

  it("keeps unmatched callback jobs unowned when a receipt requeues them", async () => {
    const f = await sent();
    const unmatched = await receipt(randomUUID());
    await testPrisma.backgroundJob.update({
      where: { id: unmatched.job.id },
      data: { status: "FAILED" },
    });
    const event = await getWebhookEventById(unmatched.stored.id);
    await testPrisma.$transaction((tx) =>
      requeueUnmatchedDeliveryInTx(tx, f.user.id, event!.providerMessageId!)
    );
    expect(await getWebhookEventById(unmatched.stored.id)).toMatchObject({
      ownerUserId: null,
    });
    expect(
      await testPrisma.backgroundJob.findUniqueOrThrow({
        where: { id: unmatched.job.id },
      })
    ).toMatchObject({ status: "PENDING", relatedUserId: null });
  });

  it("refines an initial dispatch estimate once and preserves an owner-recorded receipt on replay", async () => {
    const f = await sent();
    // Simulate provider acceptance and delivery without calling a remote sending API.
    await testPrisma.removalRequest.update({
      where: { id: f.request.id },
      data: { deadlineBasis: "DISPATCH_ESTIMATE" },
    });
    const delivery = await receipt(f.providerMessageId);
    await processStoredEmailWebhook(delivery.stored.id, delivery.job);
    await markJobCompleted(delivery.job, { message: "Synthetic delivery." }, 1);
    const delivered = await getOwnedRequest(f.actor, f.request.id);
    expect(delivered.deadlineBasis).toBe("PROVIDER_DELIVERY_ESTIMATE");
    expect(delivered.deadlineIsEstimate).toBe(true);
    await recordRequestReceipt(f.actor, {
      requestId: f.request.id,
      receivedOn: dateInTimeZone(new Date(), "UTC"),
      previousAnchorOn: formatIsoDate(delivered.deadlineAnchorOn),
      previousBasis: delivered.deadlineBasis,
      confirmationAccepted: true,
    });
    const recorded = await getOwnedRequest(f.actor, f.request.id);
    const repeated = await receipt(f.providerMessageId);
    await processStoredEmailWebhook(repeated.stored.id, repeated.job);
    const current = await getOwnedRequest(f.actor, f.request.id);
    expect(current.deadlineBasis).toBe("RECORDED_RECEIPT");
    expect(current.deadlineAt).toEqual(recorded.deadlineAt);
    expect(current.deadlineSnapshotId).toBe(f.request.deadlineSnapshotId);
  });
  it("keeps a sandbox provider receipt distinct in dashboard activity", async () => {
    const f = await sent("SANDBOX");
    const delivery = await receipt(f.providerMessageId);
    await processStoredEmailWebhook(delivery.stored.id, delivery.job);
    const dashboard = await getOwnedDashboard(f.actor, f.profile.id);
    expect(dashboard.sentCount).toBe(0);
    expect(dashboard.upcomingCount).toBe(0);
    expect(dashboard.upcoming).toEqual([]);
    expect(dashboard.recent).toContainEqual(
      expect.objectContaining({
        kind: "event",
        type: "EMAIL_DELIVERED",
        deliveryProvider: "SANDBOX",
        removalRequest: expect.objectContaining({ id: f.request.id }),
      })
    );
  });

  it("does not let an older delivery undo a bounce or a complaint", async () => {
    const f = await sent();
    const bounce = await receipt(f.providerMessageId, "email.bounced");
    await processStoredEmailWebhook(bounce.stored.id, bounce.job);
    await markJobCompleted(bounce.job, { message: "Bounce recorded." }, 1);
    const bounced = await getOwnedRequest(f.actor, f.request.id);
    expect(bounced.status).toBe("NEEDS_USER_ACTION");
    const delivery = await receipt(f.providerMessageId);
    await processStoredEmailWebhook(delivery.stored.id, delivery.job);
    await markJobCompleted(delivery.job, { message: "Old delivery recorded." }, 1);
    expect(
      await testPrisma.outboundEmail.findUniqueOrThrow({ where: { id: f.ledger.id } })
    ).toMatchObject({ status: "BOUNCED" });
    const current = await getOwnedRequest(f.actor, f.request.id);
    expect(current.status).toBe(bounced.status);
    expect(current.deliveredAt).toEqual(bounced.deliveredAt);
    const complaint = await receipt(f.providerMessageId, "email.complained");
    await processStoredEmailWebhook(complaint.stored.id, complaint.job);
    expect(
      (await testPrisma.outboundEmail.findUniqueOrThrow({ where: { id: f.ledger.id } }))
        .status
    ).toBe("COMPLAINED");
  });

  it("waits for a missing receipt without persisting unnecessary personal callback data", async () => {
    const f = await sent();
    const lateId = randomUUID();
    const { stored, job } = await receipt(lateId);
    expect(
      JSON.stringify((await getWebhookEventById(stored.id))!.payloadJson)
    ).not.toMatch(/private-recipient|Private subject|diagnostic/);
    expect(await processStoredEmailWebhook(stored.id, job)).toHaveProperty(
      "retryAfterSeconds"
    );
    expect((await getWebhookEventById(stored.id))!.processedAt).toBeNull();
    await testPrisma.outboundEmail.update({
      where: { id: f.ledger.id },
      data: { providerMessageId: lateId },
    });
    await processStoredEmailWebhook(stored.id, job);
    expect(await getWebhookEventById(stored.id)).toMatchObject({
      ownerUserId: f.user.id,
      outboundEmailId: f.ledger.id,
    });
    expect(
      (await testPrisma.outboundEmail.findUniqueOrThrow({ where: { id: f.ledger.id } }))
        .status
    ).toBe("DELIVERED");
  });

  it("preserves a newer follow-up draft when an older message bounces", async () => {
    const f = await sent();
    await prepareFollowUp(f.actor, f.request.id);
    const [followUp] = await claimDueJobs("follow-up", 1);
    await prepareFollowUpDraft(systemActor(followUp!.id), f.request.id, 1, followUp!);
    await markJobCompleted(followUp!, { message: "Follow-up draft prepared." }, 1);
    const before = await getOwnedRequest(f.actor, f.request.id);
    const { stored, job } = await receipt(f.providerMessageId, "email.bounced");
    await processStoredEmailWebhook(stored.id, job);
    const after = await getOwnedRequest(f.actor, f.request.id);
    expect(after.status).toBe(before.status);
    expect(after.currentSnapshotId).toBe(before.currentSnapshotId);
    expect(
      (await listRequestEvents(f.actor, f.request.id)).items.some((event) =>
        event.message?.includes("earlier message")
      )
    ).toBe(true);
  });

  it("fences a stale worker before changing the ledger or event", async () => {
    const f = await sent();
    const { stored, job } = await receipt(f.providerMessageId, "email.bounced");
    await testPrisma.backgroundJob.update({
      where: { id: job.id },
      data: { lockExpiresAt: new Date(0) },
    });
    await expireStaleLocks();
    const [current] = await claimDueJobs("replacement", 1);
    await processStoredEmailWebhook(stored.id, job);
    expect((await getWebhookEventById(stored.id))!.processedAt).toBeNull();
    expect((await getOwnedRequest(f.actor, f.request.id)).status).toBe(f.request.status);
    await processStoredEmailWebhook(
      stored.id,
      current as ClaimedJob<"PROCESS_EMAIL_WEBHOOK">
    );
    expect((await getOwnedRequest(f.actor, f.request.id)).status).toBe(
      "NEEDS_USER_ACTION"
    );
  });

  it("rolls back the ledger, request and processed marker if history insertion fails", async () => {
    const f = await sent();
    const { stored, job } = await receipt(f.providerMessageId, "email.bounced");
    await testPrisma.$executeRawUnsafe(
      `CREATE FUNCTION test_receipt_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Injected receipt history failure'; END $$`
    );
    await testPrisma.$executeRawUnsafe(
      `CREATE TRIGGER test_receipt_failure BEFORE INSERT ON "RemovalRequestEvent" FOR EACH ROW EXECUTE FUNCTION test_receipt_failure()`
    );
    try {
      await expect(processStoredEmailWebhook(stored.id, job)).rejects.toThrow();
      expect((await getWebhookEventById(stored.id))!.processedAt).toBeNull();
      expect(
        (await testPrisma.outboundEmail.findUniqueOrThrow({ where: { id: f.ledger.id } }))
          .status
      ).toBe(f.ledger.status);
      expect((await getOwnedRequest(f.actor, f.request.id)).status).toBe(
        f.request.status
      );
    } finally {
      await testPrisma.$executeRawUnsafe(
        `DROP TRIGGER test_receipt_failure ON "RemovalRequestEvent"`
      );
      await testPrisma.$executeRawUnsafe(`DROP FUNCTION test_receipt_failure()`);
    }
    await processStoredEmailWebhook(stored.id, job);
    const count = await testPrisma.removalRequestEvent.count();
    await processStoredEmailWebhook(stored.id, job);
    expect(await testPrisma.removalRequestEvent.count()).toBe(count);
  });

  it("minimises legacy unowned encrypted callbacks and expires stranded events", async () => {
    const id = randomUUID();
    const old = {
      created_at: new Date().toISOString(),
      data: { email_id: randomUUID(), to: ["old-private@example.org"] },
    };
    await testPrisma.emailWebhookEvent.create({
      data: {
        id,
        provider: "resend",
        eventId: `resend:${id}`,
        eventType: "email.delivered",
        signatureVerified: true,
        payloadJson: {},
        payloadEnc: encryptField(JSON.stringify(old), {
          table: "EmailWebhookEvent",
          column: "payloadEnc",
          recordId: id,
        }),
        receivedAt: new Date(Date.now() - 25 * 60 * 60_000),
      },
    });
    expect((await backfillPrivatePayloads()).webhooks).toBe(1);
    expect(JSON.stringify((await getWebhookEventById(id))!.payloadJson)).not.toContain(
      "old-private"
    );
    expect((await backfillPrivatePayloads()).webhooks).toBe(0);
    const cutoff = new Date(Date.now() - 24 * 60 * 60_000);
    expect(await countExpiredUnmatchedDelivery(cutoff)).toBe(1);
    expect(await expireUnmatchedDelivery(cutoff, 100)).toBe(1);
    expect(await getWebhookEventById(id)).toMatchObject({
      payloadEnc: null,
      processingError: "unmatched_delivery_expired",
    });
    expect((await backfillPrivatePayloads()).webhooks).toBe(0);
  });
});
