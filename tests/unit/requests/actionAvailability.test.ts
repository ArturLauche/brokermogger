import { describe, expect, it } from "vitest";

import {
  canOfferFollowUp,
  hasCurrentManualApproval,
} from "@/lib/requests/actionAvailability";

describe("request action availability", () => {
  it("offers a manual submission only for an approved current unsubmitted snapshot", () => {
    const snapshot = { id: "snapshot", envelopeHash: "envelope" };
    const request = {
      userId: "owner",
      channel: "WEB_FORM",
      status: "NEEDS_USER_ACTION",
      approvedAt: new Date("2026-09-30"),
      approvalConsentRecordId: "proof",
      currentSnapshotId: snapshot.id,
      approvedSnapshotId: snapshot.id,
      approvedByUserId: "owner",
      approvedEnvelopeHash: snapshot.envelopeHash,
    } as const;

    expect(hasCurrentManualApproval(request, snapshot, false)).toBe(true);
    expect(hasCurrentManualApproval(request, snapshot, true)).toBe(false);
    expect(hasCurrentManualApproval(request, { ...snapshot, id: "new" }, false)).toBe(
      false
    );
    expect(
      hasCurrentManualApproval(
        { ...request, status: "WAITING_FOR_BROKER" },
        snapshot,
        false
      )
    ).toBe(false);
    expect(
      hasCurrentManualApproval({ ...request, channel: "EMAIL" }, snapshot, false)
    ).toBe(false);
    expect(
      hasCurrentManualApproval(
        { ...request, approvalConsentRecordId: null },
        snapshot,
        false
      )
    ).toBe(false);
  });

  it("requires an existing submission, available attempts and a permitted transition", () => {
    const request = {
      status: "NO_RESPONSE",
      sentAt: new Date("2026-09-30"),
      followUpCount: 1,
      templateVersion: null,
    } as const;

    expect(canOfferFollowUp(request, 2, false)).toBe(true);
    expect(canOfferFollowUp(request, 2, true)).toBe(false);
    expect(canOfferFollowUp(request, 1, false)).toBe(false);
    expect(canOfferFollowUp({ ...request, sentAt: null }, 2, false)).toBe(false);
    expect(canOfferFollowUp({ ...request, status: "COMPLETED" }, 2, false)).toBe(false);
    expect(
      canOfferFollowUp(
        {
          ...request,
          templateVersion: { template: { requestType: "FINAL_REMINDER" } },
        },
        2,
        false
      )
    ).toBe(false);
  });
});
