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
    hasConfirmedResponse: false,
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

  it("does not tell simulated-email users to wait for a real broker", () => {
    const text = guidance({ deadlineBasis: "SIMULATED_DISPATCH" });
    expect(text).toMatch(/simulated/i);
    expect(text).toMatch(/nothing was sent to a real broker/i);
    expect(text).not.toMatch(/wait for a reply/i);
  });

  it("lets earlier real manual evidence win over a simulated basis", () => {
    const text = guidance({
      deadlineBasis: "SIMULATED_DISPATCH",
      manualSubmissionCount: 1,
    });
    expect(text).toMatch(/you recorded submitting/i);
    expect(text).not.toMatch(/simulated email only/i);
  });

  it("describes a recorded manual submission without claiming receipt", () => {
    const text = guidance({ manualSubmissionCount: 1 });
    expect(text).toMatch(/you recorded submitting this message yourself/i);
    expect(text).toMatch(/not confirmation that the broker received it/i);
  });

  it("describes provider acceptance without claiming broker receipt", () => {
    const text = guidance({});
    // No manual/receipt evidence on file: wording stays neutral.
    expect(text).toMatch(/not proof that a real broker was contacted/i);

    const receiptText = guidance({ deadlineBasis: "RECORDED_RECEIPT" });
    expect(receiptText).toMatch(/provider accepted/i);
    expect(receiptText).toMatch(/does not prove the broker received/i);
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
    const text = guidance({
      status: "COMPLETED",
      manualSubmissionCount: 1,
    });
    expect(text).toMatch(/does not guarantee/i);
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
