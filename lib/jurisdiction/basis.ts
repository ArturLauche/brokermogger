/**
 * Shared classification of the legal basis behind a jurisdiction's rules.
 *
 * MIGRATION NOTE (D1 contract): this module previously derived statutory vs
 * voluntary from name substrings (rule key / law name / legal basis text
 * matching /voluntary/i or an explicit no-statutory-right disclaimer). That
 * heuristic is deleted. The basis is now reviewed metadata recorded on the
 * parent LegalRule (`basis` + `frameworkKey`, migration
 * 20261224000000_legal_rule_basis_framework) and carried on every
 * LegalRuleSnapshot. Every derivation here reads that metadata only — never
 * jurisdiction codes, never name substrings — so the public availability
 * check, the coverage report and jurisdiction resolution cannot disagree.
 *
 * The exported names used by existing call sites are preserved as thin
 * wrappers over the metadata: classifyRuleBasis, legalRuleSnapshotBasis,
 * RuleBasisKind, isScheduledRuleVersion, hasScheduledStatutoryVersions.
 *
 * Limits, documented deliberately:
 *   - The classification describes the rules as recorded; it never asserts
 *     that a right exists. Uncertain legal logic still requires
 *     requiresLegalReview with a source URL, confidence and review date.
 *   - basis is a property of the rule instrument, not of publication status:
 *     a DRAFT statutory pack (US-AL/LA/OK) is STATUTORY-but-unpublished, and
 *     scheduled/future is derived from status + effectiveFrom/effectiveUntil,
 *     never from a basis value.
 *   - The deadline policy (deadlineDays null plus policy unit "NONE") is NOT
 *     a signal; shipped statutory rules also declare no fixed response period.
 */
import type { LegalBasis, PublicationStatus } from "@prisma/client";
import type { LegalRuleSnapshot } from "./types";

/** Classification of a set of currently effective published rule versions. */
export type RuleBasisKind = "statutory" | "voluntary-only" | "mixed" | "none";

/** The only field the classification reads: the reviewed basis metadata. */
export interface RuleBasisFields {
  basis: LegalBasis;
}

/** True when every rule is voluntary (non-empty; an empty set is not "only"). */
export function isVoluntaryOnly(rules: readonly { basis: LegalBasis }[]): boolean {
  return rules.length > 0 && rules.every((rule) => rule.basis === "VOLUNTARY");
}

/**
 * Classify a jurisdiction's currently effective published rules from their
 * recorded basis metadata. "none" means no effective published rule was
 * passed; callers that resolve a jurisdiction with zero rules already flag
 * requiresLegalReview separately.
 */
export function classifyRuleBasis(rules: readonly RuleBasisFields[]): RuleBasisKind {
  if (rules.length === 0) return "none";
  const voluntary = rules.filter((rule) => rule.basis === "VOLUNTARY").length;
  if (voluntary === 0) return "statutory";
  return voluntary === rules.length ? "voluntary-only" : "mixed";
}

/** Adapt a loaded LegalRuleSnapshot to the shared metadata shape. */
export function legalRuleSnapshotBasis(rule: LegalRuleSnapshot): RuleBasisFields {
  return { basis: rule.basis };
}

/** Coverage-cell mode derived from basis metadata, never from names. */
export type CellRuleMode = "statutory" | "voluntary" | "scheduled" | "unsupported";

/**
 * Derive a coverage cell's rule mode from metadata only. Supporting rules are
 * the currently effective versions for the request type; scheduled rules are
 * DRAFT or future-PUBLISHED versions. A cell with supporting rules is
 * "voluntary" only when every supporting rule is VOLUNTARY; a scheduled rule
 * is not in effect, so any reliance on it requires review.
 */
export function deriveCellRuleMode(input: {
  supporting: readonly { basis: LegalBasis; requiresLegalReview: boolean }[];
  scheduled: readonly { basis: LegalBasis }[];
}): { ruleMode: CellRuleMode; requiresLegalReview: boolean } {
  const { supporting, scheduled } = input;
  if (supporting.length > 0) {
    return {
      ruleMode: isVoluntaryOnly(supporting) ? "voluntary" : "statutory",
      requiresLegalReview: supporting.some((rule) => rule.requiresLegalReview),
    };
  }
  if (scheduled.length > 0) {
    return { ruleMode: "scheduled", requiresLegalReview: true };
  }
  return { ruleMode: "unsupported", requiresLegalReview: false };
}

/** The schedule fields needed to detect a basis that is not yet effective. */
export interface RuleScheduleFields {
  status: PublicationStatus;
  effectiveFrom: Date | string;
}

/** A version carrying both the basis metadata and the schedule fields. */
export interface ScheduledRuleVersionFields extends RuleScheduleFields {
  basis: LegalBasis;
}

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
 * True when at least one scheduled version is statutory: a future statutory
 * basis exists but is not currently effective — the US-AL/LA/OK and IN DPDP
 * shape. Consumed by the coverage report and the availability action, which
 * reads scheduled versions through listScheduledLegalRules.
 */
export function hasScheduledStatutoryVersions(
  versions: readonly ScheduledRuleVersionFields[],
  now: Date
): boolean {
  return versions.some(
    (version) => isScheduledRuleVersion(version, now) && version.basis === "STATUTORY"
  );
}
