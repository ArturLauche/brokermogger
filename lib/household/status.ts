import type { HouseholdConsentStatus } from "@prisma/client";

export type HouseholdInvitationUiState =
  | "VERIFIED"
  | "PENDING"
  | "EXPIRED"
  | "REVOKED"
  | "DECLINED"
  | "IDENTITY_CHANGED"
  | "NEW_INVITATION_REQUIRED";

export type HouseholdInvitationTone = "success" | "warning" | "danger" | "neutral";

export interface HouseholdInvitationDisplay {
  kind: HouseholdInvitationUiState;
  label: string;
  tone: HouseholdInvitationTone;
  description: string;
  verified: boolean;
}

/**
 * Single exhaustive mapping from a household member's consent binding,
 * invitation expiry and consent status to UI label, semantic tone, explanation
 * and whether permission is currently active.
 */
export function resolveHouseholdInvitationState(input: {
  bound: boolean;
  invitationExpired: boolean;
  consentStatus: HouseholdConsentStatus | undefined;
}): HouseholdInvitationDisplay {
  if (!input.consentStatus) {
    return {
      kind: "NEW_INVITATION_REQUIRED",
      label: "New invitation required",
      tone: "warning",
      description:
        "Send a consent invitation before preparing requests for this profile.",
      verified: false,
    };
  }

  if (!input.bound) {
    return {
      kind: "IDENTITY_CHANGED",
      label: "New invitation required",
      tone: "warning",
      description:
        "Profile details changed since the last invitation. Send a new invitation to confirm permission.",
      verified: false,
    };
  }

  switch (input.consentStatus) {
    case "VERIFIED":
      return {
        kind: "VERIFIED",
        label: "Permission granted",
        tone: "success",
        description: "Explicit permission is active for this profile.",
        verified: true,
      };
    case "REVOKED":
      return {
        kind: "REVOKED",
        label: "Permission withdrawn",
        tone: "danger",
        description:
          "Permission was withdrawn. Send a new invitation only if this adult asks you to manage requests again.",
        verified: false,
      };
    case "DECLINED":
      return {
        kind: "DECLINED",
        label: "Invitation declined",
        tone: "danger",
        description:
          "This invitation was declined. No requests can be prepared without a new accepted invitation.",
        verified: false,
      };
    case "EXPIRED":
      return {
        kind: "EXPIRED",
        label: "Invitation expired",
        tone: "neutral",
        description:
          "The seven-day invitation window ended. Send a new invitation to request permission.",
        verified: false,
      };
    case "PENDING":
      if (input.invitationExpired) {
        return {
          kind: "EXPIRED",
          label: "Invitation expired",
          tone: "neutral",
          description:
            "The seven-day invitation window ended. Send a new invitation to request permission.",
          verified: false,
        };
      }
      return {
        kind: "PENDING",
        label: "Waiting for consent",
        tone: "warning",
        description: "Waiting for this adult to respond using their invitation link.",
        verified: false,
      };
    default: {
      const exhaustive: never = input.consentStatus;
      throw new Error(`Unhandled household consent status: ${String(exhaustive)}`);
    }
  }
}
