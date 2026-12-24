/**
 * Curated precedence between legal frameworks.
 *
 * `primaryRuleForType` (lib/jurisdiction/resolve.ts) breaks ties between rules
 * that support the same request type and channel in one jurisdiction by, in
 * order: basis (STATUTORY before VOLUNTARY), channel specificity (fewest
 * explicitly allowed channels first; unrestricted rules are least specific),
 * framework rank from this table, version descending, then legalRuleId
 * ascending. A framework absent from this table ranks 1000, after every
 * curated entry.
 *
 * The table is deliberately curated by humans, never derived from names or
 * codes. It is currently empty: the only same-jurisdiction, same-basis
 * overlap in the shipped catalogue is US-CA `ccpa` vs `ca-delete-act` (both
 * support DELETION), and no reviewed precedence between them exists yet.
 *
 * FLAGGED FOR LEGAL REVIEW — do not rank without counsel:
 *   - US-CA `ccpa` vs `ca-delete-act` for DELETION (general CCPA/CPRA right
 *     vs the Delete Act DROP-platform instrument). Left unlisted on purpose;
 *     the full deterministic ordering above decides until legal review assigns
 *     a rank here.
 */
export const FRAMEWORK_PRECEDENCE: Record<string, number> = {};

/** Rank of a framework key; unlisted frameworks sort last (1000). */
export function frameworkRank(frameworkKey: string): number {
  return FRAMEWORK_PRECEDENCE[frameworkKey] ?? 1000;
}
