/**
 * Germany catalogue pack fixture-integration guard (no database).
 *
 * The reviewed Germany packs (prisma/seeds/data/germany-brokers.ts and
 * germany-postal-rights.ts) reach an instance only through the catalogue
 * upgrade command, never through the demo seed. This file is the pure-data
 * counterpart of the sourced-broker containment guard in
 * real-brokers.test.ts, which tracks REAL_BROKER_DRAFTS only: it pins the
 * Germany pack fixtures to Germany-only coverage, inactive manual-review
 * import rows and reviewed-rule references, and integrates them with the
 * shipped jurisdiction seeds and the applicant resolution that backs the
 * availability and onboarding screens.
 *
 * Legal evidence here is fixture-only. Coverage claims come from a public
 * source review recorded in verifiedManualRoute; response behaviour is
 * explicitly labelled unobserved. Nothing in these fixtures proves that a
 * broker holds a person's data, that a statutory right applies to a specific
 * case, or that a letter was delivered.
 *
 * California/LiveRamp preservation: the packs must not claim coverage for
 * US-CA, CA or any non-DE jurisdiction, and their slugs must stay disjoint
 * from REAL_BROKER_DRAFTS so the reserved US-CA baseline rows remain
 * field-identical and untouched.
 */
import { describe, expect, it } from "vitest";

import {
  GERMANY_POSTAL_RIGHTS,
  GERMANY_POSTAL_SUPPRESSION_SOURCES,
  GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY,
} from "@/lib/brokers/requirements";
import { pickJurisdiction, resolveJurisdiction } from "@/lib/jurisdiction/resolve";
import type { JurisdictionRecord } from "@/lib/jurisdiction/types";
import { GERMANY_BROKER_PILOT } from "@/prisma/seeds/data/germany-brokers";
import { GERMANY_POSTAL_RIGHTS_BROKERS } from "@/prisma/seeds/data/germany-postal-rights";
import { JURISDICTIONS, JURISDICTION_CODES } from "@/prisma/seeds/data/jurisdictions";
import { REAL_BROKER_DRAFTS } from "@/prisma/seeds/data/real-brokers";
import {
  GERMANY_POSTAL_RIGHTS_TEMPLATES,
  GERMANY_POSTAL_SUPPRESSION_TEMPLATE,
} from "@/prisma/seeds/data/templates";
import { sourcedBrokerSeedData } from "@/prisma/seeds/realBrokers";

const GERMANY_PACKS = [...GERMANY_BROKER_PILOT, ...GERMANY_POSTAL_RIGHTS_BROKERS];

/** Shipped jurisdiction seeds shaped as resolver records (synthetic ids). */
const shippedRecords: JurisdictionRecord[] = JURISDICTIONS.map((seed) => ({
  id: `seed-${seed.code}`,
  code: seed.code,
  name: seed.name,
  countryCode: seed.countryCode,
  region: seed.region ?? null,
  isActive: seed.isActive,
}));

const germanyLocation = {
  countryCode: "DE",
  region: null,
  residencyConfirmed: true,
} as const;

describe("Germany applicant resolution against shipped jurisdiction seeds", () => {
  it("ships an active Germany pack with no region", () => {
    const de = JURISDICTIONS.find((seed) => seed.code === "DE");
    expect(de).toMatchObject({ countryCode: "DE", isActive: true });
    expect(de?.region).toBeUndefined();
  });

  it("resolves a confirmed Germany applicant to the DE pack", () => {
    const picked = pickJurisdiction(germanyLocation, shippedRecords);
    expect(picked?.record).toMatchObject({
      code: "DE",
      countryCode: "DE",
      region: null,
      isActive: true,
    });
    expect(picked?.notes).toEqual([]);
  });

  it("maps a missing Germany pack to the unsupported-region path", () => {
    // The availability action catches VALIDATION_FAILED from this exact call
    // and renders the "unsupported-region" negative state.
    const withoutDe = shippedRecords.filter((record) => record.code !== "DE");
    expect(pickJurisdiction(germanyLocation, withoutDe)).toBeNull();
    try {
      resolveJurisdiction(germanyLocation, withoutDe, []);
      expect.unreachable("resolveJurisdiction must reject an unshipped country");
    } catch (error) {
      expect(error).toMatchObject({ code: "VALIDATION_FAILED" });
      expect((error as Error).message).toMatch(/not in the shipped jurisdiction packs/);
    }
  });
});

describe("Germany pack coverage containment", () => {
  it("claims coverage only for DE, a shipped jurisdiction code", () => {
    expect(JURISDICTION_CODES).toContain("DE");
    for (const entry of GERMANY_PACKS) {
      expect(entry.coverageCodes, entry.slug).toEqual(["DE"]);
      expect(entry.countriesServed, entry.slug).toEqual(["DE"]);
    }
  });

  it("materializes inactive, manual-review, sending-disabled import rows", () => {
    for (const entry of GERMANY_PACKS) {
      const materialized = sourcedBrokerSeedData(entry);
      expect(materialized.isActive, entry.slug).toBe(false);
      expect(materialized.isDemoData, entry.slug).toBe(false);
      expect(materialized.manualReviewRequired, entry.slug).toBe(true);
      expect(materialized.productionSendingEnabled, entry.slug).toBe(false);
      expect(materialized.verificationStatus, entry.slug).toBe("REQUEST_METHOD_VERIFIED");
      const [coverage] = materialized.jurisdictionCoverage.create;
      expect(coverage?.code, entry.slug).toBe("DE");
      expect(coverage?.coverageType, entry.slug).toBe("STATUTORY");
      expect(coverage?.confidence, entry.slug).toBe("MEDIUM");
      const contact = materialized.contactMethods.create;
      expect(contact.type, entry.slug).toBe("POSTAL");
      expect(contact.isVerified, entry.slug).toBe(true);
    }
  });

  it("keeps slugs disjoint from the sourced real-broker drafts", () => {
    const draftSlugs = new Set(REAL_BROKER_DRAFTS.map((entry) => entry.slug));
    for (const entry of GERMANY_PACKS) {
      expect(draftSlugs.has(entry.slug), entry.slug).toBe(false);
    }
  });

  it("backs every STATUTORY claim with labelled fixture-only evidence", () => {
    for (const entry of GERMANY_PACKS) {
      const route = entry.verifiedManualRoute;
      expect(route.coverageType, entry.slug).toBe("STATUTORY");
      expect(route.coverageConfidence, entry.slug).toBe("MEDIUM");
      expect(entry.sourceUrl, entry.slug).toMatch(/^https:\/\//);
      expect(route.reviewedAt, entry.slug).toBeTruthy();
      expect(route.reviewedBy, entry.slug).toBeTruthy();
      expect(route.verificationNote.length, entry.slug).toBeGreaterThan(20);
      expect(route.coverageNotes.length, entry.slug).toBeGreaterThan(20);
      // Fixture-only evidence: response behaviour stays labelled unobserved.
      expect(route.responseBehaviorNotes, entry.slug).toMatch(/not been observed/i);
    }
  });
});

describe("Germany pack route intent", () => {
  it("limits the pilot pack to postal suppression with reviewed sources", () => {
    const sources = new Set(Object.values(GERMANY_POSTAL_SUPPRESSION_SOURCES));
    expect(GERMANY_BROKER_PILOT.length).toBeGreaterThan(0);
    for (const entry of GERMANY_BROKER_PILOT) {
      expect(entry.supportedRequestTypes, entry.slug).toEqual(["SUPPRESSION"]);
      expect(sources.has(entry.sourceUrl), entry.slug).toBe(true);
    }
  });

  it("matches each postal-rights broker to its published right", () => {
    const rights = Object.values(GERMANY_POSTAL_RIGHTS);
    expect(GERMANY_POSTAL_RIGHTS_BROKERS.length).toBeGreaterThan(0);
    for (const entry of GERMANY_POSTAL_RIGHTS_BROKERS) {
      expect(entry.supportedRequestTypes, entry.slug).toHaveLength(1);
      const right = rights.find(
        (candidate) =>
          candidate.sourceUrl === entry.sourceUrl &&
          candidate.requestType === entry.supportedRequestTypes[0]
      );
      expect(right, entry.slug).toBeDefined();
    }
  });
});

describe("Germany pack template integration", () => {
  it("pins the suppression template to the reviewed pilot key", () => {
    expect(GERMANY_POSTAL_SUPPRESSION_TEMPLATE).toMatchObject({
      key: GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY,
      requestType: "SUPPRESSION",
      channel: "POSTAL",
      jurisdictionCode: "DE",
    });
  });

  it("pins each postal-rights template to its published right", () => {
    for (const [name, right] of Object.entries(GERMANY_POSTAL_RIGHTS)) {
      const template =
        GERMANY_POSTAL_RIGHTS_TEMPLATES[
          name as keyof typeof GERMANY_POSTAL_RIGHTS_TEMPLATES
        ];
      expect(template, name).toMatchObject({
        key: right.templateKey,
        requestType: right.requestType,
        channel: "POSTAL",
        jurisdictionCode: "DE",
      });
    }
  });
});
