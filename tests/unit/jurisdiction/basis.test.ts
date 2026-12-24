import { describe, expect, it } from "vitest";

import {
  classifyRuleBasis,
  hasScheduledStatutoryVersions,
  isScheduledRuleVersion,
  isVoluntaryRuleBasis,
  legalRuleSnapshotBasis,
  type RuleBasisFields,
  type ScheduledRuleVersionFields,
} from "@/lib/jurisdiction/basis";
import type { LegalRuleSnapshot } from "@/lib/jurisdiction/types";

/**
 * Fixtures mirror the shipped seed shapes:
 * - prisma/seeds/data/legal-rules.ts (US-OTHER "us-broker-voluntary-opt-out",
 *   GDPR packs, CH FADP with a NONE deadline policy)
 * - prisma/seeds/data/future-us-packs.ts + lib/jurisdiction/futureUs.ts
 *   (US-AL/LA/OK: published voluntary copy plus DRAFT statutory pack)
 * - prisma/seeds/data/voluntary-us-packs.ts ("us-voluntary-broker-suppression")
 * - prisma/seeds/data/india-packs.ts (future-dated PUBLISHED DPDP pack)
 */

// US-OTHER base rule: the legal basis text carries no "voluntary" substring,
// only the explicit no-statutory-right disclaimer.
const usOtherVoluntary: RuleBasisFields = {
  key: "us-broker-voluntary-opt-out",
  lawName: "Voluntary broker opt out and suppression policy",
  legalBasisText:
    "your published opt out and suppression policy, as this request does not rely on a statutory right",
};

// future-us-packs.ts: the published voluntary copy for US-AL/LA/OK keeps the
// base key/lawName and rewrites the basis text.
const futureUsVoluntaryCopy: RuleBasisFields = {
  key: "us-broker-voluntary-opt-out",
  lawName: "Voluntary broker opt out and suppression policy",
  legalBasisText:
    "your published voluntary opt-out and suppression policy, without asserting a statutory right or the commencement of an unpublished future-law pack",
};

// voluntary-us-packs.ts.
const voluntarySuppression: RuleBasisFields = {
  key: "us-voluntary-broker-suppression",
  lawName: "Voluntary broker suppression policy",
  legalBasisText:
    "your published voluntary suppression policy, without asserting a statutory suppression right or claiming submission to a government deletion platform",
};

// GDPR pack (statutory).
const gdprStatutory: RuleBasisFields = {
  key: "gdpr-access-rectification-erasure",
  lawName: "Regulation (EU) 2016/679 (General Data Protection Regulation)",
  legalBasisText:
    "Articles 15, 16 and 17 of Regulation (EU) 2016/679, for a data subject within the territorial scope of the Regulation",
};

// CH FADP: statutory, but its deadline policy declares unit "NONE" with
// deadlineDays null. Documents why "no deadline" is not a voluntary signal.
const chFadpStatutoryNoDeadline: RuleBasisFields = {
  key: "ch-fadp-personality-rights",
  lawName: "Federal Act on Data Protection (FADP / DSG / LPD, SR 235.1)",
  legalBasisText:
    "Articles 30 to 32 of the Swiss Federal Act on Data Protection (FADP, SR 235.1), which protect against unlawful breaches of personality rights",
};

// futureUs.ts statutory packs, seeded as DRAFT by future-us-packs.ts.
const FUTURE_US_STATUTORY_DRAFTS: readonly ScheduledRuleVersionFields[] = [
  {
    key: "al-consumer-privacy-rights",
    lawName: "Alabama Personal Data Protection Act",
    legalBasisText:
      "Alabama Personal Data Protection Act (Alabama Act 2026-552, sections 3 to 5 and 12), for a qualifying Alabama consumer and covered recipient, subject to the law's applicability conditions and exceptions",
    status: "DRAFT",
    effectiveFrom: "2027-05-01T05:00:00.000Z",
  },
  {
    key: "la-consumer-privacy-rights",
    lawName: "Louisiana Data Privacy Act",
    legalBasisText:
      "Louisiana Data Privacy Act (Louisiana Act 502 of 2026, R.S. 51:1780.1 to 1780.5), for a qualifying Louisiana consumer and covered recipient, subject to the law's applicability conditions and exceptions",
    status: "DRAFT",
    effectiveFrom: "2027-01-01T06:00:00.000Z",
  },
  {
    key: "ok-consumer-privacy-rights",
    lawName: "Oklahoma Consumer Data Privacy Act",
    legalBasisText:
      "Oklahoma Consumer Data Privacy Act (Oklahoma SB 546 enrolled, title 75A sections 300 to 320), for a qualifying Oklahoma consumer and covered recipient, subject to the law's applicability conditions and exceptions",
    status: "DRAFT",
    effectiveFrom: "2027-01-01T06:00:00.000Z",
  },
];

// india-packs.ts: the DPDP statutory pack is PUBLISHED but future-dated.
const indiaDpdpFuturePublished: ScheduledRuleVersionFields = {
  key: "dpdp-data-principal-rights",
  lawName: "Digital Personal Data Protection Act 2023",
  legalBasisText:
    "sections 11 to 13 of the Digital Personal Data Protection Act 2023 and rule 14 of the final Digital Personal Data Protection Rules 2025, for an eligible data principal, subject to commencement, consent, applicability and lawful retention",
  status: "PUBLISHED",
  effectiveFrom: "2027-05-12T18:30:00.000Z",
};

const NOW = new Date("2026-12-24T00:00:00.000Z");

function snapshot(partial: Partial<LegalRuleSnapshot>): LegalRuleSnapshot {
  return {
    legalRuleId: "r1",
    legalRuleVersionId: "v1",
    legalRuleKey: "test",
    jurisdictionId: "j1",
    lawName: "Test law",
    version: 1,
    supportedRequestTypes: ["DELETION"],
    legalBasisText: "the test law",
    deadlineDays: 30,
    deadlineRule: {},
    verificationRequirements: {},
    escalationPath: "Ask the authority.",
    escalationAuthority: null,
    escalationUrl: null,
    templateClauses: [],
    riskNotes: "Unreviewed.",
    requiresLegalReview: true,
    confidence: "LOW",
    sourceUrl: "https://example.invalid",
    sourceTitle: "Example",
    lastReviewedAt: new Date("2026-01-01"),
    reviewedBy: "tests",
    ...partial,
  };
}

describe("classifyRuleBasis", () => {
  it("classifies a voluntary-only jurisdiction (US-OTHER shape)", () => {
    expect(isVoluntaryRuleBasis(usOtherVoluntary)).toBe(true);
    expect(classifyRuleBasis([usOtherVoluntary])).toBe("voluntary-only");
  });

  it("classifies a statutory jurisdiction", () => {
    expect(isVoluntaryRuleBasis(gdprStatutory)).toBe(false);
    expect(classifyRuleBasis([gdprStatutory])).toBe("statutory");
  });

  it("does not treat a statutory rule with no fixed deadline as voluntary", () => {
    // CH FADP declares deadlineDays null and policy unit NONE, yet cites
    // articles of a statute: the deadline policy is not a voluntary signal.
    expect(isVoluntaryRuleBasis(chFadpStatutoryNoDeadline)).toBe(false);
    expect(classifyRuleBasis([chFadpStatutoryNoDeadline])).toBe("statutory");
  });

  it("classifies a mixed jurisdiction (US-CA shape: statutory plus voluntary suppression)", () => {
    expect(classifyRuleBasis([gdprStatutory, voluntarySuppression])).toBe("mixed");
    expect(classifyRuleBasis([voluntarySuppression, gdprStatutory])).toBe("mixed");
  });

  it("classifies an empty rule set as none", () => {
    expect(classifyRuleBasis([])).toBe("none");
  });

  it.each(FUTURE_US_STATUTORY_DRAFTS.map((draft, index) => ({ draft, index })))(
    "keeps a future-US state voluntary-only while its statutory pack is a draft (fixture $index)",
    ({ draft }) => {
      // The currently effective published set contains only the voluntary copy.
      const effectivePublished = [
        {
          ...futureUsVoluntaryCopy,
          status: "PUBLISHED" as const,
          effectiveFrom: "2023-01-01T00:00:00.000Z",
        },
      ];
      expect(classifyRuleBasis(effectivePublished)).toBe("voluntary-only");
      // The draft statutory pack is scheduled, not effective, and statutory.
      expect(isScheduledRuleVersion(draft, NOW)).toBe(true);
      expect(isVoluntaryRuleBasis(draft)).toBe(false);
      expect(hasScheduledStatutoryVersions([...effectivePublished, draft], NOW)).toBe(
        true
      );
    }
  );

  it("detects a future-dated PUBLISHED statutory pack as scheduled (IN DPDP shape)", () => {
    expect(isScheduledRuleVersion(indiaDpdpFuturePublished, NOW)).toBe(true);
    expect(
      isScheduledRuleVersion(
        indiaDpdpFuturePublished,
        new Date("2027-06-01T00:00:00.000Z")
      )
    ).toBe(false);
    expect(hasScheduledStatutoryVersions([indiaDpdpFuturePublished], NOW)).toBe(true);
  });

  it("does not count an effective published version as scheduled", () => {
    expect(
      isScheduledRuleVersion(
        {
          ...gdprStatutory,
          status: "PUBLISHED",
          effectiveFrom: "2018-05-25T00:00:00.000Z",
        },
        NOW
      )
    ).toBe(false);
  });

  it("does not count a scheduled voluntary version as a scheduled statutory basis", () => {
    const scheduledVoluntary: ScheduledRuleVersionFields = {
      ...voluntarySuppression,
      status: "DRAFT",
      effectiveFrom: "2027-01-01T00:00:00.000Z",
    };
    expect(isScheduledRuleVersion(scheduledVoluntary, NOW)).toBe(true);
    expect(hasScheduledStatutoryVersions([scheduledVoluntary], NOW)).toBe(false);
  });
});

describe("legalRuleSnapshotBasis", () => {
  it("adapts a loaded snapshot to the shared signal shape", () => {
    const adapted = legalRuleSnapshotBasis(
      snapshot({
        legalRuleKey: "us-broker-voluntary-opt-out",
        lawName: "Voluntary broker opt out and suppression policy",
        legalBasisText:
          "your published opt out and suppression policy, as this request does not rely on a statutory right",
      })
    );
    expect(adapted).toEqual(usOtherVoluntary);
    expect(classifyRuleBasis([adapted])).toBe("voluntary-only");
  });
});
