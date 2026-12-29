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

/** UTC instants at which the local date crosses a calendar boundary. */
function calendarBoundaries(timeZone: string) {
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

  return (utc: number, allowSkipped = false): [number, ...number[]] => {
    // All IANA UTC offsets are shorter than a day. Across this two-day window
    // there is at most one tzdb offset transition. Search offsets, not dates:
    // a local date can appear for just one minute and then disappear again.
    const low = utc - DAY_MS;
    const high = utc + DAY_MS;
    const before = localTime(low) - low;
    const after = localTime(high) - high;
    const firstMidnight = utc - before;
    let crossings: [number, ...number[]] = [firstMidnight];
    if (before !== after) {
      // tzdb transition instants and historical offsets have second precision.
      let left = low / 1000;
      let right = high / 1000;
      while (right - left > 1) {
        const mid = Math.floor((left + right) / 2);
        if (localTime(mid * 1000) - mid * 1000 === before) left = mid;
        else right = mid;
      }
      const transition = right * 1000;
      const secondMidnight = utc - after;
      if (firstMidnight >= transition) {
        // Midnight lies after the change, or falls in a forward gap.
        crossings = [Math.max(transition, secondMidnight)];
      } else if (secondMidnight > transition) {
        crossings = [firstMidnight, transition, secondMidnight];
      }
    }
    if (!allowSkipped && localTime(crossings[0]) >= utc + DAY_MS)
      throw new ValidationError(
        "This calendar date does not exist in the account timezone."
      );
    return crossings;
  };
}

/** Earliest instant in a local day, including missing or repeated midnight offsets. */
export function startOfCalendarDay(day: string, timeZone: string): Date {
  return new Date(calendarBoundaries(timeZone)(utcMidnight(day))[0]);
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

function rangeBoundaries(from: string, to: string, timeZone: string) {
  if (from > to) {
    throw new ValidationError("The start date must be on or before the end date.");
  }
  const boundary = calendarBoundaries(timeZone);
  const start = boundary(utcMidnight(from));
  const lastDay = utcMidnight(to);
  // Both dates the user picked must exist, even if the next midnight was skipped.
  if (from !== to) boundary(lastDay);
  return { start, end: boundary(lastDay + DAY_MS, true) };
}

/** First crossings, as used for point-in-time deadlines. */
export function calendarDateRange(from: string, to: string, timeZone: string) {
  const { start, end } = rangeBoundaries(from, to, timeZone);
  return { rangeStartAt: new Date(start[0]), rangeEndAt: new Date(end[0]) };
}

/** Exact half-open UTC intervals for inclusive local dates; usually just one. */
export function calendarDateIntervals(from: string, to: string, timeZone: string) {
  const { start, end } = rangeBoundaries(from, to, timeZone);
  // Membership toggles each time either boundary is crossed. Pairing those
  // crossings excludes a neighboring day even when midnight is crossed twice.
  const edges = [...start, ...end].sort((a, b) => a - b);
  const intervals: { gte: Date; lt: Date }[] = [];
  for (let i = 0; i < edges.length; i += 2) {
    const low = edges[i]!;
    const high = edges[i + 1]!;
    if (low < high) intervals.push({ gte: new Date(low), lt: new Date(high) });
  }
  return intervals;
}
