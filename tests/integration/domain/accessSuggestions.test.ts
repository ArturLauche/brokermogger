import { afterEach, describe, expect, it, vi } from "vitest";
import {
  listAccessSuggestions,
  requireAccessSuggestion,
} from "@/lib/db/repositories/accessSuggestions";
import { timeCursor } from "@/lib/pagination";
import { eraseProfileContent } from "@/lib/db/repositories/profileErasure";
import { listPublishedLegalRules } from "@/lib/db/repositories/catalog";
import { addIdentifier } from "@/lib/db/repositories/profiles";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import { clearMockOutbox, getMockOutbox } from "@/lib/email/providers/mock";
import { generateRequests, approveRequest } from "@/lib/requests/lifecycle";
import { importGermanyPostalRightsCatalogue } from "@/prisma/catalogue/germany";
import { accessBroker } from "../../helpers/access";
import { testPrisma as db } from "../../helpers/db";
import {
  verifyAdultProfile,
  workflowFixture,
  workflowProfileFixture,
} from "../../helpers/workflow";
import { TEST_DATABASE_URL } from "../../setup/integration-env";

afterEach(() => {
  vi.restoreAllMocks();
  clearMockOutbox();
});

async function fixture() {
  const f = await workflowFixture({ brokerCount: 0 });
  const jurisdiction = await db.jurisdiction.findUniqueOrThrow({ where: { code: "DE" } });
  const data = accessBroker(jurisdiction.id, new Date(Date.now() - 60000));
  const broker = await db.broker.create({ data });
  const input = { ...f.input, brokerIds: [broker.id], requestType: "ACCESS" };
  const list = () => listAccessSuggestions(f.actor, f.profile.id);
  const selection = async () => {
    const item = (await list()).items.find((row) => row.id === broker.id);
    expect(item).toBeDefined();
    return { brokerId: broker.id, route: item!.route };
  };
  return { ...f, broker, input, jurisdiction, data, list, selection };
}

async function counts() {
  return Promise.all([
    db.removalRequest.count(),
    db.requestSnapshot.count(),
    db.backgroundJob.count(),
    db.outboundEmail.count(),
    db.consentRecord.count(),
    db.removalRequestEvent.count(),
    db.inboundMailbox.count(),
    db.auditLog.count(),
    db.notification.count(),
    db.rateLimitBucket.count(),
  ]);
}

describe("catalogue access suggestions", () => {
  it("only reads the internal catalogue, even before a second page or a selection", async () => {
    const f = await fixture();
    const second = await db.broker.create({ data: accessBroker(f.jurisdiction.id) });
    const before = await counts();
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("No external lookup"));
    const first = await listAccessSuggestions(f.actor, f.profile.id, { limit: 1 });
    expect(first.items).toMatchObject([
      {
        id: second.id,
        channel: "WEB_FORM",
        sourceUrl: "https://example.org/access",
        dataCategories: ["CONTACT", "EMPLOYMENT"],
        choice: { route: "manual" },
      },
    ]);
    expect(first.nextCursor).toBeTruthy();
    const next = await listAccessSuggestions(f.actor, f.profile.id, {
      cursor: first.nextCursor,
      limit: 1,
    });
    expect(next.items.map((x) => x.id)).toEqual([f.broker.id]);
    expect(next.nextCursor).toBeNull();
    await requireAccessSuggestion(f.actor, f.profile.id, await f.selection());
    expect(JSON.stringify(first)).not.toContain("alex@example.org");
    expect(fetch).not.toHaveBeenCalled();
    expect(getMockOutbox()).toHaveLength(0);
    expect(await counts()).toEqual(before);
  });

  it("excludes inactive, unreviewed, demo, unsafe, deletion-only and disabled email methods", async () => {
    const f = await fixture();
    const create = () => accessBroker(f.jurisdiction.id);
    for (const override of [
      { isActive: false },
      { isDemoData: true },
      { productionUnsafeFlag: true },
      { sourceUrl: null },
      { lastVerifiedAt: null },
    ])
      await db.broker.create({ data: { ...create(), ...override } });
    for (const method of [
      { isActive: false },
      { isVerified: false },
      { sourceUrl: null },
      { verifiedAt: null },
      { verificationNote: "" },
      { type: "EMAIL" as const, value: "blocked@example.org" },
    ]) {
      const row = create();
      await db.broker.create({
        data: {
          ...row,
          contactMethods: { create: { ...row.contactMethods.create, ...method } },
        },
      });
    }
    const selected = await f.selection();
    expect((await f.list()).items.map((x) => x.id)).toEqual([f.broker.id]);
    await db.brokerJurisdictionCoverage.updateMany({
      where: { brokerId: f.broker.id },
      data: { supportedRequestTypes: ["DELETION"] },
    });
    expect((await f.list()).items).toEqual([]);
    await expect(generateRequests(f.actor, f.input, selected)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await db.removalRequest.count()).toBe(0);
  });

  it("skips disabled email-only pages but never falls through to a non-preferred portal", async () => {
    const f = await fixture();
    const newer = new Date(Date.now() - 10000);
    const rows = Array.from({ length: 300 }, () => {
      const { contactMethods, jurisdictionCoverage, ...broker } = accessBroker(
        f.jurisdiction.id,
        newer
      );
      const id = broker.slug;
      return {
        broker: { id, ...broker },
        contact: {
          brokerId: id,
          ...contactMethods.create,
          type: "EMAIL" as const,
          value: "blocked@example.org",
        },
        coverage: { brokerId: id, ...jurisdictionCoverage.create },
      };
    });
    await db.broker.createMany({ data: rows.map((row) => row.broker) });
    await db.brokerContactMethod.createMany({ data: rows.map((row) => row.contact) });
    await db.brokerJurisdictionCoverage.createMany({
      data: rows.map((row) => row.coverage),
    });
    const mixed = accessBroker(f.jurisdiction.id, newer);
    await db.broker.create({
      data: {
        ...mixed,
        contactMethods: {
          create: [
            { ...mixed.contactMethods.create, isPreferred: false },
            {
              ...mixed.contactMethods.create,
              type: "EMAIL",
              value: "preferred@example.org",
            },
          ],
        },
      },
    });
    const before = await counts();
    const first = await f.list();
    expect(first.items.map((item) => item.id)).toEqual([f.broker.id]);
    expect(first.nextCursor).toBeNull();
    // An older bookmark may point at an email-only candidate.
    const resumed = await listAccessSuggestions(f.actor, f.profile.id, {
      cursor: timeCursor(rows[0]!.broker.id, newer),
    });
    expect(resumed.items).toEqual(first.items);
    expect(await counts()).toEqual(before);
  });

  it("does not substitute deletion when ACCESS templates or rules are withdrawn outside the process", async () => {
    const f = await fixture();
    await f.selection();
    await db.requestTemplate.updateMany({
      where: { requestType: "ACCESS" },
      data: { isActive: false },
    });
    expect((await f.list()).items).toHaveLength(0);
    await db.requestTemplate.updateMany({
      where: { requestType: "ACCESS" },
      data: { isActive: true },
    });
    await f.selection();
    await db.legalRule.updateMany({
      where: { jurisdictionId: f.jurisdiction.id },
      data: { isActive: false },
    });
    expect((await f.list()).items).toHaveLength(0);
  });

  it.each([
    "deleted member",
    "inactive member",
    "member owner",
    "inviter",
    "profile",
  ] as const)(
    "rejects a stale household grant after a change to the %s",
    async (change) => {
      const f = await fixture();
      const foreign = await workflowProfileFixture();
      const member = await verifyAdultProfile(f);
      const selected = await f.selection();
      const before = await counts();
      if (change === "inviter" || change === "profile") {
        await db.householdConsent.updateMany({
          where: { householdMemberId: member.id },
          data:
            change === "inviter"
              ? { requestedByUserId: foreign.user.id }
              : { profileId: foreign.profile.id },
        });
      } else {
        await db.householdMember.update({
          where: { id: member.id },
          data:
            change === "deleted member"
              ? { deletedAt: new Date() }
              : change === "inactive member"
                ? { status: "REVOKED" }
                : { ownerUserId: foreign.user.id },
        });
      }
      const invalid = { code: "CONSENT_INVALID" };
      await expect(f.list()).rejects.toMatchObject(invalid);
      await expect(
        requireAccessSuggestion(f.actor, f.profile.id, selected)
      ).rejects.toMatchObject(invalid);
      await expect(generateRequests(f.actor, f.input, selected)).rejects.toMatchObject(
        invalid
      );
      expect(await counts()).toEqual(before);
    }
  );

  it("prepares a newly available route even when the directory cache predates publication", async () => {
    const f = await fixture();
    const where = { jurisdictionId: f.jurisdiction.id, isActive: true };
    const rules = await db.legalRule.findMany({ where, select: { id: true } });
    await db.legalRule.updateMany({ where, data: { isActive: false } });
    const supportsAccess = async () =>
      (await listPublishedLegalRules()).some(
        (rule) =>
          rule.jurisdictionId === f.jurisdiction.id &&
          rule.supportedRequestTypes.includes("ACCESS")
      );
    expect(await supportsAccess()).toBe(false);
    await db.legalRule.updateMany({
      where: { id: { in: rules.map((row) => row.id) } },
      data: { isActive: true },
    });
    const selected = await f.selection();
    expect(await supportsAccess()).toBe(false);
    const result = await generateRequests(f.actor, f.input, selected);
    expect(result.requestIds).toHaveLength(1);
    expect(await getOwnedRequest(f.actor, result.requestIds[0]!)).toMatchObject({
      requestType: "ACCESS",
      approvedAt: null,
    });
    expect(await db.outboundEmail.count()).toBe(0);
  });

  it("binds clicks to one owner, one profile, one access recipient and the current destination", async () => {
    const f = await fixture();
    const foreign = await workflowProfileFixture();
    const selected = await f.selection();
    await expect(
      listAccessSuggestions(foreign.actor, f.profile.id)
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      requireAccessSuggestion(foreign.actor, foreign.profile.id, selected)
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      generateRequests(f.actor, { ...f.input, requestType: "DELETION" }, selected)
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const other = await db.broker.create({ data: accessBroker(f.jurisdiction.id) });
    for (const brokerIds of [[other.id], [f.broker.id, other.id]])
      await expect(
        generateRequests(f.actor, { ...f.input, brokerIds }, selected)
      ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await db.brokerContactMethod.updateMany({
      where: { brokerId: f.broker.id },
      data: { value: "https://example.org/replacement" },
    });
    await expect(generateRequests(f.actor, f.input, selected)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await db.removalRequest.count()).toBe(0);
    const fresh = await f.selection();
    const result = await generateRequests(f.actor, f.input, fresh);
    expect(result.requestIds).toHaveLength(1);
    const request = await getOwnedRequest(f.actor, result.requestIds[0]!);
    expect(request).toMatchObject({
      channel: "WEB_FORM",
      requestType: "ACCESS",
      destinationValue: "https://example.org/replacement",
      approvedAt: null,
    });
    expect(
      await db.consentRecord.count({ where: { removalRequestId: request.id } })
    ).toBe(0);
    const cmd = {
      requestId: request.id,
      envelopeHash: request.snapshots[0]!.envelopeHash,
      confirmationAccepted: true,
    };
    await db.brokerContactMethod.updateMany({
      where: { brokerId: f.broker.id },
      data: { value: "https://example.org/other" },
    });
    await expect(approveRequest(f.actor, cmd)).rejects.toMatchObject({
      code: "BROKER_NOT_SENDABLE",
    });
    expect(await db.requestSnapshot.count()).toBe(1);
    expect(await db.backgroundJob.count({ where: { type: "SEND_REQUEST" } })).toBe(0);
  });

  async function germanAccessChoice() {
    const { actor, profile, identifier, input } = await workflowFixture({
      brokerCount: 0,
    });
    const plan = await importGermanyPostalRightsCatalogue(db, TEST_DATABASE_URL);
    if (plan.status !== "eligible") throw new Error("Missing test catalogue");
    await importGermanyPostalRightsCatalogue(db, TEST_DATABASE_URL, plan);
    const list = () => listAccessSuggestions(actor, profile.id);
    expect((await list()).items).toHaveLength(0);
    const broker = await db.broker.update({
      where: { slug: "jannausch-dialogmarketing" },
      data: { isActive: true },
    });
    const pending = (await list()).items;
    expect(pending).toMatchObject([
      { id: broker.id, needsEmployer: true, needsReplyContact: false },
    ]);
    await expect(
      generateRequests(
        actor,
        {
          ...input,
          brokerIds: [broker.id],
          requestType: "ACCESS",
          identifierIds: [identifier.id],
          replyContactId: identifier.id,
        },
        { brokerId: broker.id, route: pending[0]!.route }
      )
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await db.removalRequest.count()).toBe(0);
    const employer = await addIdentifier(actor, profile.id, {
      type: "EMPLOYER",
      value: "Example Company Fixture",
    });
    const { items } = await list();
    expect(items).toMatchObject([
      {
        id: broker.id,
        channel: "POSTAL",
        needsEmployer: false,
        choice: { postalRightMatchingDetail: "companyName" },
      },
    ]);
    const selection = { brokerId: broker.id, route: items[0]!.route };
    const request = {
      ...input,
      brokerIds: [broker.id],
      requestType: "ACCESS",
      identifierIds: [employer.id],
      replyContactId: identifier.id,
    };
    return { actor, profile, broker, list, selection, request };
  }

  it("never substitutes a profile label after erasure of the primary name", async () => {
    const { actor, profile, list, selection, request } = await germanAccessChoice();
    const name = await db.profileIdentifier.findFirstOrThrow({
      where: { profileId: profile.id, type: "FULL_NAME", isPrimary: true },
    });
    await eraseProfileContent(actor, profile.id, name.id);
    expect.soft((await list()).items).toHaveLength(0);
    await expect
      .soft(requireAccessSuggestion(actor, profile.id, selection))
      .rejects.toMatchObject({ code: "CONFLICT" });
    await expect
      .soft(generateRequests(actor, request))
      .rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await db.requestSnapshot.count()).toBe(0);
  });

  it("shows missing details on the opted-in German access method but requires them before generating", async () => {
    const { actor, broker, selection, request } = await germanAccessChoice();
    const result = await generateRequests(actor, request, selection);
    const draft = await getOwnedRequest(actor, result.requestIds[0]!);
    expect(draft).toMatchObject({
      brokerId: broker.id,
      channel: "POSTAL",
      approvedAt: null,
    });
    expect(getMockOutbox()).toHaveLength(0);
  });
});
