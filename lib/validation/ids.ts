/**
 * Shared boundary schemas for identifiers that arrive from forms, routes and
 * job payloads. Prisma uses cuid for most rows; some ledgers use UUID.
 */
import { z } from "zod";

/** Cuid or UUID, never an empty or oversized client string. */
export const entityIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid identifier.");

export const optionalEntityIdSchema = z
  .string()
  .trim()
  .max(64)
  .refine((value) => value.length === 0 || /^[A-Za-z0-9_-]+$/.test(value), {
    message: "Invalid identifier.",
  })
  .transform((value) => (value.length === 0 ? null : value));

const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

function isRealIsoDate(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() + 1 === month &&
    check.getUTCDate() === day
  );
}

export const isoDateSchema = z
  .string()
  .trim()
  .min(8)
  .max(40)
  .refine(isRealIsoDate, {
    message: "Enter a valid date.",
  })
  .transform((value) => new Date(value));
