import {
  GERMANY_POSTAL_RIGHTS,
  isCompanyNameIdentifier,
} from "@/lib/brokers/requirements";
import { randomUUID } from "node:crypto";
import {
  profileInputSchema,
  identifierInputSchema,
  type ProfileInput,
  type IdentifierInput,
} from "@/lib/profiles/validation";
import { encryptedProfileFields, encryptedIdentifierFields } from "@/lib/profiles/fields";
import { parseWithSchema } from "@/lib/validation/form";
import { hasRequestIdentity, readRequestIdentity } from "@/lib/requests/identity";
import { identifierValue } from "@/lib/requests/postalReply";
import { profileIdentityDigest } from "@/lib/requests/envelope";
import {
  invalidateProfileApprovalsInTx,
  revokeProfileConsentInTx,
} from "./profileConsent";
import { lockActiveAccount } from "./access";
import {
  assertCurrentProfileConsent,
  currentProfileConsentSelect,
} from "./requestDecision";
import { createIdentifierInTx, syncPrimaryIdentifiersInTx } from "./profileIdentifiers";
/**
 * Ownership-scoped profile and identifier persistence.
 */

import { prisma, type PrismaTransaction } from "@/lib/db/client";
import { NotFoundError, AppError } from "@/lib/core/errors";
import { isCrossAccountAccess, requirePermission } from "@/lib/permissions/policy";
import type { ActorContext } from "@/lib/permissions/actor";
import { recordAudit, recordAuditOrThrow } from "@/lib/audit/service";
import { decryptField } from "@/lib/security/crypto";
import { eraseProfileContent } from "./profileErasure";
import { entityIdSchema } from "@/lib/validation/ids";

export async function listProfilesForActor(actor: ActorContext) {
  requirePermission(actor, "profile:read", { ownerUserId: actor.userId });
  return prisma.userProfile.findMany({
    where: {
      ownerUserId: actor.userId,
      deletedAt: null,
      owner: { status: "ACTIVE", deletionRequestedAt: null, deletedAt: null },
    },
    select: {
      id: true,
      displayName: true,
      kind: true,
      isPrimary: true,
      consentStatus: true,
      countryCode: true,
      region: true,
      residencyConfirmed: true,
    },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
}

/** The composer only selects the caller's own profile. Do not fetch raw identifier values. */
export async function getOwnedComposerProfile(actor: ActorContext, profileId: string) {
  requirePermission(actor, "profile:read", { ownerUserId: actor.userId });
  const profile = await prisma.userProfile.findFirst({
    where: {
      id: parseWithSchema(entityIdSchema, profileId),
      ownerUserId: actor.userId,
      deletedAt: null,
      owner: { status: "ACTIVE", deletionRequestedAt: null, deletedAt: null },
    },
    select: {
      ...currentProfileConsentSelect,
      displayName: true,
      identifiers: {
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          type: true,
          isPrimary: true,
          label: true,
          maskedPreview: true,
        },
      },
    },
  });
  if (!profile) throw new NotFoundError("This profile does not exist.");
  return profile;
}

export async function getOwnedProfile(actor: ActorContext, profileId: string) {
  const id = parseWithSchema(entityIdSchema, profileId);
  const available = {
    id,
    deletedAt: null,
    owner: { status: "ACTIVE" as const, deletionRequestedAt: null },
  };
  const ref = await prisma.userProfile.findFirst({
    where: available,
    select: { id: true, ownerUserId: true },
  });
  if (!ref) throw new NotFoundError("This profile does not exist.");
  requirePermission(actor, "profile:read", {
    ownerUserId: ref.ownerUserId,
    scope: `user:${ref.ownerUserId}`,
  });
  const owned = { ...available, ownerUserId: ref.ownerUserId };
  if (isCrossAccountAccess(actor, { ownerUserId: ref.ownerUserId })) {
    await recordAuditOrThrow({
      actor,
      action: "admin.user_data_viewed",
      resourceType: "profile",
      resourceId: ref.id,
      targetUserId: ref.ownerUserId,
    });
    const summary = await prisma.userProfile.findFirst({
      where: owned,
      select: {
        id: true,
        ownerUserId: true,
        kind: true,
        status: true,
        countryCode: true,
        region: true,
        residencyConfirmed: true,
        consentStatus: true,
        isPrimary: true,
        onboardingCompletedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!summary) throw new NotFoundError("This profile does not exist.");
    return {
      ...summary,
      displayName: "Private profile",
      legalNameEnc: null,
      legalNameBi: null,
      contactEmailEnc: null,
      contactEmailBi: null,
      contactEmailMasked: null,
      notes: null,
      residencyNote: null,
      deletedAt: null,
      createdById: null,
      updatedById: null,
      identifiers: [],
      householdMember: null,
    };
  }
  const profile = await prisma.userProfile.findFirst({
    where: owned,
    include: {
      identifiers: { where: { deletedAt: null }, orderBy: { createdAt: "asc" } },
      householdMember: {
        include: { consents: { orderBy: { createdAt: "desc" }, take: 1 } },
      },
    },
  });
  if (!profile) throw new NotFoundError("This profile does not exist.");
  return profile;
}

export async function createSelfProfile(
  actor: ActorContext,
  input: {
    displayName: string;
    legalName: string;
    countryCode: string;
    region: string | null;
    residencyConfirmed: boolean;
    contactEmail: string;
  }
) {
  requirePermission(actor, "profile:create", { ownerUserId: actor.userId });
  const data = parseWithSchema(profileInputSchema, input);
  return prisma.$transaction(async (tx) => {
    await lockActiveAccount(tx, actor.userId);
    return createSelfProfileInTx(tx, actor, data);
  });
}

/** Internal transaction helper: the caller has locked the active account. */
export async function createSelfProfileInTx(
  tx: PrismaTransaction,
  actor: ActorContext,
  input: ProfileInput
) {
  const existing = await tx.userProfile.findFirst({
    where: { ownerUserId: actor.userId, kind: "SELF", deletedAt: null },
    select: { id: true },
  });
  const id = randomUUID();
  return tx.userProfile.create({
    data: {
      id,
      ...encryptedProfileFields(id, input),
      ownerUserId: actor.userId,
      kind: "SELF",
      consentStatus: "SELF",
      isPrimary: !existing,
      createdById: actor.userId,
    },
  });
}

export function addIdentifier(
  actor: ActorContext,
  profileId: string,
  input: IdentifierInput
) {
  return saveIdentifier(actor, profileId, input, "vault");
}

export function addWorkflowIdentifier(
  actor: ActorContext,
  profileId: string,
  input: IdentifierInput
) {
  return saveIdentifier(actor, profileId, input, "workflow");
}

async function saveIdentifier(
  actor: ActorContext,
  profileId: string,
  input: IdentifierInput,
  purpose: "vault" | "workflow"
) {
  const data = parseWithSchema(identifierInputSchema, input);
  try {
    return await prisma.$transaction(async (tx) => {
      const ref = await tx.userProfile.findFirst({
        where: { id: profileId, deletedAt: null },
        select: { ownerUserId: true },
      });
      if (!ref) throw new NotFoundError();
      requirePermission(actor, "identifier:write", { ownerUserId: ref.ownerUserId });
      await lockActiveAccount(tx, ref.ownerUserId);
      const where = { id: profileId, ownerUserId: ref.ownerUserId, deletedAt: null };
      if (purpose === "workflow") {
        requirePermission(actor, "profile:read", {
          ownerUserId: ref.ownerUserId,
          scope: `user:${ref.ownerUserId}`,
        });
        // Revocation and profile edits take this same account lock. Read the
        // latest grant here, not in the action before the write transaction.
        const profile = await tx.userProfile.findFirst({
          where,
          select: currentProfileConsentSelect,
        });
        if (!profile) throw new NotFoundError();
        assertCurrentProfileConsent(profile);
      } else if (!(await tx.userProfile.findFirst({ where, select: { id: true } }))) {
        throw new NotFoundError();
      }
      return createIdentifierInTx(tx, actor, profileId, data);
    });
  } catch (error) {
    throwIdentifierConflict(error);
  }
}

function throwIdentifierConflict(error: unknown): never {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  )
    throw new AppError({
      code: "CONFLICT",
      message: "This identifier is already stored on the profile.",
      details: { fieldErrors: { value: "This value already exists on this profile." } },
    });
  throw error;
}

export async function updateOwnedIdentifier(
  actor: ActorContext,
  identifierId: string,
  raw: unknown
) {
  const input = parseWithSchema(identifierInputSchema, raw);
  try {
    return await prisma.$transaction(async (tx) => {
      const ref = await tx.profileIdentifier.findFirst({
        where: { id: identifierId, deletedAt: null },
        select: { profile: { select: { ownerUserId: true } } },
      });
      if (!ref) throw new NotFoundError();
      requirePermission(actor, "identifier:write", {
        ownerUserId: ref.profile.ownerUserId,
      });
      await lockActiveAccount(tx, ref.profile.ownerUserId);
      const row = await tx.profileIdentifier.findFirst({
        where: { id: identifierId, deletedAt: null, profile: { deletedAt: null } },
      });
      if (!row) throw new NotFoundError();
      if (row.isPrimary && (row.type === "FULL_NAME" || row.type === "EMAIL"))
        throw new AppError({
          code: "CONFLICT",
          message: "Edit the profile to change its primary name or contact email.",
        });
      const updated = await tx.profileIdentifier.update({
        where: { id: identifierId, deletedAt: null, profile: { deletedAt: null } },
        data: {
          ...encryptedIdentifierFields(identifierId, input),
          isPrimary: row.isPrimary,
          updatedById: actor.userId,
        },
      });
      const identifierChanged =
        updated.valueBi !== row.valueBi ||
        updated.type !== row.type ||
        identifierValue(row) !== input.value;
      if (
        identifierChanged ||
        isCompanyNameIdentifier(updated) !== isCompanyNameIdentifier(row)
      )
        await invalidateProfileApprovalsInTx(
          tx,
          row.profileId,
          "A selected identifier changed. Regenerate the draft and approve it again.",
          identifierId,
          identifierChanged
            ? undefined
            : {
                channel: "POSTAL",
                requestType: "ACCESS",
                jurisdiction: { code: "DE" },
                broker: {
                  seedSources: {
                    some: {
                      sourceUrl: GERMANY_POSTAL_RIGHTS.access.sourceUrl,
                      sourceType: "OFFICIAL_PRIVACY_PAGE",
                      isDemo: false,
                    },
                  },
                },
              }
        );
      return updated;
    });
  } catch (error) {
    throwIdentifierConflict(error);
  }
}

export async function updateOwnedProfile(
  actor: ActorContext,
  profileId: string,
  raw: unknown
) {
  const input = parseWithSchema(profileInputSchema, raw);
  return prisma.$transaction(async (tx) => {
    const ref = await tx.userProfile.findFirst({
      where: { id: profileId, deletedAt: null },
      select: { ownerUserId: true },
    });
    if (!ref) throw new NotFoundError();
    requirePermission(actor, "profile:update", { ownerUserId: ref.ownerUserId });
    await lockActiveAccount(tx, ref.ownerUserId);
    const row = await tx.userProfile.findFirst({
      where: { id: profileId, deletedAt: null },
    });
    if (!row) throw new NotFoundError();
    const profile = await tx.userProfile.update({
      where: { id: profileId, deletedAt: null },
      data: { ...encryptedProfileFields(profileId, input), updatedById: actor.userId },
    });
    await syncPrimaryIdentifiersInTx(tx, actor, profileId, input);
    const previous =
      hasRequestIdentity(row) && row.legalNameEnc && row.contactEmailEnc
        ? readRequestIdentity(row)
        : null;
    if (
      profileIdentityDigest(row) !== profileIdentityDigest(profile) ||
      previous?.legalName !== input.legalName ||
      previous.contactEmail !== input.contactEmail
    ) {
      if (row.kind === "HOUSEHOLD_ADULT")
        await revokeProfileConsentInTx(
          tx,
          profileId,
          actor.userId,
          "Household identity or residency details changed. A new invitation and approval are required."
        );
      else
        await invalidateProfileApprovalsInTx(
          tx,
          profileId,
          "Profile matching details changed. Regenerate the draft and approve it again."
        );
    }
    return profile;
  });
}

function editableProfile(actor: ActorContext) {
  requirePermission(actor, "profile:update", { ownerUserId: actor.userId });
  return {
    ownerUserId: actor.userId,
    deletedAt: null,
    owner: { status: "ACTIVE" as const, deletionRequestedAt: null, deletedAt: null },
  };
}

/** Safe for navigation, including framework prefetch. Never fetch the encrypted value here. */
export async function getIdentifierEditorSummary(actor: ActorContext, rawId: string) {
  requirePermission(actor, "identifier:write", { ownerUserId: actor.userId });
  const row = await prisma.profileIdentifier.findFirst({
    where: {
      id: parseWithSchema(entityIdSchema, rawId),
      deletedAt: null,
      profile: editableProfile(actor),
    },
    select: {
      id: true,
      profileId: true,
      type: true,
      isPrimary: true,
      maskedPreview: true,
      profile: { select: { displayName: true } },
    },
  });
  if (!row) throw new NotFoundError("This identifier does not exist.");
  return row;
}

export async function getProfileEditorSummary(actor: ActorContext, rawId: string) {
  const profile = await prisma.userProfile.findFirst({
    where: { id: parseWithSchema(entityIdSchema, rawId), ...editableProfile(actor) },
    select: {
      id: true,
      displayName: true,
      kind: true,
      contactEmailMasked: true,
      consentStatus: true,
    },
  });
  if (!profile) throw new NotFoundError("This profile does not exist.");
  return profile;
}

/** Explicit disclosure for editing or resuming setup, with a fresh owner check at POST time. */
export async function revealOwnedProfileForEditing(actor: ActorContext, rawId: string) {
  requirePermission(actor, "identifier:reveal", { ownerUserId: actor.userId });
  const profile = await prisma.userProfile.findFirst({
    where: { id: parseWithSchema(entityIdSchema, rawId), ...editableProfile(actor) },
    select: {
      id: true,
      displayName: true,
      countryCode: true,
      region: true,
      residencyConfirmed: true,
      legalNameEnc: true,
      contactEmailEnc: true,
    },
  });
  if (!profile) throw new NotFoundError("This profile does not exist.");
  await recordAuditOrThrow({
    actor,
    action: "profile.revealed",
    resourceType: "profile",
    resourceId: profile.id,
  });
  const read = (column: "legalNameEnc" | "contactEmailEnc") =>
    profile[column]
      ? decryptField(profile[column], {
          table: "UserProfile",
          column,
          recordId: profile.id,
        })
      : "";
  return {
    id: profile.id,
    displayName: profile.displayName,
    countryCode: profile.countryCode,
    region: profile.region,
    residencyConfirmed: profile.residencyConfirmed,
    legalName: read("legalNameEnc"),
    contactEmail: read("contactEmailEnc"),
  };
}

export async function revealOwnedIdentifier(actor: ActorContext, identifierId: string) {
  const id = parseWithSchema(entityIdSchema, identifierId);
  const available = {
    id,
    deletedAt: null,
    profile: {
      deletedAt: null,
      owner: { status: "ACTIVE" as const, deletionRequestedAt: null },
    },
  };
  const ref = await prisma.profileIdentifier.findFirst({
    where: available,
    select: { id: true, profile: { select: { ownerUserId: true } } },
  });
  if (!ref) throw new NotFoundError("This identifier does not exist.");
  requirePermission(actor, "identifier:reveal", {
    ownerUserId: ref.profile.ownerUserId,
  });
  const identifier = await prisma.profileIdentifier.findFirst({
    where: {
      ...available,
      profile: { ...available.profile, ownerUserId: ref.profile.ownerUserId },
    },
    select: {
      id: true,
      profileId: true,
      isPrimary: true,
      type: true,
      valueEnc: true,
      label: true,
    },
  });
  if (!identifier) throw new NotFoundError("This identifier does not exist.");
  await recordAuditOrThrow({
    actor,
    action: "identifier.revealed",
    resourceType: "identifier",
    resourceId: identifier.id,
  });
  const value = decryptField(identifier.valueEnc, {
    table: "ProfileIdentifier",
    column: "valueEnc",
    recordId: identifier.id,
  });
  return {
    id: identifier.id,
    profileId: identifier.profileId,
    isPrimary: identifier.isPrimary,
    type: identifier.type,
    value,
    label: identifier.label,
  };
}

export async function softDeleteIdentifier(actor: ActorContext, identifierId: string) {
  const identifier = await prisma.profileIdentifier.findFirst({
    where: { id: identifierId, deletedAt: null },
    include: { profile: true },
  });
  if (!identifier) {
    throw new NotFoundError("This identifier does not exist.");
  }
  requirePermission(actor, "identifier:write", {
    ownerUserId: identifier.profile.ownerUserId,
  });
  await eraseProfileContent(actor, identifier.profileId, identifierId);
  await recordAudit({
    actor,
    action: "identifier.deleted",
    resourceType: "identifier",
    resourceId: identifier.id,
  });
}

export async function softDeleteProfile(actor: ActorContext, profileId: string) {
  const profile = await prisma.userProfile.findFirst({
    where: {
      id: profileId,
      deletedAt: null,
      owner: { status: "ACTIVE", deletionRequestedAt: null, deletedAt: null },
    },
    select: { id: true, ownerUserId: true },
  });
  if (!profile) throw new NotFoundError("This profile does not exist.");
  requirePermission(actor, "profile:delete", { ownerUserId: profile.ownerUserId });
  await eraseProfileContent(actor, profile.id);
  await recordAudit({
    actor,
    action: "profile.deleted",
    resourceType: "profile",
    resourceId: profile.id,
  });
}
