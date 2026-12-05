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

/** Select from rows ordered by effective time and version number, newest first per rule. */
export function selectEffectiveLegalRuleVersions<
  T extends {
    legalRuleId: string;
    status: string;
    effectiveFrom: Date;
    effectiveUntil: Date | null;
    updatedAt: Date;
  },
>(versions: readonly T[], now = new Date()): T[] {
  const seen = new Set<string>();
  return versions.filter((version) => {
    if (seen.has(version.legalRuleId) || !appliesToLegalRuleSchedule(version, now))
      return false;
    seen.add(version.legalRuleId);
    // An expired/withdrawn replacement must not silently revive its predecessor.
    return (
      version.status === "PUBLISHED" &&
      (!version.effectiveUntil || version.effectiveUntil > now)
    );
  });
}
