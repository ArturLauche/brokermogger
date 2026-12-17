import type { INITIAL_REQUEST_TYPES } from "./initial";

export type RequestGoal = (typeof INITIAL_REQUEST_TYPES)[number];

export const REQUEST_GOALS = {
  ACCESS: "Ask what data a broker has",
  DELETION: "Ask for deletion",
  SUPPRESSION: "Ask for data suppression",
  OPT_OUT: "Opt out of sale or sharing",
  CORRECTION: "Correct inaccurate information",
  OBJECTION: "Object to processing",
  CONSENT_WITHDRAWAL: "Withdraw consent",
} satisfies Record<RequestGoal, string>;

// Retain only the explicit goal and mode. Never forward a location, contact,
// arbitrary redirect or broker from an unauthenticated availability check.
export function readGoal(raw: unknown) {
  return typeof raw === "string" && Object.hasOwn(REQUEST_GOALS, raw)
    ? (raw as RequestGoal)
    : null;
}

export function goalPath(
  path: "/onboarding" | "/requests/new",
  raw: unknown,
  mode: unknown
) {
  const goal = readGoal(raw);
  if (!goal) return path;
  const query = new URLSearchParams({ type: goal });
  if (mode === "practice") query.set("mode", "practice");
  return `${path}?${query}`;
}
