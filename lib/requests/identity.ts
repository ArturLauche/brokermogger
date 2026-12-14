import type { Prisma, UserProfile } from "@prisma/client";
import { AppError } from "@/lib/core/errors";
import {
  blindIndex,
  canonicalJson,
  decryptField,
  sha256Hex,
} from "@/lib/security/crypto";
import { identifierValue } from "./postalReply";

type Identity = Pick<UserProfile, "legalNameBi" | "contactEmailBi">;

export function hasRequestIdentity(profile: Identity) {
  return !!profile.legalNameBi && !!profile.contactEmailBi;
}

/** The workspace label is private and can survive erasure of the primary name. */
export function readRequestIdentity(
  profile: Identity & Pick<UserProfile, "id" | "legalNameEnc" | "contactEmailEnc">
) {
  if (!hasRequestIdentity(profile) || !profile.legalNameEnc || !profile.contactEmailEnc)
    throw new AppError({
      code: "VALIDATION_FAILED",
      message:
        "Add a full name and contact email to this profile before preparing a request.",
    });
  const context = { table: "UserProfile", recordId: profile.id };
  return {
    legalName: decryptField(profile.legalNameEnc, { ...context, column: "legalNameEnc" }),
    contactEmail: decryptField(profile.contactEmailEnc, {
      ...context,
      column: "contactEmailEnc",
    }),
  };
}

type ReviewedProfile = Parameters<typeof readRequestIdentity>[0];
type ReviewedIdentifier = Parameters<typeof identifierValue>[0];

/**
 * Search keys deliberately ignore some differences that matter in a letter.
 * Hash the exact plaintext first so blind-index normalization cannot lose them.
 * Ignore private labels, database order and randomized encryption nonces.
 */
export function reviewedInputDigest(
  profile: ReviewedProfile,
  identifiers: readonly ReviewedIdentifier[]
) {
  const values = identifiers
    .map((row) => [row.id, row.type, identifierValue(row)] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  const exact = canonicalJson({
    profileId: profile.id,
    ...readRequestIdentity(profile),
    values,
  });
  return blindIndex(sha256Hex(exact), "request:reviewed-inputs");
}

/** Pre-upgrade seals retain their existing envelope checks. New seals always carry this field. */
export function assertReviewedInputsCurrent(
  variables: Prisma.JsonValue,
  profile: ReviewedProfile,
  identifiers: readonly ReviewedIdentifier[]
) {
  if (
    variables &&
    typeof variables === "object" &&
    !Array.isArray(variables) &&
    "reviewedInputDigest" in variables &&
    variables.reviewedInputDigest !== reviewedInputDigest(profile, identifiers)
  )
    throw new AppError({
      code: "CONFLICT",
      message:
        "Profile or matching details changed. Regenerate the draft and review it again.",
    });
}
