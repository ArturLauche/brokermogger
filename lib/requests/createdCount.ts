/**
 * Parses the plain draft count carried back to the requests list after a
 * workflow run. Only a strict decimal count is accepted: values such as
 * `1e1`, `0x10`, signed or padded numbers are treated as absent instead of
 * being interpreted (or echoed) as a count.
 */
export function parseCreatedCount(raw: string | undefined): number | null {
  if (raw === undefined || !/^[0-9]+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}
