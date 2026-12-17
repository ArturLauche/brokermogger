/**
 * Household members and double opt-in consent rows.
 */
import type { HouseholdConsentStatus } from "@prisma/client";

import { hasCurrentProfileConsent } from "@/lib/consent/current";
import { resolveHouseholdInvitationState } from "@/lib/household/status";
import { profileIdentityDigest } from "@/lib/requests/envelope";
import { prisma } from "@/lib/db/client";
import { NotFoundError } from "@/lib/core/errors";
import type { ActorContext } from "@/lib/permissions/actor";
import { isCrossAccountAccess, requirePermission } from "@/lib/permissions/policy";
import { recordAuditOrThrow } from "@/lib/audit/service";
import { parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";
import { activeAccount } from "./access";

/** A member and the profile it represents must belong to the same active account. */
export function ownedHouseholdMemberWhere(ownerUserId: string) {
  return {
    ownerUserId,
    deletedAt: null,
    profile: { ownerUserId, deletedAt: null, kind: "HOUSEHOLD_ADULT" as const },
    owner: activeAccount,
  };
}

export async function listHouseholdForOwner(actor: ActorContext) {
  requirePermission(actor, "household:read", { ownerUserId: actor.userId });
  const members = await prisma.householdMember.findMany({
    where: ownedHouseholdMemberWhere(actor.userId),
    select: {
      id: true,
      profileId: true,
      relationship: true,
      status: true,
      revokedAt: true,
      deletedAt: true,
      ownerUserId: true,
      invitedEmailMasked: true,
      profile: {
        select: {
          displayName: true,
          id: true,
          kind: true,
          consentStatus: true,
          onboardingCompletedAt: true,
          ownerUserId: true,
          deletedAt: true,
          legalNameBi: true,
          contactEmailBi: true,
          countryCode: true,
          region: true,
          residencyConfirmed: true,
        },
      },
      consents: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 1,
        select: {
          id: true,
          status: true,
          scope: true,
          verifiedAt: true,
          revokedAt: true,
          expiresAt: true,
          profileId: true,
          requestedByUserId: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });
  return members.map((member) => {
    const { profile, consents } = member;
    const latest = consents[0];
    const consent =
      latest?.profileId === member.profileId && latest.requestedByUserId === actor.userId
        ? latest
        : undefined;
    const digest = (consent?.scope as { profileDigest?: string } | undefined)
      ?.profileDigest;
    const verified =
      consent?.status === "VERIFIED" &&
      member.status === "ACTIVE" &&
      hasCurrentProfileConsent({ ...profile, householdMember: member });
    return {
      id: member.id,
      profileId: member.profileId,
      relationship: member.relationship,
      invitedEmailMasked: member.invitedEmailMasked,
      consent: consent ? { id: consent.id, status: consent.status } : null,
      profile: { displayName: profile.displayName },
      invitationState: resolveHouseholdInvitationState({
        bound:
          consent?.status === "VERIFIED"
            ? verified
            : consent?.status === "PENDING"
              ? digest === profileIdentityDigest(profile)
              : true,
        invitationExpired:
          consent?.status === "PENDING" && consent.expiresAt.getTime() <= Date.now(),
        consentStatus: consent?.status,
      }),
    };
  });
}

export async function getOwnedHouseholdMember(actor: ActorContext, memberId: string) {
  const id = parseWithSchema(entityIdSchema, memberId);
  const member = await prisma.householdMember.findFirst({
    where: {
      id,
      deletedAt: null,
      profile: { deletedAt: null },
      owner: activeAccount,
    },
    select: {
      id: true,
      ownerUserId: true,
      profileId: true,
      profile: { select: { ownerUserId: true, kind: true } },
    },
  });
  if (!member) throw new NotFoundError();
  requirePermission(actor, "household:manage", { ownerUserId: member.ownerUserId });
  if (
    member.ownerUserId !== member.profile.ownerUserId ||
    member.profile.kind !== "HOUSEHOLD_ADULT"
  )
    throw new NotFoundError();
  return { id: member.id, profileId: member.profileId };
}

export async function listConsentRecordsForProfile(
  actor: ActorContext,
  profileId: string
) {
  const id = parseWithSchema(entityIdSchema, profileId);
  const available = {
    id,
    deletedAt: null,
    owner: { status: "ACTIVE" as const, deletionRequestedAt: null },
  };
  const profile = await prisma.userProfile.findFirst({
    where: available,
    select: { ownerUserId: true },
  });
  if (!profile) throw new NotFoundError();
  requirePermission(actor, "consent:read", { ownerUserId: profile.ownerUserId });
  const where = {
    profileId: id,
    profile: { ...available, ownerUserId: profile.ownerUserId },
  };
  if (isCrossAccountAccess(actor, { ownerUserId: profile.ownerUserId })) {
    await recordAuditOrThrow({
      actor,
      action: "admin.user_data_viewed",
      resourceType: "consent_record",
      resourceId: id,
      targetUserId: profile.ownerUserId,
    });
    const rows = await prisma.consentRecord.findMany({
      where,
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        profileId: true,
        purpose: true,
        method: true,
        status: true,
        grantedAt: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return rows.map((row) => ({
      ...row,
      statementText: "Restricted consent proof",
      evidenceJson: {},
    }));
  }
  return prisma.consentRecord.findMany({ where, orderBy: { createdAt: "asc" } });
}

export type { HouseholdConsentStatus };
