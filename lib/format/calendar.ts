import { z } from "zod";
import { ValidationError } from "@/lib/core/errors";

const DAY_MS = 86_400_000;

export const calendarDateSchema = z.iso
  .date()
  .refine(
    (value) => value >= "1000-01-01" && value <= "9998-12-31",
    "Enter a date between the years 1000 and 9998."
  );

function utcMidnight(day: string) {
  if (!calendarDateSchema.safeParse(day).success)
    throw new ValidationError("Enter a valid calendar date.");
  return Date.parse(`${day}T00:00:00Z`);
}

/** Compare the local wall clock to a date expressed at midnight on the UTC calendar. */
function dayBoundary(utc: number, timeZone: string, allowSkipped: boolean) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hourCycle: "h23",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  const localTime = (instant: number) => {
    const parts = formatter.formatToParts(instant);
    const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
    return Date.UTC(
      part("year"),
      part("month") - 1,
      part("day"),
      part("hour"),
      part("minute"),
      part("second")
    );
  };

  // Try the earlier offset first. A rollback just after midnight can briefly
  // return to yesterday, so a binary search alone may find the second midnight.
  const before = utc - DAY_MS;
  const midnight = utc + (before - localTime(before));
  if (localTime(midnight) === utc) return new Date(midnight);

  // A changed offset or a gap at midnight needs the first representable instant.
  let low = utc - 2 * DAY_MS;
  let high = utc + 2 * DAY_MS;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (localTime(middle) < utc) low = middle + 1;
    else high = middle;
  }
  if (!allowSkipped && localTime(low) >= utc + DAY_MS)
    throw new ValidationError(
      "This calendar date does not exist in the account timezone."
    );
  return new Date(low);
}

/** Earliest instant in a local day, including missing or repeated midnight offsets. */
export function startOfCalendarDay(day: string, timeZone: string): Date {
  return dayBoundary(utcMidnight(day), timeZone, false);
}

export function addCalendarDays(day: string, amount: number): string {
  if (!calendarDateSchema.safeParse(day).success || !Number.isSafeInteger(amount))
    throw new ValidationError("Enter a valid calendar date and whole-day interval.");
  const value = new Date(`${day}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  const result = Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 10) : "";
  if (!calendarDateSchema.safeParse(result).success)
    throw new ValidationError(
      "The calculated date is outside the supported calendar range."
    );
  return result;
}

/** Inclusive dates become a half-open interval of real instants, not fixed 24-hour days. */
export function calendarDateRange(from: string, to: string, timeZone: string) {
  if (from > to) {
    throw new ValidationError("The start date must be on or before the end date.");
  }
  const rangeStartAt = startOfCalendarDay(from, timeZone);
  const lastDay = utcMidnight(to);
  // Both dates the user picked must exist, even if the next midnight was skipped.
  if (from !== to) dayBoundary(lastDay, timeZone, false);
  return {
    rangeStartAt,
    // Only the exclusive boundary may skip a missing day or reach year 9999.
    rangeEndAt: dayBoundary(lastDay + DAY_MS, timeZone, true),
  };
}
