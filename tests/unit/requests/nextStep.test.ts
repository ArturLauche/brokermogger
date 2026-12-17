import { describe, expect, it } from "vitest";
import { requestNextStep, requestStatusGuidance } from "@/lib/requests/statusGuidance";

const base = {
  status: "WAITING_FOR_BROKER",
  followUpCount: 0,
  uncertain: false,
  held: false,
  manual: false,
  review: false,
  followUp: true,
  awaitingReceipt: false,
} as const;

describe("request next step", () => {
  it("distinguishes an unsubmitted message, a missing receipt and an outstanding reply", () => {
    expect(requestNextStep({ ...base, status: "NEEDS_USER_ACTION", manual: true })).toBe(
      "Ready for you to submit"
    );
    expect(requestNextStep({ ...base, awaitingReceipt: true })).toBe(
      "Waiting for receipt or reply"
    );
    expect(requestNextStep(base)).toBe("Waiting for a reply");
  });
  it("offers a review only after preparation, and never suggests contact on a held send", () => {
    expect(requestNextStep({ ...base, status: "NO_RESPONSE" })).toBe(
      "Ready to follow up"
    );
    expect(requestNextStep({ ...base, status: "NO_RESPONSE", followUp: false })).toBe(
      "Check the response target"
    );
    expect(
      requestNextStep({
        ...base,
        status: "AWAITING_USER_APPROVAL",
        followUpCount: 1,
        review: true,
      })
    ).toBe("Review your follow-up draft");
    expect(requestNextStep({ ...base, status: "APPROVED", held: true })).toBe(
      "Sending stopped"
    );
    expect(requestNextStep({ ...base, status: "CLOSED" })).toBe("No follow-up needed");
    expect(requestNextStep({ ...base, status: "CLOSED", uncertain: true })).toBe(
      "Check the delivery outcome"
    );
  });
  it("does not offer an unavailable follow-up after rejection", () => {
    expect(
      requestStatusGuidance({
        status: "REJECTED",
        isDemoBroker: false,
        sentAt: true,
        manualSubmissionCount: 1,
        followUpCount: 0,
        deadlineBasis: "RECORDED_RECEIPT",
      })
    ).not.toMatch(/follow.up/i);
  });
});
