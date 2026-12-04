/**
 * The timestamp of a retirement records whether the version reached its start.
 * Rows retired before their start never took effect. Later retirement still
 * marks a point in the schedule so a withdrawn version cannot revive its predecessor.
 */
export function appliesToLegalRuleSchedule(
  version: { status: string; effectiveFrom: Date; updatedAt: Date },
  now: Date
): boolean {
  if (version.effectiveFrom > now) return false;
  return (
    version.status === "PUBLISHED" ||
    ((version.status === "SUPERSEDED" || version.status === "ARCHIVED") &&
      version.updatedAt >= version.effectiveFrom)
  );
}
