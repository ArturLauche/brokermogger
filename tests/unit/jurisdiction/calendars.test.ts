import { describe, expect, it } from "vitest";
import {
  calendarCoverageStatus,
  US_CA_STATE_HOLIDAYS_2026,
  US_FEDERAL_HOLIDAYS_2026_2027,
} from "@/lib/jurisdiction/calendars";
import { holidayCalendarSchema, responseTarget } from "@/lib/jurisdiction/deadlines";
import { calendarCoverageReview } from "@/lib/catalogue/reviewAge";
import { CCPA_OPT_OUT_POLICY } from "@/prisma/seeds/data/deadline-policies";

describe("public-holiday calendars", () => {
  it("keeps the sourced California closure schedule separate from the live response policy", () => {
    const calendar = holidayCalendarSchema.parse(US_CA_STATE_HOLIDAYS_2026);
    expect(calendar.validThrough).toBe("2026-12-31");
    expect(calendar.verified).toBe(false);
    expect(calendar.holidays).toContain("2026-07-04");
    expect(calendar.holidays).not.toContain("2026-07-03");
    expect(CCPA_OPT_OUT_POLICY.calendar).toBeNull();
    const target = responseTarget({
      policy: CCPA_OPT_OUT_POLICY,
      receiptOn: "2026-06-15",
      timeZone: "America/Los_Angeles",
    });
    expect(target.deadlineOn?.toISOString().slice(0, 10)).toBe("2026-07-06");
    expect(target.deadlineIsEstimate).toBe(true);
    expect(target.deadlineNote).toContain("Public-holiday coverage is unverified");
  });

  it("skips a verified observed federal holiday, with estimates outside coverage", () => {
    const calendar = holidayCalendarSchema.parse(US_FEDERAL_HOLIDAYS_2026_2027);
    const policy = { ...CCPA_OPT_OUT_POLICY, period: 1, calendar };
    const target = (receiptOn: string) =>
      responseTarget({ policy, receiptOn, timeZone: "UTC" });
    const acrossJuly = target("2026-07-02");
    expect(acrossJuly.deadlineOn?.toISOString().slice(0, 10)).toBe("2026-07-06");
    expect(acrossJuly.deadlineIsEstimate).toBe(false);
    expect(target("2025-12-30").deadlineIsEstimate).toBe(true);
    expect(target("2027-12-31").deadlineIsEstimate).toBe(true);

    const boundaryPolicy = {
      ...policy,
      calendar: {
        ...calendar,
        validFrom: "2026-01-05",
        validThrough: "2026-01-09",
        holidays: ["2026-01-05"],
        reviewedOn: "2026-01-05",
        sourceUrl: "https://example.invalid/calendar",
      },
    };
    const boundaries = [
      { receipt: "2026-01-01", due: "2026-01-02", estimated: true },
      { receipt: "2026-01-04", due: "2026-01-06", estimated: false },
      { receipt: "2026-01-08", due: "2026-01-09", estimated: false },
      { receipt: "2026-01-09", due: "2026-01-12", estimated: true },
    ];
    for (const { receipt, due, estimated } of boundaries) {
      expect(
        responseTarget({ policy: boundaryPolicy, receiptOn: receipt, timeZone: "UTC" }),
        receipt
      ).toMatchObject({
        deadlineOn: new Date(`${due}T00:00:00Z`),
        deadlineIsEstimate: estimated,
      });
    }
  });

  it("reports active, expiring, expired, missing, and unverified coverage", () => {
    const calendar = US_FEDERAL_HOLIDAYS_2026_2027;
    expect(calendarCoverageStatus(calendar, new Date("2026-06-01T00:00:00Z")).state).toBe(
      "active"
    );
    expect(
      calendarCoverageStatus(calendar, new Date("2027-11-15T00:00:00Z"))
    ).toMatchObject({
      state: "expiring_soon",
      daysRemaining: 46,
    });
    expect(calendarCoverageStatus(calendar, new Date("2028-01-02T00:00:00Z")).state).toBe(
      "expired"
    );
    expect(calendarCoverageStatus(null).state).toBe("missing");
    expect(calendarCoverageStatus(US_CA_STATE_HOLIDAYS_2026).state).toBe("unverified");
    expect(calendarCoverageReview({ policy: CCPA_OPT_OUT_POLICY }).state).toBe("missing");
  });
});
