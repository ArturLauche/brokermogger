import { afterEach, describe, expect, it, vi } from "vitest";
import { revokeHouseholdConsent } from "@/lib/household/service";
import { cancelJobRow, retryJobRow } from "@/lib/db/repositories/admin";
import { markJobCompleted, markJobFailed } from "@/lib/db/repositories/jobs";
import { updateNotificationPreferences } from "@/lib/db/repositories/notifications";
import { setPersonalReminder } from "@/lib/db/repositories/requestReminders";
import { listRequestEvents } from "@/lib/db/repositories/requestHistory";
import { readRequestWithWork, getRequestWork } from "@/lib/db/repositories/requestWork";
import { clearMockOutbox, getMockOutbox } from "@/lib/email/providers/mock";
import { addCalendarDays, startOfCalendarDay } from "@/lib/format/calendar";
import { dateInTimeZone, formatIsoDate } from "@/lib/format/datetime";
import { createJobHandlers } from "@/lib/jobs/handlers";
import { parseJobPayload } from "@/lib/jobs/payloads";
import { enqueueJob, runClaimedJob } from "@/lib/jobs/queue";
import { dispatchNotificationEmail } from "@/lib/notifications/service";
import { systemActor } from "@/lib/permissions/actor";
import { closeRequest, prepareFollowUp } from "@/lib/requests/lifecycle";
import { recordRequestReceipt } from "@/lib/requests/receipt";
import { personalReminderKey } from "@/lib/requests/reminders";
import { verifyAdultProfile } from "../../helpers/workflow";
import { testActor } from "../../helpers/actor";
import { testPrisma as db, waitForBlockedTransaction } from "../../helpers/db";
import { submittedRequest, takeJob } from "../../helpers/submitted";

const handlers = createJobHandlers();
const notices = () =>
  db.notification.findMany({ where: { dedupeKey: { startsWith: "personal-notice:" } } });
const rechecks = () => db.backgroundJob.findMany({ where: { type: "RECHECK_REMINDER" } });
afterEach(() => {
  vi.useRealTimers();
  clearMockOutbox();
});

async function claimNoticeEmail() {
  const emails = await notices();
  expect(emails).toMatchObject([{ channel: "EMAIL", emailDispatchState: "PREPARED" }]);
  // The fake calendar day affects Prisma defaults, but PostgreSQL claims
  // with the real database clock. Advance only this fixture's dispatch.
  await db.backgroundJob.update({
    where: { idempotencyKey: `notify:${emails[0]!.id}` },
    data: { runAt: new Date(0) },
  });
  return takeJob("DISPATCH_NOTIFICATION");
}

async function ready(email = false) {
  const f = await submittedRequest();
  const timeZone = "Europe/Berlin";
  await db.user.update({
    where: { id: f.user.id },
    data: { timezone: timeZone, emailVerified: new Date() },
  });
  if (email) await updateNotificationPreferences(f.actor, { emailEnabled: true });
  const tomorrow = addCalendarDays(dateInTimeZone(new Date(), timeZone), 1);
  const later = addCalendarDays(tomorrow, 3);
  const original = await f.current();
  const input = {
    requestId: f.id,
    snapshotId: original.currentSnapshotId!,
    expectedStatus: original.status,
    remindOn: tomorrow,
    expectedVersion: null,
  };
  const read = async () => (await getRequestWork(f.actor, f.id)).reminder;
  async function set(remindOn: string | null) {
    const work = await getRequestWork(f.actor, f.id);
    await setPersonalReminder(f.actor, {
      ...input,
      expectedOutcomeId: work.lastOutcomeId,
      expectedStatus: (await f.current()).status,
      remindOn,
      expectedVersion: work.reminder?.version ?? null,
    });
  }
  async function claim(early = false) {
    // Advance the scheduled day in this disposable fixture. PostgreSQL still
    // uses its own clock to claim and expire the lease. An early retry moves
    // only the queue time and must keep the owner's date.
    const where = { idempotencyKey: personalReminderKey(f.id) };
    const stored = await db.backgroundJob.findUniqueOrThrow({ where });
    const payload = parseJobPayload("RECHECK_REMINDER", stored.payloadJson);
    const day = dateInTimeZone(new Date(), timeZone);
    const due = startOfCalendarDay(day, timeZone);
    await db.backgroundJob.update({
      where,
      data: early
        ? { runAt: new Date(0) }
        : {
            runAt: due,
            payloadJson: {
              ...payload,
              personal: { ...payload.personal!, day, dueAt: due.toISOString() },
            },
          },
    });
    return takeJob("RECHECK_REMINDER");
  }
  return { ...f, original, tomorrow, later, timeZone, read, input, set, claim };
}

describe("one-time request reminders", () => {
  it.each(["reply", "revocation", "owner cancellation"])(
    "retires a failed reminder after %s before an operator can retry it",
    async (reason) => {
      const f = await ready();
      const member = reason === "revocation" ? await verifyAdultProfile(f) : null;
      await f.set(f.tomorrow);
      const job = await f.claim();
      expect(
        await markJobFailed({
          job,
          attemptCount: job.attemptCount,
          errorMessage: "Synthetic reminder failure",
          durationMs: 1,
        })
      ).toBe(true);
      const failed = await db.backgroundJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(failed.status).toBe("FAILED");
      const admin = await db.user.create({
        data: { email: "retry@example.org", role: "INSTANCE_ADMIN" },
      });
      if (member) {
        const consent = await db.householdConsent.findFirstOrThrow({
          where: {
            householdMemberId: member.id,
            profileId: member.profileId,
            status: "VERIFIED",
          },
        });
        await revokeHouseholdConsent(f.actor, {
          memberId: member.id,
          profileId: member.profileId,
          consentId: consent.id,
          expectedStatus: "VERIFIED",
          intent: "withdraw",
        });
      } else if (reason === "owner cancellation") {
        const failedForm = { ...f.input, expectedVersion: (await f.read())?.version };
        await f.set(null);
        await expect(setPersonalReminder(f.actor, failedForm)).rejects.toMatchObject({
          code: "CONFLICT",
        });
      } else await f.reply("PARTIALLY_COMPLETED", true);
      expect.soft((await rechecks())[0]?.status).toBe("CANCELLED");
      await expect(
        retryJobRow(testActor(admin.id, "INSTANCE_ADMIN"), failed.id, failed)
      ).rejects.toMatchObject({ code: "CONFLICT" });
      if (reason === "reply") {
        await f.set(f.later);
        expect(await f.read()).toMatchObject({ day: f.later, active: true });
      }
    }
  );

  it("rejects a page interrupted between history and controls by a second partial outcome", async () => {
    const f = await ready();
    await f.reply("PARTIALLY_COMPLETED", true);
    const history = async () => ({
      request: await f.current(),
      events: await listRequestEvents(f.actor, f.id),
    });
    const previous = await readRequestWithWork(f.actor, f.id, history);
    await expect(
      readRequestWithWork(f.actor, f.id, async () => {
        const visible = await history();
        await f.reply("PARTIALLY_COMPLETED", true);
        return visible;
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const fresh = await readRequestWithWork(f.actor, f.id, history);
    expect(fresh.detail.request.status).toEqual(previous.detail.request.status);
    expect(fresh.detail.events.total).toBeGreaterThan(previous.detail.events.total);
    expect(fresh.work.lastOutcomeId).not.toEqual(previous.work.lastOutcomeId);
    await setPersonalReminder(f.actor, {
      ...f.input,
      expectedStatus: fresh.detail.request.status,
      expectedOutcomeId: fresh.work.lastOutcomeId,
    });
    expect(await f.read()).toMatchObject({ active: true, day: f.tomorrow });
  });
  it("rejects an off-state form after a second partial outcome without treating an acknowledgement as a change", async () => {
    const f = await ready();
    await f.reply("PARTIALLY_COMPLETED", true);
    const previous = (await getRequestWork(f.actor, f.id)).lastOutcomeId;
    const stale = {
      ...f.input,
      expectedStatus: (await f.current()).status,
      ...(previous ? { expectedOutcomeId: previous } : {}),
    };
    await f.reply("PARTIALLY_COMPLETED", true);
    await expect(setPersonalReminder(f.actor, stale)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await rechecks()).toHaveLength(0);
    const current = (await getRequestWork(f.actor, f.id)).lastOutcomeId;
    expect(current).toBeTruthy();
    expect(current).not.toBe(previous);
    await f.reply("AUTO_ACKNOWLEDGEMENT");
    await setPersonalReminder(f.actor, { ...stale, expectedOutcomeId: current });
    expect(await f.read()).toMatchObject({ active: true, day: f.tomorrow });
  });

  it("rejects an old opt-in after a confirmed partial reply and accepts a fresh one", async () => {
    const f = await ready();
    await f.reply("PARTIALLY_COMPLETED", true);
    await expect(setPersonalReminder(f.actor, f.input)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await rechecks()).toHaveLength(0);
    await f.set(f.tomorrow);
    expect(await f.read()).toMatchObject({ day: f.tomorrow, active: true });
  });

  it("keeps a replacement occurrence when an operator confirms an older cancellation", async () => {
    const f = await ready();
    const admin = await db.user.create({
      data: { email: "reminder-operator@example.org", role: "INSTANCE_ADMIN" },
    });
    const actor = testActor(admin.id, "INSTANCE_ADMIN");
    await f.set(f.tomorrow);
    const previous = (await rechecks())[0]!;
    await f.set(f.later);
    const replacement = (await rechecks())[0]!;
    expect(replacement.id).toBe(previous.id);
    expect(replacement.runAt).not.toEqual(previous.runAt);
    await expect(cancelJobRow(actor, previous.id, previous)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await f.read()).toMatchObject({ day: f.later, active: true });
    await cancelJobRow(actor, replacement.id, replacement);
    expect(await f.read()).toMatchObject({ day: f.later, active: false });
  });

  it("defaults off, binds to the account day and rejects a stale tab, another owner and system opt-in", async () => {
    const f = await ready();
    expect(await f.read()).toBeNull();
    await expect(
      setPersonalReminder(testActor("another-user", "INSTANCE_ADMIN"), f.input)
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      setPersonalReminder(systemActor("worker"), f.input)
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.set(f.today)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(
      setPersonalReminder(f.actor, { ...f.input, remindOn: "2026-02-31" })
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const results = await Promise.allSettled([
      setPersonalReminder(f.actor, f.input),
      setPersonalReminder(f.actor, f.input),
    ]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await rechecks()).toHaveLength(1);
    expect((await rechecks())[0]!.runAt).toEqual(
      startOfCalendarDay(f.tomorrow, f.timeZone)
    );
    expect(await f.read()).toMatchObject({
      active: true,
      day: f.tomorrow,
      timeZone: f.timeZone,
    });
    await expect(
      setPersonalReminder(f.actor, { ...f.input, remindOn: f.later })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await notices()).toHaveLength(0);
    expect(await db.requestSnapshot.count()).toBe(1);
  });

  it("fences both a moved and a cancelled live lease and leaves the original response clock alone", async () => {
    const f = await ready();
    await f.set(f.tomorrow);
    const old = await f.claim();
    await f.set(f.later);
    const current = await f.read();
    expect(current?.day).toBe(f.later);
    await handlers.RECHECK_REMINDER!(old);
    expect(await markJobCompleted(old, { message: "Stale" }, 1)).toBe(false);
    const moved = await f.claim();
    await f.set(null);
    await handlers.RECHECK_REMINDER!(moved);
    expect(await markJobCompleted(moved, { message: "Stale" }, 1)).toBe(false);
    await expect(
      setPersonalReminder(f.actor, { ...f.input, expectedVersion: current?.version })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await notices()).toHaveLength(0);
    expect(await f.read()).toMatchObject({ status: "CANCELLED", active: false });
    expect(await f.current()).toMatchObject({
      status: f.original.status,
      deadlineAt: f.original.deadlineAt,
      deadlineBasis: f.original.deadlineBasis,
      deadlineSnapshotId: f.original.deadlineSnapshotId,
      nextFollowUpAt: f.original.nextFollowUpAt,
    });
    await f.set(f.later);
    expect(await rechecks()).toHaveLength(1);
    expect((await f.read())?.occurrenceId).not.toBe(current?.occurrenceId);
  });

  it("survives receipt and acknowledgement, publishes once on retry and defaults to the inbox", async () => {
    const f = await ready();
    await f.set(f.tomorrow);
    await recordRequestReceipt(f.actor, {
      requestId: f.id,
      receivedOn: f.today,
      previousBasis: f.original.deadlineBasis,
      previousAnchorOn: f.original.deadlineAnchorOn
        ? formatIsoDate(f.original.deadlineAnchorOn)
        : null,
      confirmationAccepted: true,
    });
    await f.reply("AUTO_ACKNOWLEDGEMENT");
    const early = await f.claim(true);
    await runClaimedJob(early, handlers);
    expect(await notices()).toHaveLength(0);
    expect(await rechecks()).toMatchObject([
      {
        id: early.id,
        status: "PENDING",
        runAt: startOfCalendarDay(f.tomorrow, f.timeZone),
        leaseToken: null,
      },
    ]);
    const work = await f.claim();
    expect(work.leaseToken).not.toBe(early.leaseToken);
    expect(work.payload.personal?.occurrenceId).toBe(
      early.payload.personal?.occurrenceId
    );
    await handlers.RECHECK_REMINDER!(work);
    await runClaimedJob(work, handlers);
    expect(await notices()).toMatchObject([
      { channel: "IN_APP", actionUrl: `/requests/${f.id}` },
    ]);
    expect(
      await db.backgroundJob.count({ where: { type: "DISPATCH_NOTIFICATION" } })
    ).toBe(0);
    expect(await f.current()).toMatchObject({
      deadlineBasis: "RECORDED_RECEIPT",
      deadlineSnapshotId: f.original.currentSnapshotId,
    });
    expect(await db.requestSnapshot.count()).toBe(1);
  });

  it("publishes once when the worker is behind the database at the start of the chosen day", async () => {
    const f = await ready();
    await f.set(f.tomorrow);
    const work = await f.claim();
    vi.setSystemTime(new Date(Date.parse(work.payload.personal!.dueAt) - 60_000));
    await runClaimedJob(work, handlers);
    expect(await notices()).toMatchObject([
      { channel: "IN_APP", actionUrl: "/requests/" + f.id },
    ]);
    expect(await rechecks()).toMatchObject([{ status: "COMPLETED", id: work.id }]);
    await runClaimedJob(work, handlers);
    expect(await notices()).toHaveLength(1);
    expect(await db.outboundEmail.count()).toBe(0);
  });

  it("rechecks a lease that expires while waiting for the account lock", async () => {
    const f = await ready();
    await f.set(f.tomorrow);
    const stale = await f.claim();
    let pending!: Promise<void>;
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "User" WHERE id = ${f.user.id} FOR UPDATE`;
      pending = runClaimedJob(stale, handlers);
      await waitForBlockedTransaction(tx);
      await tx.$executeRaw`UPDATE "BackgroundJob" SET "lockExpiresAt" = clock_timestamp() WHERE id = ${stale.id}`;
    });
    await pending;
    expect(await notices()).toHaveLength(0);
    const current = await takeJob("RECHECK_REMINDER");
    expect(current.id).toBe(stale.id);
    expect(current.leaseToken).not.toBe(stale.leaseToken);
    await runClaimedJob(current, handlers);
    expect(await notices()).toHaveLength(1);
  });

  it("sends a single generic, opted-in mock notification and never contacts the broker", async () => {
    const f = await ready(true);
    await f.set(f.tomorrow);
    const work = await f.claim();
    await handlers.RECHECK_REMINDER!(work);
    await handlers.RECHECK_REMINDER!(work);
    await markJobCompleted(work, { message: "Recorded" }, 1);
    const email = await claimNoticeEmail();
    await dispatchNotificationEmail(email);
    await dispatchNotificationEmail(email);
    expect(getMockOutbox()).toHaveLength(1);
    expect(JSON.stringify(getMockOutbox())).not.toMatch(
      /Alex Sample|alex@example.org|Example Town|private reply/
    );
    expect(await notices()).toHaveLength(1);
    expect(await db.outboundEmail.count()).toBe(0);
    expect((await f.read())?.active).toBe(false);
  });

  it.each(["close", "outcome", "revoked", "draft", "misbound"] as const)(
    "suppresses stale reminder publication after %s",
    async (reason) => {
      const f = await ready(true);
      await f.set(f.tomorrow);
      const work = await f.claim();
      if (reason === "close") await closeRequest(f.actor, f.id);
      if (reason === "outcome") await f.reply("REJECTED");
      if (reason === "revoked")
        await db.userProfile.update({
          where: { id: f.profile.id },
          data: { kind: "HOUSEHOLD_ADULT", consentStatus: "NOT_ALLOWED" },
        });
      if (reason === "misbound")
        await db.backgroundJob.update({
          where: { id: work.id },
          data: { relatedUserId: "wrong-owner" },
        });
      if (reason === "draft") {
        await prepareFollowUp(f.actor, f.id);
        await handlers.PREPARE_FOLLOW_UP!(await takeJob("PREPARE_FOLLOW_UP"));
      }
      await handlers.RECHECK_REMINDER!(work);
      expect(await notices()).toHaveLength(0);
      expect(getMockOutbox()).toHaveLength(0);
    }
  );

  it.each(["close", "outcome", "revoked", "opt-out", "move", "cancel"] as const)(
    "checks %s again before dispatching a leased email",
    async (reason) => {
      const f = await ready(true);
      await f.set(f.tomorrow);
      const work = await f.claim();
      await handlers.RECHECK_REMINDER!(work);
      const email = await claimNoticeEmail();
      if (reason === "close") await closeRequest(f.actor, f.id);
      if (reason === "outcome") await f.reply("PARTIALLY_COMPLETED", true);
      if (reason === "revoked")
        await db.userProfile.update({
          where: { id: f.profile.id },
          data: { kind: "HOUSEHOLD_ADULT", consentStatus: "NOT_ALLOWED" },
        });
      if (reason === "opt-out")
        await updateNotificationPreferences(f.actor, { emailEnabled: false });
      if (reason === "move") await f.set(f.later);
      if (reason === "cancel") await f.set(null);
      await dispatchNotificationEmail(email);
      expect(getMockOutbox()).toHaveLength(0);
      expect((await notices())[0]?.emailDispatchState).toBe("CANCELLED");
    }
  );

  it("rechecks a deleted household member before dispatch or a new follow-up", async () => {
    const f = await ready(true);
    const member = await verifyAdultProfile(f);
    await f.set(f.tomorrow);
    const work = await f.claim();
    vi.setSystemTime(startOfCalendarDay(f.tomorrow, f.timeZone));
    await handlers.RECHECK_REMINDER!(work);
    const email = await claimNoticeEmail();
    await db.householdMember.update({
      where: { id: member.id },
      data: { deletedAt: new Date() },
    });
    await dispatchNotificationEmail(email);
    expect(getMockOutbox()).toHaveLength(0);
    expect((await notices())[0]?.emailDispatchState).toBe("CANCELLED");
    expect((await getRequestWork(f.actor, f.id)).hasConsent).toBe(false);
    await expect(prepareFollowUp(f.actor, f.id)).rejects.toMatchObject({
      code: "CONSENT_INVALID",
    });
    await expect(f.set(f.later)).rejects.toMatchObject({ code: "CONSENT_INVALID" });
  });

  it("does not mistake an unapplied substantive reply for silence or enqueue a deadline companion reminder", async () => {
    const f = await ready();
    await db.removalRequest.update({
      where: { id: f.id },
      data: { deadlineAt: new Date(Date.now() - 86400_000) },
    });
    await f.reply("CONFIRMED_COMPLETED");
    await enqueueJob({
      type: "DEADLINE_WATCH",
      payload: { windowDays: 14 },
      idempotencyKey: "test-watch",
    });
    await handlers.DEADLINE_WATCH!(await takeJob("DEADLINE_WATCH"));
    expect((await f.current()).status).toBe(f.original.status);
    expect(await rechecks()).toHaveLength(0);
    expect(await db.backgroundJob.count({ where: { type: "PREPARE_FOLLOW_UP" } })).toBe(
      0
    );
    expect(await db.notification.count({ where: { type: "RECHECK_RECOMMENDED" } })).toBe(
      0
    );
  });
});
