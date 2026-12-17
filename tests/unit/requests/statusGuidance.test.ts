import { describe, expect, it } from "vitest";

import {
  manualSubmissionRecordedText,
  requestStatusGuidance,
  type StatusGuidanceInput,
} from "@/lib/requests/statusGuidance";

function guidance(overrides: Partial<StatusGuidanceInput>): string {
  return requestStatusGuidance({
    status: "WAITING_FOR_BROKER",
    isDemoBroker: false,
    deadlineBasis: "DISPATCH_ESTIMATE",
    manualSubmissionCount: 0,
    sentAt: true,
    followUpCount: 0,
    ...overrides,
  });
}

describe("evidence-aware request status guidance", () => {
  it("does not tell practice users to wait for a real broker", () => {
    const text = guidance({ isDemoBroker: true, manualSubmissionCount: 1 });
    expect(text).toMatch(/practice/i);
    expect(text).toMatch(/nothing was sent to a real broker/i);
    expect(text).not.toMatch(/wait for a reply/i);
  });

  it("calls a simulated recorded dispatch simulated without claiming more", () => {
    const text = guidance({ deadlineBasis: "SIMULATED_DISPATCH" });
    expect(text).toMatch(/recorded dispatch.*was simulated/i);
    expect(text).not.toMatch(/wait for a reply/i);
    expect(text).not.toMatch(/provider accepted/i);
  });

  it("points at the recorded reply without mistaking it for delivery evidence", () => {
    expect(guidance({ replyToReview: true, manualSubmissionCount: 1 })).toMatch(
      /reply is on file.*status unchanged/i
    );
    expect(guidance({ replyToReview: true, isDemoBroker: true })).toMatch(
      /practice request/i
    );
    expect(
      guidance({ replyToReview: true, deadlineBasis: "SIMULATED_DISPATCH" })
    ).toMatch(/was simulated/i);
    expect(guidance({ replyToReview: true, status: "CLOSED" })).not.toMatch(
      /before following up/i
    );
  });

  it("stays neutral and request-level for mixed evidence", () => {
    // A simulated basis plus a recorded manual submission: the submission
    // count is request-wide (a follow-up may use another channel), so the
    // text must not attribute it to “this message” or override either side.
    const text = guidance({
      deadlineBasis: "SIMULATED_DISPATCH",
      manualSubmissionCount: 1,
    });
    expect(text).toMatch(/you recorded a submission for this request/i);
    expect(text).toMatch(/does not confirm receipt or removal/i);
    expect(text).not.toMatch(/submitting this message/i);
    expect(text).not.toMatch(/provider accepted/i);
  });

  it("does not infer provider acceptance from a recorded receipt alone", () => {
    const text = guidance({ deadlineBasis: "RECORDED_RECEIPT" });
    expect(text).toBe(
      "Waiting for a reply. See the timeline for recorded submissions or delivery reports."
    );
    expect(text).not.toMatch(/provider accepted/i);
  });

  it("uses neutral fallback when provenance is not known", () => {
    const text = guidance({});
    expect(text).toBe(
      "Waiting for a reply. See the timeline for recorded submissions or delivery reports."
    );
    expect(text).not.toMatch(/provider accepted|broker received/i);
  });

  it("scopes draft wording to this message after an earlier send", () => {
    const text = guidance({
      status: "AWAITING_USER_APPROVAL",
      sentAt: true,
      followUpCount: 1,
    });
    expect(text).toMatch(/this exact message/i);
    expect(text).toMatch(/earlier message.*may already have been sent/i);
    expect(text).not.toMatch(/^nothing has been sent/i);
  });

  it("warns that closing does not stop an in-flight dispatch", () => {
    const text = guidance({ status: "CLOSED" });
    expect(text).toMatch(/already started when it was closed/i);
    expect(text).toMatch(/may still be delivered/i);
    expect(text).toMatch(/cannot be recalled/i);
  });

  it("keeps completed wording free of removal guarantees", () => {
    expect(guidance({ status: "COMPLETED", manualSubmissionCount: 1 })).toMatch(
      /does not guarantee/i
    );
    expect(guidance({ status: "COMPLETED" })).toMatch(/completed outcome is recorded/i);
  });
});

describe("manual submission confirmation text", () => {
  it("marks practice submissions as not sent to a real broker", () => {
    expect(manualSubmissionRecordedText(true)).toMatch(/practice/i);
    expect(manualSubmissionRecordedText(true)).toMatch(
      /nothing was sent to a real broker/i
    );
  });

  it("does not confirm receipt or removal for real submissions", () => {
    const text = manualSubmissionRecordedText(false);
    expect(text).toMatch(/not confirmation of receipt or removal/i);
  });
});
