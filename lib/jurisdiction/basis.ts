/**
 * Shared classification of the legal basis behind a jurisdiction's rules.
 *
 * The public availability check (app/availability/actions.ts) and the catalogue
 * coverage report (lib/catalogue/coverageReport.ts) must never disagree about
 * whether a jurisdiction's currently effective published rules are statutory or
 * voluntary. Both used to derive that answer independently — a jurisdiction
 * code check in the action and a duplicated name-substring heuristic in the
 * report — which is how the future-US states (US-AL/LA/OK) were mislabelled as
 * statutory: their only effective published rules are the voluntary pack while
 * the statutory pack is still a draft. Every name-substring signal lives in
 * this one module; call sites only adapt their data shape.
 *
 * THE SIGNAL, AND ITS LIMITS (read before changing anything here)
 *
 * A rule version counts as voluntary when its own recorded fields explicitly
 * describe a request under the recipient's own policy rather than a statute:
 *   1. the rule key matches /voluntary/i, or
 *   2. the law name matches /voluntary/i, or
 *   3. the legal basis text matches /voluntary/i, or
 *   4. the legal basis text carries an explicit no-statutory-right disclaimer
 *      ("does not rely on a statutory right", "without asserting a statutory
 *      right", ...).
 *
 * Limits, documented deliberately:
 *   - The data model has no explicit statutory/voluntary flag, so this is a
 *     self-description signal. A voluntary rule that carries no marker in
 *     key/lawName/legalBasisText would be misclassified as statutory, which
 *     would over-state rights. Operators must therefore label voluntary rules
 *     explicitly; every shipped voluntary seed does (key and lawName).
 *   - The deadline policy (deadlineDays null plus policy unit "NONE") is NOT a
 *     signal. Shipped statutory rules — CH FADP, ZA POPIA, JP APPI, CA PIPEDA
 *     correction/withdrawal, US-CA Delete Act DROP, BR LGPD, AU Privacy Act,
 *     SG PDPA, IN DPDP — also declare no fixed response period, so "no
 *     deadline" cannot separate voluntary from statutory. It is corroborating
 *     context only and is intentionally not read here.
 *   - The classification describes the rules as recorded; it never asserts
 *     that a right exists. Uncertain legal logic still requires
 *     requiresLegalReview with a source URL, confidence and review date.
 */
import type { PublicationStatus } from "@prisma/client";
import type { LegalRuleSnapshot } from "./types";

/** Classification of a set of currently effective published rule versions. */
export type RuleBasisKind = "statutory" | "voluntary-only" | "mixed" | "none";

/** The only fields the classification reads, normalised across data shapes. */
export interface RuleBasisFields {
  key: string;
  lawName: string;
  legalBasisText: string;
}

const VOLUNTARY_MARKER = /voluntary/i;
/**
 * Explicit disclaimers that no statutory right is asserted. Kept to verb
 * phrases so ordinary statutory basis text cannot trip it accidentally.
 */
const NO_STATUTORY_RIGHT_MARKER =
  /(?:does not rely on|does not assert|without asserting|not asserting|without claiming|does not claim)\s+(?:a\s+)?statutory\s+right/i;

/** True when the rule version explicitly describes a voluntary (non-statutory) basis. */
export function isVoluntaryRuleBasis(fields: RuleBasisFields): boolean {
  return (
    VOLUNTARY_MARKER.test(fields.key) ||
    VOLUNTARY_MARKER.test(fields.lawName) ||
    VOLUNTARY_MARKER.test(fields.legalBasisText) ||
    NO_STATUTORY_RIGHT_MARKER.test(fields.legalBasisText)
  );
}

/**
 * Classify a jurisdiction's currently effective published rules.
 * "none" means no effective published rule was passed; callers that resolve a
 * jurisdiction with zero rules already flag requiresLegalReview separately.
 */
export function classifyRuleBasis(rules: readonly RuleBasisFields[]): RuleBasisKind {
  if (rules.length === 0) return "none";
  let voluntary = 0;
  for (const rule of rules) {
    if (isVoluntaryRuleBasis(rule)) voluntary += 1;
  }
  if (voluntary === 0) return "statutory";
  return voluntary === rules.length ? "voluntary-only" : "mixed";
}

/** Adapt a loaded LegalRuleSnapshot to the shared signal shape. */
export function legalRuleSnapshotBasis(rule: LegalRuleSnapshot): RuleBasisFields {
  return {
    key: rule.legalRuleKey,
    lawName: rule.lawName,
    legalBasisText: rule.legalBasisText,
  };
}

/** The schedule fields needed to detect a basis that is not yet effective. */
export interface RuleScheduleFields {
  status: PublicationStatus;
  effectiveFrom: Date | string;
}

/** A version carrying both the basis signal and the schedule fields. */
export interface ScheduledRuleVersionFields extends RuleBasisFields, RuleScheduleFields {}

/**
 * True when the version is not yet an effective published basis: a DRAFT, or a
 * PUBLISHED version whose effectiveFrom is still in the future. This is the
 * same schedule filter the coverage report has always applied; it is
 * centralised here so every caller derives "scheduled" identically.
 */
export function isScheduledRuleVersion(version: RuleScheduleFields, now: Date): boolean {
  if (version.status === "DRAFT") return true;
  return version.status === "PUBLISHED" && new Date(version.effectiveFrom) > now;
}

/**
 * True when at least one scheduled version is statutory (not voluntary-marked):
 * a future statutory basis exists but is not currently effective — the
 * US-AL/LA/OK and IN DPDP shape. The public availability action cannot read
 * DRAFT/future-dated versions through the current catalogue repository
 * (listPublishedLegalRules returns only currently effective PUBLISHED
 * snapshots), so this is consumed by the coverage report's callers and the
 * unit tests today; the availability action wires in the same derivation once
 * a scheduled-versions repository read exists.
 */
export function hasScheduledStatutoryVersions(
  versions: readonly ScheduledRuleVersionFields[],
  now: Date
): boolean {
  return versions.some(
    (version) => isScheduledRuleVersion(version, now) && !isVoluntaryRuleBasis(version)
  );
}
