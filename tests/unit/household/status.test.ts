import { describe, expect, it } from "vitest";

import { resolveHouseholdInvitationState } from "@/lib/household/status";

describe("resolveHouseholdInvitationState", () => {
  it("maps bound verified consent as active permission even after 7 days", () => {
    const state = resolveHouseholdInvitationState({
      bound: true,
      invitationExpired: true,
      consentStatus: "VERIFIED",
    });
    expect(state).toMatchObject({
      kind: "VERIFIED",
      label: "Permission granted",
      tone: "success",
      verified: true,
    });
  });

  it("maps bound revoked consent as withdrawn with danger tone (never pending or expired)", () => {
    const state = resolveHouseholdInvitationState({
      bound: true,
      invitationExpired: true,
      consentStatus: "REVOKED",
    });
    expect(state).toMatchObject({
      kind: "REVOKED",
      label: "Permission withdrawn",
      tone: "danger",
      verified: false,
    });
  });

  it("maps bound declined consent as declined with danger tone", () => {
    const state = resolveHouseholdInvitationState({
      bound: true,
      invitationExpired: false,
      consentStatus: "DECLINED",
    });
    expect(state).toMatchObject({
      kind: "DECLINED",
      label: "Invitation declined",
      tone: "danger",
      verified: false,
    });
  });

  it("maps EXPIRED and elapsed PENDING invitations as expired (never active pending)", () => {
    const explicit = resolveHouseholdInvitationState({
      bound: true,
      invitationExpired: false,
      consentStatus: "EXPIRED",
    });
    const elapsed = resolveHouseholdInvitationState({
      bound: true,
      invitationExpired: true,
      consentStatus: "PENDING",
    });
    for (const state of [explicit, elapsed]) {
      expect(state).toMatchObject({
        kind: "EXPIRED",
        label: "Invitation expired",
        tone: "neutral",
        verified: false,
      });
    }
  });

  it("maps active bound PENDING consent as waiting for consent", () => {
    const state = resolveHouseholdInvitationState({
      bound: true,
      invitationExpired: false,
      consentStatus: "PENDING",
    });
    expect(state).toMatchObject({
      kind: "PENDING",
      label: "Waiting for consent",
      tone: "warning",
      verified: false,
    });
  });

  it("requires a new invitation when profile identity digest changed, even if prior consent was verified", () => {
    const state = resolveHouseholdInvitationState({
      bound: false,
      invitationExpired: false,
      consentStatus: "VERIFIED",
    });
    expect(state).toMatchObject({
      kind: "IDENTITY_CHANGED",
      label: "New invitation required",
      tone: "warning",
      verified: false,
    });
  });

  it("requires a new invitation when no consent record exists yet", () => {
    const state = resolveHouseholdInvitationState({
      bound: false,
      invitationExpired: false,
      consentStatus: undefined,
    });
    expect(state).toMatchObject({
      kind: "NEW_INVITATION_REQUIRED",
      label: "New invitation required",
      tone: "warning",
      verified: false,
    });
  });
});
