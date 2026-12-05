/**
 * Primary-source public-holiday calendars with declared coverage windows.
 *
 * Every calendar is validated through `holidayCalendarSchema` at load time so
 * out-of-range dates, duplicates, or non-HTTPS sources fail immediately.
 * Sub-national calendars with regional variation (for example German states or
 * UK constituent nations) are deliberately omitted so deadlines stay honest
 * estimates unless an operator configures a specific locality calendar.
 */
import { holidayCalendarSchema, type DeadlinePolicy } from "./deadlines";

export type HolidayCalendar = NonNullable<DeadlinePolicy["calendar"]>;

export const CALENDAR_EXPIRY_WARNING_DAYS = 60;

/**
 * California State Holidays (2026–2027) per California Government Code § 6700
 * and California Secretary of State published schedule.
 * Observed dates are included where a fixed holiday falls on a weekend
 * (e.g., 2026-07-03 observed for Saturday July 4; 2027-07-05 observed for
 * Sunday July 4; 2027-12-24 observed for Saturday December 25).
 */
export const US_CA_STATE_HOLIDAYS_2026_2027: HolidayCalendar =
  holidayCalendarSchema.parse({
    validFrom: "2026-01-01",
    validThrough: "2027-12-31",
    holidays: [
      // 2026
      "2026-01-01", // New Year's Day
      "2026-01-19", // Martin Luther King Jr. Day
      "2026-02-16", // Presidents' Day
      "2026-03-31", // Cesar Chavez Day
      "2026-05-25", // Memorial Day
      "2026-07-03", // Independence Day (observed)
      "2026-09-07", // Labor Day
      "2026-11-11", // Veterans Day
      "2026-11-26", // Thanksgiving Day
      "2026-11-27", // Day after Thanksgiving
      "2026-12-25", // Christmas Day
      // 2027
      "2027-01-01", // New Year's Day
      "2027-01-18", // Martin Luther King Jr. Day
      "2027-02-15", // Presidents' Day
      "2027-03-31", // Cesar Chavez Day
      "2027-05-31", // Memorial Day
      "2027-07-05", // Independence Day (observed)
      "2027-09-06", // Labor Day
      "2027-11-11", // Veterans Day
      "2027-11-25", // Thanksgiving Day
      "2027-11-26", // Day after Thanksgiving
      "2027-12-24", // Christmas Day (observed)
    ],
    nonWorkingWeekdays: [0, 6],
    sourceUrl: "https://www.sos.ca.gov/state-holidays",
    reviewedOn: "2026-12-05",
    verified: true,
  });

/**
 * U.S. Federal Holidays (2026–2027) per U.S. Office of Personnel Management
 * (5 U.S.C. § 6103).
 */
export const US_FEDERAL_HOLIDAYS_2026_2027: HolidayCalendar = holidayCalendarSchema.parse(
  {
    validFrom: "2026-01-01",
    validThrough: "2027-12-31",
    holidays: [
      // 2026
      "2026-01-01", // New Year's Day
      "2026-01-19", // Birthday of Martin Luther King, Jr.
      "2026-02-16", // Washington's Birthday
      "2026-05-25", // Memorial Day
      "2026-06-19", // Juneteenth National Independence Day
      "2026-07-03", // Independence Day (observed)
      "2026-09-07", // Labor Day
      "2026-10-12", // Columbus Day
      "2026-11-11", // Veterans Day
      "2026-11-26", // Thanksgiving Day
      "2026-12-25", // Christmas Day
      // 2027
      "2027-01-01", // New Year's Day
      "2027-01-18", // Birthday of Martin Luther King, Jr.
      "2027-02-15", // Washington's Birthday
      "2027-05-31", // Memorial Day
      "2027-06-18", // Juneteenth National Independence Day (observed)
      "2027-07-05", // Independence Day (observed)
      "2027-09-06", // Labor Day
      "2027-10-11", // Columbus Day
      "2027-11-11", // Veterans Day
      "2027-11-25", // Thanksgiving Day
      "2027-12-24", // Christmas Day (observed)
    ],
    nonWorkingWeekdays: [0, 6],
    sourceUrl: "https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/",
    reviewedOn: "2026-12-05",
    verified: true,
  }
);

export type CalendarCoverageState =
  "missing" | "unverified" | "active" | "expiring_soon" | "expired";

export function calendarCoverageStatus(
  calendar: HolidayCalendar | null | undefined,
  now = new Date()
): {
  state: CalendarCoverageState;
  daysRemaining: number | null;
  label: string;
} {
  if (!calendar) {
    return {
      state: "missing",
      daysRemaining: null,
      label: "No holiday calendar configured",
    };
  }
  if (!calendar.verified) {
    return {
      state: "unverified",
      daysRemaining: null,
      label: "Holiday calendar is unverified",
    };
  }
  const todayUtc = now.toISOString().slice(0, 10);
  const endMs = Date.parse(`${calendar.validThrough}T00:00:00Z`);
  const todayMs = Date.parse(`${todayUtc}T00:00:00Z`);
  const daysRemaining = Math.floor((endMs - todayMs) / 86_400_000);
  if (daysRemaining < 0) {
    return {
      state: "expired",
      daysRemaining,
      label: `Holiday calendar expired on ${calendar.validThrough} · refresh due`,
    };
  }
  if (daysRemaining <= CALENDAR_EXPIRY_WARNING_DAYS) {
    return {
      state: "expiring_soon",
      daysRemaining,
      label: `Holiday calendar ends on ${calendar.validThrough} (${daysRemaining} ${daysRemaining === 1 ? "day" : "days"} left)`,
    };
  }
  return {
    state: "active",
    daysRemaining,
    label: `Holiday calendar covers through ${calendar.validThrough}`,
  };
}
