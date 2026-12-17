import { describe, expect, it } from "vitest";
import type { Prisma, RequestStatus } from "@prisma/client";
import { DEMO_BROKER_SENDABILITY_REASON } from "@/lib/brokers/sendable";
import { getOwnedDashboard } from "@/lib/db/repositories/dashboard";
import { getRequestWork } from "@/lib/db/repositories/requestWork";
import {
  listOwnedRequests,
  getOwnedRequest,
  appendRequestEvent,
} from "@/lib/db/repositories/requests";
import { testActor } from "../../helpers/actor";
import { testPrisma } from "../../helpers/db";
import { workflowFixture } from "../../helpers/workflow";

describe("dashboard scope and counts", () => {
  it("ranks new replies before five older drafts and pages the same scoped work once, even on ties", async () => {
    const f = await workflowFixture({ brokerCount: 9 });
    const base = await requestBase(f);
    const old = new Date("2026-09-10T00:00:00Z");
    const now = new Date("2026-10-10T00:00:00Z");
    const drafts = await testPrisma.removalRequest.createManyAndReturn({
      data: f.brokers.slice(0, 5).map((b) => ({
        ...base,
        brokerId: b.id,
        status: "DRAFT" as const,
        createdAt: old,
        updatedAt: old,
      })),
    });
    const [replied, verify, deadline] = await Promise.all(
      (
        [
          "WAITING_FOR_BROKER",
          "BROKER_REQUESTED_VERIFICATION",
          "NO_RESPONSE",
          "COMPLETED",
        ] as const
      ).map((status, i) =>
        testPrisma.removalRequest.create({
          data: {
            ...base,
            status,
            brokerId: f.brokers[i + 5]!.id,
            createdAt: now,
            updatedAt: now,
            sentAt: old,
            approvedAt: old,
            approvedByUserId: f.user.id,
            deadlineAt: now,
          },
        })
      )
    );
    const reply = await testPrisma.brokerResponse.create({
      data: { userId: f.user.id, removalRequestId: replied!.id, receivedAt: now },
    });
    const preview = await getOwnedDashboard(f.actor, f.profile.id, now);
    expect(preview.attentionCount).toBe(8);
    expect(preview.attention[0]?.action).toEqual({
      label: "Review reply",
      href: "/responses/" + reply.id,
    });
    const expected = [
      replied!.id,
      verify!.id,
      deadline!.id,
      ...drafts.map((row) => row.id).sort(),
    ];
    expect(preview.attention.map((row) => row.id)).toEqual(expected.slice(0, 5));
    const tasks: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 4; i++) {
      const page = await listOwnedRequests(f.actor, f.profile.id, {
        status: "attention",
        limit: 2,
        cursor: cursor ?? undefined,
      });
      expect(page.total).toBe(8);
      tasks.push(...page.items.map((row) => row.id));
      cursor = page.nextCursor;
    }
    expect(cursor).toBeNull();
    expect(tasks).toEqual(expected);
    const other = await testPrisma.user.create({
      data: { email: "unrelated-tasks@example.org" },
    });
    expect(
      (await listOwnedRequests(testActor(other.id), null, { status: "attention" })).total
    ).toBe(0);
    await expect(
      listOwnedRequests(f.actor, null, { status: "attention", cursor: "invalid" })
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("counts every waiting deadline while bounding previews and excluding completed work", async () => {
    const fixture = await workflowFixture({ brokerCount: 8 });
    const now = new Date("2026-09-30T10:00:00Z");
    const base = await requestBase(fixture);
    const waiting = await testPrisma.removalRequest.createManyAndReturn({
      data: fixture.brokers.map((broker, index) => ({
        ...base,
        brokerId: broker.id,
        status: "WAITING_FOR_BROKER" as const,
        deadlineAt: new Date(now.getTime() + (index + 1) * 86_400_000),
      })),
    });
    const finished = await testPrisma.removalRequest.createManyAndReturn({
      data: (["CLOSED", "COMPLETED", "REJECTED", "FAILED"] as const).map((status) => ({
        ...base,
        status,
        deadlineAt: new Date("2026-10-30"),
      })),
    });
    await testPrisma.outboundEmail.createMany({
      data: [...waiting, ...finished].map(({ id }) => ({
        ...syntheticMail(fixture, now),
        removalRequestId: id,
      })),
    });
    const result = await getOwnedDashboard(fixture.actor, fixture.profile.id, now);
    expect(result.total).toBe(12);
    expect(result.brokerCount).toBe(8);
    expect(result.upcomingCount).toBe(8);
    expect(result.upcoming).toHaveLength(5);
    expect(
      result.upcoming.map((row) => row.deadlineAt?.toISOString().slice(0, 10))
    ).toEqual(["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05"]);
    expect(result.byStatus.get("WAITING_FOR_BROKER")).toBe(8);
    expect(result.attention.map((row) => row.status).sort()).toEqual([
      "FAILED",
      "REJECTED",
    ]);
    expect(result.recent).toHaveLength(8);
    expect(result.sentCount).toBe(12);
    expect(result.awaitingCount).toBe(8);
  });

  it("keeps action previews bounded without understating the real status counts", async () => {
    const fixture = await workflowFixture({ brokerCount: 8 });
    const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    const statuses: RequestStatus[] = [
      "DRAFT",
      "PREPARED",
      "AWAITING_USER_APPROVAL",
      "MANUAL_REVIEW_REQUIRED",
      "NO_RESPONSE",
      "NEEDS_USER_ACTION",
      "PARTIALLY_COMPLETED",
      "BROKER_REQUESTED_VERIFICATION",
    ];
    await testPrisma.removalRequest.createMany({
      data: fixture.brokers.map((broker, index) => ({
        userId: fixture.user.id,
        profileId: fixture.profile.id,
        brokerId: broker.id,
        jurisdictionId: jurisdiction.id,
        channel: "EMAIL",
        requestType: "DELETION",
        status: statuses[index]!,
        legalBasisText: "Synthetic dashboard fixture",
        deadlineAt: new Date("2026-10-31"),
      })),
    });
    const result = await getOwnedDashboard(fixture.actor, null);
    expect(result.attention).toHaveLength(5);
    expect(result.total).toBe(8);
    expect([...result.byStatus.values()].reduce((sum, count) => sum + count, 0)).toBe(8);
    expect(result.upcomingCount).toBe(0);
  });

  it("counts requests with evidence once and awaits replies only on current waiting work", async () => {
    const fixture = await workflowFixture({ brokerCount: 12 });
    const now = new Date("2026-09-30T10:00:00Z");
    const base = await requestBase(fixture);
    const brokers = fixture.brokers.values();
    const create = (
      status: RequestStatus,
      other: Partial<Prisma.RemovalRequestUncheckedCreateInput> = {}
    ) =>
      testPrisma.removalRequest.create({
        data: { ...base, brokerId: brokers.next().value!.id, status, ...other },
      });
    const completed = await create("COMPLETED", {
      channel: "WEB_FORM",
      metadata: { sendableReasons: ["Production sending is disabled in the fixture."] },
    });
    await testPrisma.broker.update({
      where: { id: completed.brokerId },
      data: { isDemoData: false },
    });
    const waiting = await create("WAITING_FOR_BROKER");
    const replyPending = await create("WAITING_FOR_BROKER");
    const reconciled = await create("PARTIALLY_COMPLETED");
    const draft = await create("AWAITING_USER_APPROVAL");
    const unknown = await create("WAITING_FOR_BROKER");
    const mock = await create("WAITING_FOR_BROKER");
    const sandbox = await create("WAITING_FOR_BROKER");
    const bounced = await create("WAITING_FOR_BROKER");
    const noEvidence = await create("WAITING_FOR_BROKER");
    const failed = await create("FAILED");
    const suppressed = await create("FAILED");

    for (const version of [1, 2]) {
      const snapshot = await testPrisma.requestSnapshot.create({
        data: {
          removalRequestId: completed.id,
          version,
          contentHash: "synthetic",
          identifierDigest: "synthetic",
          variables: { followUpNumber: version - 1 },
        },
      });
      await testPrisma.manualSubmission.create({
        data: {
          removalRequestId: completed.id,
          snapshotId: snapshot.id,
          submittedOn: now,
          createdAt: new Date(now.getTime() + 1_000),
          recordedByUserId: fixture.user.id,
        },
      });
    }

    const accepted = syntheticMail(fixture, now);
    await testPrisma.outboundEmail.createMany({
      data: [
        { ...accepted, removalRequestId: waiting.id },
        {
          ...accepted,
          removalRequestId: waiting.id,
          purpose: "BROKER_FOLLOW_UP",
        },
        { ...accepted, removalRequestId: replyPending.id },
        {
          ...accepted,
          removalRequestId: reconciled.id,
          providerMessageId: null,
          reconciledAt: now,
          reconciledById: fixture.user.id,
        },
        {
          ...accepted,
          removalRequestId: unknown.id,
          providerMessageId: null,
        },
        {
          ...accepted,
          removalRequestId: mock.id,
          provider: "MOCK",
          status: "SUPPRESSED",
          sentAt: new Date(now.getTime() + 1_000),
        },
        { ...accepted, removalRequestId: sandbox.id, provider: "SANDBOX" },
        {
          ...accepted,
          removalRequestId: bounced.id,
          status: "BOUNCED",
          bouncedAt: now,
        },
        { ...accepted, removalRequestId: failed.id, status: "FAILED" },
        {
          ...accepted,
          removalRequestId: suppressed.id,
          status: "SUPPRESSED",
        },
      ],
    });
    await testPrisma.removalRequest.updateMany({
      where: { id: { in: [mock.id, sandbox.id, unknown.id, noEvidence.id, bounced.id] } },
      data: {
        deadlineAt: new Date("2026-10-03T00:00:00Z"),
        deadlineOn: new Date("2026-10-02"),
        deadlineIsEstimate: true,
      },
    });
    await testPrisma.removalRequest.updateMany({
      where: { id: { in: [draft.id, unknown.id, mock.id, sandbox.id] } },
      data: { sentAt: now, approvedAt: now, approvedByUserId: fixture.user.id },
    });
    await testPrisma.brokerResponse.createMany({
      data: [
        {
          userId: fixture.user.id,
          removalRequestId: completed.id,
          receivedAt: now,
          confirmedById: fixture.user.id,
          confirmedAt: new Date(now.getTime() + 2_000),
          classification: "CONFIRMED_COMPLETED",
        },
        { userId: fixture.user.id, removalRequestId: replyPending.id, receivedAt: now },
      ],
    });
    await appendRequestEvent({
      removalRequestId: completed.id,
      type: "STATUS_CHANGE",
      fromStatus: "WAITING_FOR_BROKER",
      toStatus: "COMPLETED",
      actorType: "USER",
      actorUserId: fixture.user.id,
      message: "Synthetic completed transition",
    });
    await testPrisma.removalRequest.update({
      where: { id: waiting.id },
      data: {
        deadlineAt: new Date("2026-10-11T00:00:00Z"),
        deadlineOn: new Date("2026-10-10"),
        deadlineIsEstimate: true,
      },
    });
    await testPrisma.removalRequest.update({
      where: { id: replyPending.id },
      data: {
        deadlineAt: new Date("2026-10-12T00:00:00Z"),
        deadlineOn: new Date("2026-10-11"),
        deadlineIsEstimate: false,
      },
    });

    const dashboard = await getOwnedDashboard(fixture.actor, fixture.profile.id, now);
    expect(dashboard.sentCount).toBe(4);
    expect(dashboard.awaitingCount).toBe(1);
    expect(dashboard.recent).toHaveLength(8);
    expect(dashboard.recent[0]).toMatchObject({
      kind: "event",
      type: "STATUS_CHANGE",
      toStatus: "COMPLETED",
      removalRequest: { id: completed.id, broker: { legalName: expect.any(String) } },
    });
    expect(dashboard.recent[0]).not.toHaveProperty("message");
    expect(dashboard.recent).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "manual", submittedOn: new Date("2026-09-30") }),
        expect.objectContaining({ kind: "mail", provider: "RESEND" }),
        expect.objectContaining({ kind: "mail", provider: "MOCK" }),
        expect.objectContaining({ kind: "reply", classification: "CONFIRMED_COMPLETED" }),
      ])
    );
    expect(dashboard.upcomingCount).toBe(2);
    expect(dashboard.upcoming).toMatchObject([
      { id: waiting.id, deadlineOn: new Date("2026-10-10"), deadlineIsEstimate: true },
      {
        id: replyPending.id,
        deadlineOn: new Date("2026-10-11"),
        deadlineIsEstimate: false,
      },
    ]);
  });

  it("excludes practice manual records and simulated anchors from broker deadlines", async () => {
    const fixture = await workflowFixture({ brokerCount: 4 });
    const now = new Date("2026-09-30");
    const base = await requestBase(fixture);
    const [demo, formerDemo, real, simulatedAnchor] = fixture.brokers;
    await testPrisma.broker.updateMany({
      where: { id: { in: [formerDemo!.id, real!.id, simulatedAnchor!.id] } },
      data: { isDemoData: false },
    });
    const requests = await testPrisma.removalRequest.createManyAndReturn({
      data: fixture.brokers.map(({ id }) => ({
        ...base,
        brokerId: id,
        channel: "WEB_FORM",
        status: "WAITING_FOR_BROKER",
        deadlineAt: new Date("2026-10-10"),
        deadlineOn: new Date("2026-10-09"),
        ...(id === formerDemo!.id
          ? { metadata: { sendableReasons: [DEMO_BROKER_SENDABILITY_REASON] } }
          : {}),
        ...(id === simulatedAnchor!.id ? { deadlineBasis: "SIMULATED_DISPATCH" } : {}),
      })),
    });
    for (const request of requests) {
      const snapshot = await testPrisma.requestSnapshot.create({
        data: {
          removalRequestId: request.id,
          version: 1,
          contentHash: "synthetic",
          identifierDigest: "synthetic",
        },
      });
      await testPrisma.manualSubmission.create({
        data: {
          removalRequestId: request.id,
          snapshotId: snapshot.id,
          recordedByUserId: fixture.user.id,
          submittedOn: now,
        },
      });
    }

    const dashboard = await getOwnedDashboard(fixture.actor, fixture.profile.id, now);
    expect(dashboard.sentCount).toBe(2);
    expect(dashboard.awaitingCount).toBe(2);
    expect(dashboard.upcomingCount).toBe(1);
    expect(dashboard.upcoming).toMatchObject([
      { id: requests.find((request) => request.brokerId === real!.id)!.id },
    ]);
    const practiceNames = dashboard.recent
      .filter((entry) => entry.kind === "manual" && entry.practice)
      .map((entry) => entry.removalRequest.broker.legalName);
    expect(practiceNames.sort()).toEqual([demo!.legalName, formerDemo!.legalName].sort());
  });

  it("points each status to its available action and drops stale or blocked destinations", async () => {
    const fixture = await workflowFixture({ brokerCount: 5 });
    const base = await requestBase(fixture);
    const brokers = fixture.brokers.values();
    const sentAt = new Date("2026-09-25");
    const create = (data: Partial<Prisma.RemovalRequestUncheckedCreateInput>) =>
      testPrisma.removalRequest.create({
        data: {
          ...base,
          brokerId: brokers.next().value!.id,
          ...(data.sentAt
            ? { approvedAt: sentAt, approvedByUserId: fixture.user.id }
            : {}),
          ...data,
        },
      });
    const draft = await create({ status: "AWAITING_USER_APPROVAL" });
    const manual = await create({ status: "NEEDS_USER_ACTION", channel: "WEB_FORM" });
    const followUp = await create({ status: "NO_RESPONSE", sentAt });
    const replyRequest = await create({ status: "WAITING_FOR_BROKER", sentAt });
    const capped = await create({ status: "NO_RESPONSE", sentAt, followUpCount: 5 });
    for (const request of [draft, manual]) {
      const snapshot = await testPrisma.requestSnapshot.create({
        data: {
          removalRequestId: request.id,
          version: 1,
          contentHash: "synthetic",
          identifierDigest: "synthetic",
          envelopeHash: "synthetic-approved-hash",
        },
      });
      const proof =
        request.id === manual.id
          ? await testPrisma.consentRecord.create({
              data: {
                removalRequestId: request.id,
                profileId: fixture.profile.id,
                actorUserId: fixture.user.id,
                purpose: "REQUEST_SUBMISSION",
                method: "SELF_ATTESTATION",
                status: "SELF",
                statementText: "Synthetic consent",
                statementHash: "synthetic",
                hash: "synthetic",
                evidence: { envelopeHash: snapshot.envelopeHash },
                expiresAt: new Date("2026-10-01"),
              },
            })
          : null;
      await testPrisma.removalRequest.update({
        where: { id: request.id },
        data: {
          currentSnapshotId: snapshot.id,
          ...(proof
            ? {
                approvedSnapshotId: snapshot.id,
                approvedEnvelopeHash: snapshot.envelopeHash,
                approvalConsentRecordId: proof.id,
                approvedAt: sentAt,
                approvedByUserId: fixture.user.id,
              }
            : {}),
        },
      });
    }
    const reply = await testPrisma.brokerResponse.create({
      data: {
        userId: fixture.user.id,
        removalRequestId: replyRequest.id,
        receivedAt: sentAt,
      },
    });
    await testPrisma.brokerResponse.createMany({
      data: Array.from({ length: 25 }, (_, offset) => ({
        userId: fixture.user.id,
        removalRequestId: replyRequest.id,
        receivedAt: new Date(sentAt.getTime() + offset + 1),
        classification: "AUTO_ACKNOWLEDGEMENT" as const,
        confirmedAt: new Date(),
        confirmedById: fixture.user.id,
      })),
    });
    const history = await getOwnedRequest(fixture.actor, replyRequest.id);
    expect(history.responsesTruncated).toBe(true);
    expect(history.responses).toHaveLength(25);
    expect(history.responses.every((row) => row.confirmedAt)).toBe(true);
    const work = () => getRequestWork(fixture.actor, replyRequest.id);
    expect((await work()).unconfirmedReply?.id).toBe(reply.id);
    const actions = async (now = new Date("2026-09-30")) => {
      const dashboard = await getOwnedDashboard(fixture.actor, fixture.profile.id, now);
      return new Map(dashboard.attention.map((row) => [row.id, row.action]));
    };
    expect(await actions()).toEqual(
      new Map([
        [draft.id, { label: "Review draft", href: `/requests/${draft.id}/review` }],
        [manual.id, { label: "Submit manually", href: `/requests/${manual.id}/submit` }],
        [
          followUp.id,
          {
            label: "Prepare follow-up",
            href: `/requests/${followUp.id}#prepare-follow-up`,
          },
        ],
        [replyRequest.id, { label: "Review reply", href: `/responses/${reply.id}` }],
        [capped.id, null],
      ])
    );
    await testPrisma.userProfile.update({
      where: { id: fixture.profile.id },
      data: { countryCode: "FR" },
    });
    expect((await actions()).get(followUp.id)).toBeNull();
    await testPrisma.userProfile.update({
      where: { id: fixture.profile.id },
      data: { countryCode: "DE" },
    });
    expect((await actions()).get(followUp.id)).toMatchObject({
      href: `/requests/${followUp.id}#prepare-follow-up`,
    });
    expect((await actions(new Date("2026-10-01"))).get(manual.id)).toBeNull();
    await testPrisma.removalRequest.update({
      where: { id: manual.id },
      data: { approvedEnvelopeHash: "superseded" },
    });
    await testPrisma.brokerResponse.update({
      where: { id: reply.id },
      data: { confirmedAt: new Date(), confirmedById: fixture.user.id },
    });
    await testPrisma.removalRequest.update({
      where: { id: followUp.id },
      data: { status: "COMPLETED" },
    });
    const remaining = await actions();
    expect(remaining.get(manual.id)).toBeNull();
    expect(remaining.has(followUp.id)).toBe(false);
    expect(remaining.has(replyRequest.id)).toBe(false);
    expect((await work()).unconfirmedReply).toBeNull();
  });

  it("rejects a foreign profile filter, including an admin grant, and excludes all foreign rows", async () => {
    const owner = await workflowFixture();
    const stranger = await testPrisma.user.create({
      data: { email: "dashboard-stranger@example.org" },
    });
    const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
      where: { code: "DE" },
    });
    await testPrisma.removalRequest.create({
      data: {
        userId: owner.user.id,
        profileId: owner.profile.id,
        brokerId: owner.brokers[0]!.id,
        jurisdictionId: jurisdiction.id,
        channel: "EMAIL",
        requestType: "DELETION",
        status: "AWAITING_USER_APPROVAL",
        legalBasisText: "Synthetic isolation fixture",
      },
    });
    const actor = testActor(stranger.id, "INSTANCE_ADMIN", {
      adminGrant: {
        adminActionId: "synthetic",
        scope: `user:${owner.user.id}`,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await expect(getOwnedDashboard(actor, owner.profile.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const empty = await getOwnedDashboard(actor, null);
    expect(empty.byStatus.size).toBe(0);
    expect(empty).toMatchObject({
      total: 0,
      brokerCount: 0,
      sentCount: 0,
      awaitingCount: 0,
      attentionCount: 0,
      upcomingCount: 0,
    });
    expect(empty.attention).toEqual([]);
    expect(empty.upcoming).toEqual([]);
    expect(empty.recent).toEqual([]);
  });
});

async function requestBase(fixture: Awaited<ReturnType<typeof workflowFixture>>) {
  const jurisdiction = await testPrisma.jurisdiction.findUniqueOrThrow({
    where: { code: "DE" },
  });
  return {
    userId: fixture.user.id,
    profileId: fixture.profile.id,
    brokerId: fixture.brokers[0]!.id,
    jurisdictionId: jurisdiction.id,
    channel: "EMAIL",
    requestType: "DELETION",
    legalBasisText: "Synthetic dashboard fixture",
  } as const;
}

function syntheticMail(
  fixture: Awaited<ReturnType<typeof workflowFixture>>,
  sentAt: Date
) {
  return {
    userId: fixture.user.id,
    profileId: fixture.profile.id,
    purpose: "BROKER_REQUEST",
    provider: "RESEND",
    dispatchState: "ACCEPTED",
    status: "SENT",
    sentAt,
    providerMessageId: "synthetic-provider-message",
    toAddressEnc: "synthetic",
    toAddressMasked: "synthetic",
    toAddressHash: "synthetic",
    fromAddress: "privacy@example.invalid",
    subjectEnc: "synthetic",
    bodyHash: "synthetic",
  } as const;
}
