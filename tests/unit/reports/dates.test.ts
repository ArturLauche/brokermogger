import { describe, expect, it } from "vitest";
import {
  reportDateRange,
  reportInputSchema,
  startOfCalendarDay,
} from "@/lib/reports/validation";
import { randomUUID } from "node:crypto";
import { addCalendarDays, calendarDateIntervals } from "@/lib/format/calendar";
import { ValidationError } from "@/lib/core/errors";

describe("account-local report calendar dates", () => {
  it("compares padded calendar years at the lower boundary and chooses the first repeated midnight", () => {
    expect(startOfCalendarDay("1000-01-01", "UTC").toISOString()).toBe(
      "1000-01-01T00:00:00.000Z"
    );
    expect(startOfCalendarDay("2020-11-01", "America/Havana").toISOString()).toBe(
      "2020-11-01T04:00:00.000Z"
    );
    // Newfoundland turned the clock back at 00:01, crossing into the previous day.
    expect(startOfCalendarDay("2010-11-07", "America/St_Johns").toISOString()).toBe(
      "2010-11-07T02:30:00.000Z"
    );
    expect(startOfCalendarDay("1988-10-30", "America/St_Johns").toISOString()).toBe(
      "1988-10-30T01:30:00.000Z"
    );
  });
  it("selects both pieces of adjacent dates when the clock crosses back into yesterday", () => {
    const zone = "America/St_Johns";
    const windows = (from: string, to = from) =>
      calendarDateIntervals(from, to, zone).map(({ gte, lt }) => [
        gte.toISOString(),
        lt.toISOString(),
      ]);
    expect(windows("2010-11-06")).toEqual([
      ["2010-11-06T02:30:00.000Z", "2010-11-07T02:30:00.000Z"],
      ["2010-11-07T02:31:00.000Z", "2010-11-07T03:30:00.000Z"],
    ]);
    expect(windows("2010-11-07")).toEqual([
      ["2010-11-07T02:30:00.000Z", "2010-11-07T02:31:00.000Z"],
      ["2010-11-07T03:30:00.000Z", "2010-11-08T03:30:00.000Z"],
    ]);
    expect(windows("2010-11-06", "2010-11-07")).toEqual([
      ["2010-11-06T02:30:00.000Z", "2010-11-08T03:30:00.000Z"],
    ]);
    expect(
      reportDateRange("2010-11-06", "2010-11-06", zone).rangeEndAt.toISOString()
    ).toBe("2010-11-07T03:30:00.000Z");
  });

  it("includes the entire final day and handles 23- and 25-hour days", () => {
    const spring = reportDateRange("2026-03-29", "2026-03-29", "Europe/Berlin");
    expect(spring.rangeStartAt.toISOString()).toBe("2026-03-28T23:00:00.000Z");
    expect(spring.rangeEndAt.toISOString()).toBe("2026-03-29T22:00:00.000Z");
    const fall = reportDateRange("2026-11-01", "2026-11-01", "America/New_York");
    expect(fall.rangeEndAt.getTime() - fall.rangeStartAt.getTime()).toBe(25 * 3_600_000);
    expect(startOfCalendarDay("2026-01-01", "Asia/Kathmandu").toISOString()).toBe(
      "2025-12-31T18:15:00.000Z"
    );
  });
  it("does not invent a historically skipped calendar day", () => {
    expect(() => startOfCalendarDay("2011-12-30", "Pacific/Apia")).toThrow(
      /does not exist/
    );
    expect(() => reportDateRange("2011-12-29", "2011-12-30", "Pacific/Apia")).toThrow(
      /does not exist/
    );
    const range = reportDateRange("2011-12-29", "2011-12-29", "Pacific/Apia");
    expect(range.rangeEndAt.toISOString()).toBe("2011-12-30T10:00:00.000Z");
    const spanning = reportDateRange("2011-12-29", "2011-12-31", "Pacific/Apia");
    expect(spanning.rangeEndAt.toISOString()).toBe("2011-12-31T10:00:00.000Z");
  });
  it("allows an exclusive cutoff just beyond the last supported input date", () => {
    const range = reportDateRange("9998-12-31", "9998-12-31", "UTC");
    expect(range.rangeEndAt.toISOString()).toBe("9999-01-01T00:00:00.000Z");
    expect(() => startOfCalendarDay("9999-01-01", "UTC")).toThrow(ValidationError);
    expect(() => addCalendarDays("9998-12-31", 1)).toThrow(ValidationError);
    expect(() => addCalendarDays("2026-03-29", Number.MAX_SAFE_INTEGER)).toThrow(
      ValidationError
    );
  });

  it("uses the first real instant when a local midnight is skipped", () => {
    expect(startOfCalendarDay("2018-11-04", "America/Sao_Paulo").toISOString()).toBe(
      "2018-11-04T03:00:00.000Z"
    );
  });
  it("rejects timestamps, invalid dates and ranges beyond 24 calendar months", () => {
    const input = {
      profileId: null,
      dateFrom: "2024-02-29",
      dateTo: "2026-02-28",
      format: "JSON",
      submissionKey: randomUUID(),
    };
    expect(reportInputSchema.safeParse(input).success).toBe(true);
    for (const dateTo of [
      "2026-03-01",
      "2026-02-30",
      "2026-01-01T12:00:00Z",
      "2023-01-01",
    ])
      expect(reportInputSchema.safeParse({ ...input, dateTo }).success).toBe(false);
  });

  it("rejects inverted calendar ranges directly in reportDateRange", () => {
    expect(() => reportDateRange("2026-05-10", "2026-05-01", "UTC")).toThrow(
      /on or before the end date/
    );
  });
});
