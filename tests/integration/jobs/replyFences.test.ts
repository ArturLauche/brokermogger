import { afterEach, describe, expect, it } from "vitest";
import { setPersonalReminder } from "@/lib/db/repositories/requestReminders";
import { getRequestWork } from "@/lib/db/repositories/requestWork";
import { getOwnedDashboard } from "@/lib/db/repositories/dashboard";
import { updateNotificationPreferences } from "@/lib/db/repositories/notifications";
import { getApprovedManualMessage } from "@/lib/db/repositories/requestManual";
import { clearMockOutbox, getMockOutbox } from "@/lib/email/providers/mock";
import { addCalendarDays } from "@/lib/format/calendar";
import { confirmResponse, linkResponse, deleteResponse } from "@/lib/responses/service";
import { createJobHandlers } from "@/lib/jobs/handlers";
import { dispatchNotificationEmail } from "@/lib/notifications/service";
import { prepareFollowUp } from "@/lib/requests/lifecycle";
import { testPrisma as db } from "../../helpers/db";
import { submittedRequest, takeJob } from "../../helpers/submitted";

afterEach(clearMockOutbox);
const handlers = createJobHandlers();

describe("replies received after submission", () => {
  it.each(["PARTIALLY_COMPLETED", "AUTO_ACKNOWLEDGEMENT"] as const)(
    "remembers the decision on a linked %s reply after its contents are deleted",
    async (classification) => {
      const f = await submittedRequest();
      const before = await f.current();
      const snapshotId = before.currentSnapshotId!;
      const previous = (await getRequestWork(f.actor, f.id)).lastOutcomeId;
      const { id: responseId } = await db.brokerResponse.create({
        data: { userId: f.user.id, receivedAt: new Date() },
      });
      await confirmResponse(f.actor, {
        responseId,
        classification,
        expectedRevision: 0,
        expectedRequestStatus: null,
        applyToRequest: false,
        confirmationAccepted: true,
      });
      await linkResponse(f.actor, { responseId, requestId: f.id, expectedRevision: 1 });
      await deleteResponse(f.actor, responseId);
      const current = (await getRequestWork(f.actor, f.id)).lastOutcomeId;
      const schedule = (expectedOutcomeId: string | null) =>
        setPersonalReminder(f.actor, {
          requestId: f.id,
          snapshotId,
          expectedStatus: before.status,
          expectedOutcomeId,
          expectedVersion: null,
          remindOn: addCalendarDays(f.today, 2),
        });
      const prepare = (expectedOutcomeId: string | null) =>
        prepareFollowUp(f.actor, f.id, "FOLLOW_UP", snapshotId, expectedOutcomeId);
      if (classification === "PARTIALLY_COMPLETED") {
        expect.soft(current).not.toBe(previous);
        await expect.soft(schedule(previous)).rejects.toMatchObject({ code: "CONFLICT" });
        await expect(prepare(previous)).rejects.toMatchObject({ code: "CONFLICT" });
      } else {
        expect(current).toBe(previous);
      }
      await schedule(current);
      await prepare(current);
      expect((await f.current()).status).toBe("FOLLOW_UP_SCHEDULED");
    }
  );

  it("does not revive a cancelled preparation from a tab opened before a partial outcome", async () => {
    const f = await submittedRequest();
    const snapshot = (await f.current()).currentSnapshotId!;
    const previous = (await getRequestWork(f.actor, f.id)).lastOutcomeId;
    const prepare = () => prepareFollowUp(f.actor, f.id, "FOLLOW_UP", snapshot, previous);
    await prepare();
    const stale = await takeJob("PREPARE_FOLLOW_UP");
    await f.reply("PARTIALLY_COMPLETED", true);
    await expect(prepare()).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await db.backgroundJob.findUniqueOrThrow({ where: { id: stale.id } })
    ).toMatchObject({ status: "CANCELLED", leaseToken: null });
    const current = (await getRequestWork(f.actor, f.id)).lastOutcomeId;
    await f.reply("AUTO_ACKNOWLEDGEMENT");
    await prepareFollowUp(f.actor, f.id, "FOLLOW_UP", snapshot, current);
    const fresh = await takeJob("PREPARE_FOLLOW_UP");
    await handlers.PREPARE_FOLLOW_UP!(stale);
    expect(await db.requestSnapshot.count()).toBe(1);
    await handlers.PREPARE_FOLLOW_UP!(fresh);
    expect(await db.requestSnapshot.count()).toBe(2);
  });

  it("rechecks residence after a follow-up lease without resetting the original clock", async () => {
    const f = await submittedRequest();
    const first = await f.current();
    await prepareFollowUp(f.actor, f.id);
    const work = await takeJob("PREPARE_FOLLOW_UP");
    await db.userProfile.update({
      where: { id: f.profile.id },
      data: { countryCode: "FR" },
    });
    await handlers.PREPARE_FOLLOW_UP!(work);
    expect(await f.current()).toMatchObject({
      currentSnapshotId: first.currentSnapshotId,
      deadlineAt: first.deadlineAt,
      deadlineSnapshotId: first.deadlineSnapshotId,
      followUpCount: 0,
    });
    expect(await db.notification.count({ where: { type: "APPROVAL_NEEDED" } })).toBe(0);
  });

  it("keeps a classification-only outcome out of delivery status but stops leased preparation", async () => {
    const f = await submittedRequest();
    await prepareFollowUp(f.actor, f.id);
    const work = await takeJob("PREPARE_FOLLOW_UP");
    const replyId = await f.reply("CONFIRMED_COMPLETED");
    await handlers.PREPARE_FOLLOW_UP!(work);
    expect((await getOwnedDashboard(f.actor, null)).attention).toContainEqual(
      expect.objectContaining({
        id: f.id,
        action: { label: "Review reply", href: `/responses/${replyId}` },
      })
    );
    expect((await f.current()).status).toBe("FOLLOW_UP_SCHEDULED");
    expect(await db.requestSnapshot.count()).toBe(1);
    expect(await db.notification.count({ where: { type: "APPROVAL_NEEDED" } })).toBe(0);
    await expect(prepareFollowUp(f.actor, f.id)).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("blocks stale approval even when the owner leaves status unchanged", async () => {
    const f = await submittedRequest();
    await prepareFollowUp(f.actor, f.id);
    await handlers.PREPARE_FOLLOW_UP!(await takeJob("PREPARE_FOLLOW_UP"));
    await f.reply("VERIFICATION_REQUESTED");
    await expect(f.approve()).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("withdraws a postal follow-up from use after a rejection", async () => {
    const f = await submittedRequest();
    await prepareFollowUp(f.actor, f.id);
    await handlers.PREPARE_FOLLOW_UP!(await takeJob("PREPARE_FOLLOW_UP"));
    await f.approve();
    await f.reply("REJECTED");
    await expect(getApprovedManualMessage(f.actor, f.id)).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it.each(["substantive reply", "residence change"])(
    "does not deliver an approval notification leased before a %s",
    async (cause) => {
      const f = await submittedRequest();
      await db.user.update({
        where: { id: f.user.id },
        data: { emailVerified: new Date() },
      });
      await updateNotificationPreferences(f.actor, { emailEnabled: true });
      await prepareFollowUp(f.actor, f.id);
      await handlers.PREPARE_FOLLOW_UP!(await takeJob("PREPARE_FOLLOW_UP"));
      const work = await takeJob("DISPATCH_NOTIFICATION");
      if (cause === "residence change") {
        await db.userProfile.update({
          where: { id: f.profile.id },
          data: { countryCode: "FR" },
        });
      } else {
        await f.reply("CONFIRMED_COMPLETED", true);
      }
      await dispatchNotificationEmail(work);
      expect(getMockOutbox()).toHaveLength(0);
    }
  );

  it("does not send an already leased follow-up after a substantive classification", async () => {
    const f = await submittedRequest("EMAIL");
    clearMockOutbox();
    await prepareFollowUp(f.actor, f.id);
    await handlers.PREPARE_FOLLOW_UP!(await takeJob("PREPARE_FOLLOW_UP"));
    await f.approve();
    const send = await takeJob("SEND_REQUEST");
    await f.reply("CONFIRMED_COMPLETED");
    await handlers.SEND_REQUEST!(send);
    expect(getMockOutbox()).toHaveLength(0);
  });

  it("lets a partial outcome supersede a cancelled final reminder without reviving its lease", async () => {
    const f = await submittedRequest();
    const initial = await f.current();
    await prepareFollowUp(f.actor, f.id);
    await handlers.PREPARE_FOLLOW_UP!(await takeJob("PREPARE_FOLLOW_UP"));
    await f.approve();
    await f.submit();
    const submitted = (await f.current()).currentSnapshotId!;
    await prepareFollowUp(f.actor, f.id, "FINAL_REMINDER", submitted);
    const expired = await takeJob("PREPARE_FOLLOW_UP");
    await expect(
      prepareFollowUp(f.actor, f.id, "FOLLOW_UP", submitted)
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await f.reply("PARTIALLY_COMPLETED", true);
    expect(
      await db.backgroundJob.findUniqueOrThrow({ where: { id: expired.id } })
    ).toMatchObject({ status: "CANCELLED", leaseToken: null });
    await prepareFollowUp(
      f.actor,
      f.id,
      "FOLLOW_UP",
      submitted,
      (await getRequestWork(f.actor, f.id)).lastOutcomeId
    );
    const replacement = await takeJob("PREPARE_FOLLOW_UP");
    expect(replacement.id).toBe(expired.id);
    expect(replacement.leaseToken).not.toBe(expired.leaseToken);
    expect(replacement.payload.kind).toBe("FOLLOW_UP");
    await handlers.PREPARE_FOLLOW_UP!(expired);
    expect(await db.requestSnapshot.count()).toBe(2);
    await handlers.PREPARE_FOLLOW_UP!(replacement);
    await handlers.PREPARE_FOLLOW_UP!(replacement);
    expect(await db.requestSnapshot.count()).toBe(3);
    expect(await f.current()).toMatchObject({
      followUpCount: 2,
      deadlineAt: initial.deadlineAt,
      deadlineSnapshotId: initial.deadlineSnapshotId,
      approvedSnapshotId: null,
    });
  });

  it("distinguishes an acknowledgement from an outcome and keeps a second intentional follow-up possible", async () => {
    const f = await submittedRequest();
    const first = await f.current();
    await prepareFollowUp(f.actor, f.id);
    const work = await takeJob("PREPARE_FOLLOW_UP");
    await f.reply("AUTO_ACKNOWLEDGEMENT");
    await handlers.PREPARE_FOLLOW_UP!(work);
    await handlers.PREPARE_FOLLOW_UP!(work);
    expect(await db.requestSnapshot.count()).toBe(2);
    expect(await db.notification.count({ where: { type: "APPROVAL_NEEDED" } })).toBe(1);
    await f.approve();
    await f.submit();
    await f.reply("PARTIALLY_COMPLETED", true);
    await expect(
      prepareFollowUp(f.actor, f.id, "FOLLOW_UP", first.currentSnapshotId!)
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await prepareFollowUp(
      f.actor,
      f.id,
      "FOLLOW_UP",
      (await f.current()).currentSnapshotId!,
      (await getRequestWork(f.actor, f.id)).lastOutcomeId
    );
    await handlers.PREPARE_FOLLOW_UP!(await takeJob("PREPARE_FOLLOW_UP"));
    expect(await db.requestSnapshot.count()).toBe(3);
    expect(await f.current()).toMatchObject({
      followUpCount: 2,
      deadlineAt: first.deadlineAt,
      deadlineBasis: first.deadlineBasis,
      deadlineSnapshotId: first.deadlineSnapshotId,
    });
  });
});
