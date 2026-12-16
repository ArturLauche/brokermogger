import { expect, it } from "vitest";
import {
  EXPORT_PAGE_SIZE,
  loadAccountExportPage,
} from "@/lib/db/repositories/accountExportData";
import {
  createAdultInvitation,
  readPublicInvitation,
  resendAdultInvitation,
  revokeAdultConsent,
  decideInvitationRecord,
} from "@/lib/db/repositories/householdInvitations";
import { listHouseholdForOwner } from "@/lib/db/repositories/household";
import { listProfilesForActor } from "@/lib/db/repositories/profiles";
import { randomToken, sha256Hex } from "@/lib/security/crypto";
import { testPrisma as db } from "../../helpers/db";
import { workflowProfileFixture } from "../../helpers/workflow";

async function setup() {
  const me = await workflowProfileFixture();
  const other = await workflowProfileFixture();
  const token = randomToken();
  const invite = await createAdultInvitation(
    me.actor,
    {
      profile: {
        displayName: "Invited adult",
        legalName: "Alex Example",
        countryCode: "DE",
        region: null,
        residencyConfirmed: true,
        contactEmail: "member@example.org",
      },
      relationship: "OTHER_ADULT",
      adultConfirmed: true,
    },
    sha256Hex(token)
  );
  const exported = (section: "householdMembers" | "householdConsents") =>
    loadAccountExportPage(me.actor, {
      userId: me.user.id,
      mode: "MASKED",
      section,
      cutoff: new Date(),
    });
  return { me, other, token, invite, exported };
}

it("limits profile choices to summary fields and keeps household contact data out of navigation", async () => {
  const { me } = await setup();
  const profiles = await listProfilesForActor(me.actor);
  expect(profiles).toHaveLength(2);
  for (const profile of profiles) {
    expect
      .soft(Object.keys(profile).sort())
      .toEqual([
        "consentStatus",
        "countryCode",
        "displayName",
        "id",
        "isPrimary",
        "kind",
        "region",
        "residencyConfirmed",
      ]);
  }
  const [member] = await listHouseholdForOwner(me.actor);
  expect.soft(member).not.toHaveProperty("invitedEmailEnc");
  expect.soft(member?.profile).not.toHaveProperty("legalNameEnc");
  expect.soft(member).not.toHaveProperty("consents");
});

it("keeps a member with a mismatched profile out of summaries, renewal, withdrawal and exports", async () => {
  const { me, other, invite, exported, token } = await setup();
  await db.householdMember.update({
    where: { id: invite.memberId },
    data: { profileId: other.profile.id },
  });
  const version = {
    memberId: invite.memberId,
    profileId: invite.profileId,
    consentId: invite.consentId,
    expectedStatus: "PENDING" as const,
  };
  expect.soft(await listHouseholdForOwner(me.actor)).toHaveLength(0);
  expect.soft(await exported("householdMembers")).toHaveLength(0);
  expect.soft(await exported("householdConsents")).toHaveLength(0);
  expect.soft(await readPublicInvitation(sha256Hex(token))).toBeNull();
  await expect
    .soft(resendAdultInvitation(me.actor, version, sha256Hex(randomToken())))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect
    .soft(revokeAdultConsent(me.actor, { ...version, intent: "cancel" }))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  const profile = await db.userProfile.findUniqueOrThrow({
    where: { id: other.profile.id },
  });
  expect.soft(profile.consentStatus).toBe(other.profile.consentStatus);
});

it("checks both the requesting account and member before displaying or accepting permission", async () => {
  const { me, other, invite, exported, token } = await setup();
  await db.householdMember.update({
    where: { id: invite.memberId },
    data: { ownerUserId: other.user.id },
  });
  expect.soft(await readPublicInvitation(sha256Hex(token))).toBeNull();
  expect.soft(await listHouseholdForOwner(other.actor)).toHaveLength(0);
  expect.soft(await exported("householdConsents")).toHaveLength(0);
  await expect
    .soft(
      decideInvitationRecord({
        token,
        decision: "agree",
        adultConfirmed: true,
        residencyConfirmed: true,
        ipHash: null,
        userAgentHash: null,
      })
    )
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  const profile = await db.userProfile.findFirst({
    where: { id: invite.profileId, ownerUserId: me.user.id },
  });
  expect.soft(profile?.consentStatus).toBe("PENDING_CONSENT");
});

it("skips a page of consents mismatched within one household and still exports the correct pair", async () => {
  const { me, invite, exported } = await setup();
  const other = await db.userProfile.create({
    data: {
      ownerUserId: me.user.id,
      kind: "HOUSEHOLD_ADULT",
      displayName: "Second adult",
      countryCode: "DE",
      consentStatus: "PENDING_CONSENT",
    },
  });
  await db.householdConsent.createMany({
    data: Array.from({ length: EXPORT_PAGE_SIZE }, (_, index) => ({
      id: "0000-invalid-" + index,
      profileId: other.id,
      requestedByUserId: me.user.id,
      householdMemberId: invite.memberId,
      contactEmailEnc: "unused",
      contactEmailBi: "unused",
      contactEmailMasked: "m***@example.org",
      tokenHash: sha256Hex(randomToken()),
      status: "DECLINED" as const,
      statementText: "Synthetic",
      statementHash: sha256Hex("Synthetic"),
      expiresAt: new Date(86400000),
      createdAt: new Date(0),
    })),
  });
  expect((await exported("householdConsents")).map((row) => row.id)).toEqual([
    invite.consentId,
  ]);
});

it("shows permission only with a verified timestamp and active member, preserving terminal states", async () => {
  const { me, token, invite } = await setup();
  await decideInvitationRecord({
    token,
    decision: "agree",
    adultConfirmed: true,
    residencyConfirmed: true,
    ipHash: null,
    userAgentHash: null,
  });
  const state = async () => (await listHouseholdForOwner(me.actor))[0]!.invitationState;
  expect((await state()).verified).toBe(true);
  const where = { id: invite.consentId };
  await db.householdConsent.update({ where, data: { verifiedAt: null } });
  expect.soft((await state()).verified).toBe(false);
  await db.householdConsent.update({ where, data: { verifiedAt: new Date() } });
  await db.householdMember.update({
    where: { id: invite.memberId },
    data: { status: "PENDING" },
  });
  expect.soft((await state()).verified).toBe(false);
  for (const status of ["DECLINED", "EXPIRED", "REVOKED"] as const) {
    await db.householdConsent.update({ where, data: { status } });
    expect((await state()).kind).toBe(status);
  }
});
