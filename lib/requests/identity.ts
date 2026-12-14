import type { UserProfile } from "@prisma/client";
import { AppError } from "@/lib/core/errors";
import { decryptField } from "@/lib/security/crypto";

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
