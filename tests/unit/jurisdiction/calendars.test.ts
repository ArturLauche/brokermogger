import { describe, expect, it } from "vitest";
import {
  calendarCoverageStatus,
  US_CA_STATE_HOLIDAYS_2026_2027,
  US_FEDERAL_HOLIDAYS_2026_2027,
} from "@/lib/jurisdiction/calendars";
import { holidayCalendarSchema, responseTarget } from "@/lib/jurisdiction/deadlines";
import { calendarCoverageReview } from "@/lib/catalogue/reviewAge";
import { CCPA_OPT_OUT_POLICY } from "@/prisma/seeds/data/deadline-policies";

describe("verified public-holiday calendars", () => {
  it("validates all shipped calendars against holidayCalendarSchema", () => {
    expect(() =>
      holidayCalendarSchema.parse(US_CA_STATE_HOLIDAYS_2026_2027)
    ).not.toThrow();
    expect(() =>
      holidayCalendarSchema.parse(US_FEDERAL_HOLIDAYS_2026_2027)
    ).not.toThrow();
    expect(US_CA_STATE_HOLIDAYS_2026_2027.verified).toBe(true);
    expect(US_FEDERAL_HOLIDAYS_2026_2027.verified).toBe(true);
  });

  it("skips California state holidays for CCPA opt-out and marks recorded receipt as non-estimated within coverage", () => {
    // 2026-11-10 (Tue) + 15 CA business days:
    // Skips 2026-11-11 (Veterans Day), 2026-11-26 (Thanksgiving), 2026-11-27 (Day after Thanksgiving)
    // Working days: Nov 12,13,16,17,18,19,20,23,24,25,30, Dec 1,2,3,4 -> 2026-12-04
    const target = responseTarget({
      policy: CCPA_OPT_OUT_POLICY,
      receiptOn: "2026-11-10",
      timeZone: "America/Los_Angeles",
    });

    expect(target.deadlineOn?.toISOString().slice(0, 10)).toBe("2026-12-04");
    expect(target.deadlineIsEstimate).toBe(false);
    expect(target.deadlineNote).not.toContain("Public-holiday coverage is unverified");
  });

  it("reverts to an estimated target when calculation crosses past declared calendar coverage", () => {
    const target = responseTarget({
      policy: CCPA_OPT_OUT_POLICY,
      receiptOn: "2027-12-20",
      timeZone: "America/Los_Angeles",
    });

    expect(target.deadlineIsEstimate).toBe(true);
    expect(target.deadlineNote).toContain(
      "Public-holiday coverage is unverified or incomplete"
    );
  });

  it("reports active, expiring_soon, expired, and missing calendar coverage states", () => {
    expect(
      calendarCoverageStatus(
        US_CA_STATE_HOLIDAYS_2026_2027,
        new Date("2026-06-01T00:00:00Z")
      ).state
    ).toBe("active");

    expect(
      calendarCoverageStatus(
        US_CA_STATE_HOLIDAYS_2026_2027,
        new Date("2027-11-15T00:00:00Z")
      )
    ).toMatchObject({ state: "expiring_soon", daysRemaining: 46 });

    expect(
      calendarCoverageStatus(
        US_CA_STATE_HOLIDAYS_2026_2027,
        new Date("2028-01-02T00:00:00Z")
      ).state
    ).toBe("expired");

    expect(calendarCoverageStatus(null).state).toBe("missing");
    expect(
      calendarCoverageReview(
        { policy: CCPA_OPT_OUT_POLICY },
        new Date("2027-11-15T00:00:00Z")
      ).state
    ).toBe("expiring_soon");
  });
});
