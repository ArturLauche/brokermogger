import type { HouseholdConsent, HouseholdMember, UserProfile } from "@prisma/client";
import { AppError, isAppError } from "@/lib/core/errors";
import { profileIdentityDigest, type ProfileIdentity } from "@/lib/requests/envelope";
import { assertConsentAllowsRequests } from "./status";

type Profile = Pick<UserProfile, "id" | "ownerUserId" | "kind" | "deletedAt">;
type Member = Pick<HouseholdMember, "profileId" | "ownerUserId" | "deletedAt">;
type Invitation = Pick<HouseholdConsent, "profileId" | "requestedByUserId">;

/** Check the same adult and inviting account both at verification and on every use. */
export function matchesHouseholdInvitation(
  profile: Profile,
  member: Member,
  invitation: Invitation
) {
  return (
    !profile.deletedAt &&
    !member.deletedAt &&
    profile.kind === "HOUSEHOLD_ADULT" &&
    profile.id === invitation.profileId &&
    member.profileId === invitation.profileId &&
    profile.ownerUserId === invitation.requestedByUserId &&
    member.ownerUserId === invitation.requestedByUserId
  );
}

type CurrentGrant = Invitation &
  Pick<HouseholdConsent, "id" | "status" | "verifiedAt" | "revokedAt" | "scope">;
type CurrentMember = Member &
  Pick<HouseholdMember, "status" | "revokedAt"> & { consents: CurrentGrant[] };
type ConsentProfile = Profile &
  ProfileIdentity &
  Pick<UserProfile, "consentStatus" | "onboardingCompletedAt"> & {
    householdMember: CurrentMember | null;
  };

export function assertCurrentProfileConsent(profile: ConsentProfile) {
  if (profile.kind === "SELF" && !profile.onboardingCompletedAt)
    throw new AppError({
      code: "CONSENT_REQUIRED",
      message:
        "Finish profile setup and confirm your details before preparing or submitting requests.",
    });
  if (profile.consentStatus === "PENDING_CONSENT")
    assertConsentAllowsRequests({
      profileId: profile.id,
      kind: profile.kind,
      consentStatus: profile.consentStatus,
      consentVerifiedAt: null,
    });
  const member = profile.householdMember;
  const consent = member?.consents[0];
  const bound =
    consent?.scope &&
    typeof consent.scope === "object" &&
    "profileDigest" in consent.scope &&
    consent.scope.profileDigest === profileIdentityDigest(profile);
  if (
    profile.kind !== "SELF" &&
    (member?.status !== "ACTIVE" ||
      member.revokedAt ||
      consent?.status !== "VERIFIED" ||
      !matchesHouseholdInvitation(profile, member, consent) ||
      consent.revokedAt ||
      !bound)
  )
    throw new AppError({
      code: "CONSENT_INVALID",
      message:
        "Household consent is no longer valid for these profile details. A new invitation is required.",
    });
  assertConsentAllowsRequests({
    profileId: profile.id,
    kind: profile.kind,
    consentStatus: profile.consentStatus,
    consentVerifiedAt:
      profile.kind === "SELF" ? new Date() : (consent?.verifiedAt ?? null),
  });
  return profile.kind === "SELF" ? undefined : consent;
}

/** A revoked profile is expected when a queued notification is picked up late. */
export function hasCurrentProfileConsent(profile: ConsentProfile) {
  try {
    assertCurrentProfileConsent(profile);
    return true;
  } catch (error) {
    if (isAppError(error) && ["CONSENT_INVALID", "CONSENT_REQUIRED"].includes(error.code))
      return false;
    throw error;
  }
}
