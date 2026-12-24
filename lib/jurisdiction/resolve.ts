/**
 * Maps a profile's country and region onto a shipped jurisdiction pack.
 *
 * The function is deterministic and has no I/O. Callers load active
 * jurisdictions and published legal rule versions, then pass them in.
 *
 * Matching order:
 *  1. Exact country + region.
 *  2. Country with a null region; unsupported US states use the voluntary pack.
 * Missing country packs never borrow another country's authority.
 *
 * Unknown countries resolve to the `valid-unsupported` state so the UI can ask
 * the user to confirm rather than inventing a right.
 *
 * RESOLUTION CONTRACT (D1): resolveJurisdiction always returns a
 * ResolvedJurisdiction and never throws for a domain state. The derivation is
 * pure and metadata-only — it reads the reviewed `basis` metadata on rule
 * snapshots, never jurisdiction codes or name substrings:
 *   1. unconfirmed residency (unless an explicit availability preview)
 *   2. no picked jurisdiction -> valid-unsupported
 *   3. applied = effective rules; scheduled = latest scheduled per rule
 *   4. no applied and no scheduled -> no-active-rules
 *   5. no applied but scheduled -> future-rules
 *   6. every applied rule VOLUNTARY -> voluntary-only
 *   7. otherwise -> eligible
 * `infrastructure-unavailable` is produced by callers on unexpected
 * exceptions, not by this pure function.
 */
import { normalizeCanadaProvince, normalizeUsState } from "./locations";
import type { RequestChannel } from "@prisma/client";
import { legalRuleAllowsChannel, legalRuleChannels } from "./channels";
import { frameworkRank } from "./frameworks";
import { isVoluntaryOnly } from "./basis";

import {
  lowestConfidence,
  type JurisdictionRecord,
  type LegalRuleSnapshot,
  type ProfileLocation,
  type ResolvedJurisdiction,
} from "./types";

function normaliseRegion(region: string | null | undefined): string | null {
  if (!region) return null;
  const trimmed = region.trim().toUpperCase();
  return trimmed.length === 0 ? null : trimmed;
}

export function pickJurisdiction(
  location: ProfileLocation,
  jurisdictions: readonly JurisdictionRecord[]
): { record: JurisdictionRecord; notes: string[] } | null {
  const country = location.countryCode.trim().toUpperCase();
  const region =
    country === "US" && location.region
      ? normalizeUsState(location.region)
      : country === "CA" && location.region
        ? (normalizeCanadaProvince(location.region) ?? normaliseRegion(location.region))
        : normaliseRegion(location.region);
  const active = jurisdictions.filter((item) => item.isActive);
  const notes: string[] = [];

  if (region) {
    const exactRegion = active.find(
      (item) => item.countryCode === country && item.region === region
    );
    if (exactRegion) return { record: exactRegion, notes };
  }

  if (country === "US") {
    const match = active.find((item) => item.code === "US-OTHER");
    if (match) {
      notes.push(
        "No uniform federal deletion right is assumed. This pack offers voluntary requests only; an unsupported state is not assigned another state's rights."
      );
      return { record: match, notes };
    }
    return null;
  }

  const exact = active.find(
    (item) => item.countryCode === country && item.region === null
  );
  if (exact) {
    return { record: exact, notes };
  }

  return null;
}

/** Re-evaluate the selected jurisdiction without replacing the original request's rule. */
export function matchesJurisdiction(
  location: ProfileLocation,
  jurisdictions: readonly JurisdictionRecord[],
  jurisdictionId: string
) {
  return (
    location.residencyConfirmed &&
    pickJurisdiction(location, jurisdictions)?.record.id === jurisdictionId
  );
}

export function resolveJurisdiction(
  location: ProfileLocation,
  jurisdictions: readonly JurisdictionRecord[],
  rules: readonly LegalRuleSnapshot[],
  scheduledRules: readonly LegalRuleSnapshot[] = []
): ResolvedJurisdiction {
  const hypothetical = location.purpose === "availability-preview";

  // 1. Residency is never asserted by a preview; anything else must confirm it.
  if (!location.residencyConfirmed && !hypothetical) {
    return {
      state: "unconfirmed-residency",
      jurisdiction: null,
      rules: [],
      scheduledRules: [],
      availableRequestTypes: [],
      requiresLegalReview: true,
      confidence: "LOW",
      notes: [],
      hypothetical,
    };
  }

  const picked = pickJurisdiction(location, jurisdictions);
  // 2. Unknown countries never borrow another country's authority.
  if (!picked) {
    return {
      state: "valid-unsupported",
      jurisdiction: null,
      rules: [],
      scheduledRules: [],
      availableRequestTypes: [],
      requiresLegalReview: true,
      confidence: "LOW",
      notes: [
        "This country is not in the shipped jurisdiction packs. A maintainer can add it as configuration; the product will not invent a legal right.",
      ],
      hypothetical,
    };
  }

  // 3. Effective candidates and the latest scheduled version per rule.
  const applied = rules.filter((rule) => rule.jurisdictionId === picked.record.id);
  const scheduled = scheduledRules.filter(
    (rule) => rule.jurisdictionId === picked.record.id
  );

  const types = [...new Set(applied.flatMap((rule) => rule.supportedRequestTypes))];
  const confidence = lowestConfidence(applied.map((rule) => rule.confidence));

  // 4/5. No effective rule: distinguish "nothing shipped" from "scheduled".
  if (applied.length === 0) {
    const state = scheduled.length === 0 ? "no-active-rules" : "future-rules";
    return {
      state,
      jurisdiction: picked.record,
      rules: [],
      scheduledRules: scheduled,
      availableRequestTypes: [],
      requiresLegalReview: true,
      confidence,
      notes: picked.notes,
      hypothetical,
    };
  }

  // 6/7. Voluntary-only is derived from basis metadata, never from codes.
  const voluntaryOnly = isVoluntaryOnly(applied);
  return {
    state: voluntaryOnly ? "voluntary-only" : "eligible",
    jurisdiction: picked.record,
    rules: applied,
    scheduledRules: scheduled,
    availableRequestTypes: types,
    requiresLegalReview: applied.some((rule) => rule.requiresLegalReview),
    confidence,
    notes: picked.notes,
    hypothetical,
  };
}

export function ruleSupportsRequestType(
  resolved: ResolvedJurisdiction,
  requestType: LegalRuleSnapshot["supportedRequestTypes"][number]
): boolean {
  return resolved.availableRequestTypes.includes(requestType);
}

/**
 * Specificity of a rule's channel restriction for the primaryRuleForType
 * order: the number of channels the rule explicitly allows. A rule whose
 * verificationRequirements state no allowedChannels restriction allows every
 * ordinary channel (the legalRuleChannels fallback) and counts as least
 * specific, so an explicitly restricted rule always wins the comparison.
 * Rules whose allowedChannels fail validation allow no channel at all and
 * never reach the comparison — the type+channel filter drops them first.
 */
function channelSpecificity(verificationRequirements: unknown): number {
  if (
    !verificationRequirements ||
    typeof verificationRequirements !== "object" ||
    Array.isArray(verificationRequirements) ||
    !("allowedChannels" in verificationRequirements)
  ) {
    return Number.POSITIVE_INFINITY;
  }
  return legalRuleChannels(verificationRequirements).length;
}

/**
 * Pick the primary rule for a request type and channel with a deterministic
 * order (D1 ruling 6, amended): filter type+channel, then sort by (1) basis
 * STATUTORY before VOLUNTARY, (2) channel specificity — fewest explicitly
 * allowed channels first; a rule with no allowedChannels restriction counts as
 * least specific, (3) curated framework rank (unlisted frameworks rank 1000),
 * (4) version descending, (5) legalRuleId ascending. The returned snapshot
 * carries `basis` so callers can label output voluntary vs statutory. Among
 * same-basis rules the most channel-specific instrument wins: a rule reviewed
 * for exactly the request channel beats a generic rule, restoring the pre-D1
 * domain semantics that D1's insertion-order tie-break dropped.
 * Same-jurisdiction framework overlaps without a reviewed rank (US-CA ccpa vs
 * ca-delete-act) are flagged in lib/jurisdiction/frameworks.ts for legal
 * review; the deterministic fallback decides until then.
 *
 * OPEN MAINTAINER QUESTION: on an exact tie (same basis, specificity,
 * framework, version) legalRuleId ascending is only a deterministic fallback,
 * not an operator-origin rank or a guarantee of seed precedence. Whether an
 * operator-created rule should outrank a seeded one on such a tie is undecided
 * — unlike templates, where the operator wins — so no operator-origin rank is
 * added here.
 */
export function primaryRuleForType(
  resolved: Pick<ResolvedJurisdiction, "rules">,
  requestType: LegalRuleSnapshot["supportedRequestTypes"][number],
  channel: RequestChannel = "EMAIL"
): LegalRuleSnapshot | null {
  const matches = resolved.rules
    .filter(
      (rule) =>
        rule.supportedRequestTypes.includes(requestType) &&
        legalRuleAllowsChannel(rule.verificationRequirements, channel)
    )
    .sort((a, b) => {
      if (a.basis !== b.basis) return a.basis === "STATUTORY" ? -1 : 1;
      const specificityA = channelSpecificity(a.verificationRequirements);
      const specificityB = channelSpecificity(b.verificationRequirements);
      if (specificityA !== specificityB) return specificityA < specificityB ? -1 : 1;
      const rank = frameworkRank(a.frameworkKey) - frameworkRank(b.frameworkKey);
      if (rank !== 0) return rank;
      if (a.version !== b.version) return b.version - a.version;
      return a.legalRuleId.localeCompare(b.legalRuleId);
    });
  return matches[0] ?? null;
}
