/**
 * D2 foundation seed-declaration guards for broker request routes and the
 * coverage-review satellite helper.
 *
 * The route declarations are the single source of truth for both the seed
 * writers (prisma/seeds/realBrokers.ts) and the post-migrate backfill
 * (scripts/backfill-broker-routes.ts). These tests keep the declarations
 * honest: every referenced jurisdiction, template key and legal rule key must
 * exist in the shipped seed data, the amended R4/Q1 ruling outcomes must be
 * visible in the data itself, the legacy seed payload must keep its base
 * shape, and the separate satellite helper must carry the review package.
 * Germany and synthetic entries only.
 */
import { describe, expect, it } from "vitest";

import { GERMANY_BROKER_PILOT } from "@/prisma/seeds/data/germany-brokers";
import { GERMANY_POSTAL_RIGHTS_BROKERS } from "@/prisma/seeds/data/germany-postal-rights";
import { JURISDICTIONS } from "@/prisma/seeds/data/jurisdictions";
import { LEGAL_RULES } from "@/prisma/seeds/data/legal-rules";
import type {
  RealBrokerDraftSeed,
  ReviewedPostalBrokerSeed,
} from "@/prisma/seeds/data/real-brokers";
import {
  GERMANY_POSTAL_RIGHTS_TEMPLATES,
  GERMANY_POSTAL_SUPPRESSION_TEMPLATE,
  REQUEST_TEMPLATES,
} from "@/prisma/seeds/data/templates";
import {
  sourcedBrokerCoverageReviewData,
  sourcedBrokerSeedData,
} from "@/prisma/seeds/realBrokers";

type SeedEntry = RealBrokerDraftSeed | ReviewedPostalBrokerSeed;

const GERMANY_ENTRIES: readonly SeedEntry[] = [
  ...GERMANY_BROKER_PILOT,
  ...GERMANY_POSTAL_RIGHTS_BROKERS,
];

const DECLARED = GERMANY_ENTRIES.filter((entry) => entry.routeSeed !== undefined);

const JURISDICTION_CODES = new Set(
  JURISDICTIONS.map((jurisdiction) => jurisdiction.code)
);
const TEMPLATE_KEYS = new Set([
  GERMANY_POSTAL_SUPPRESSION_TEMPLATE.key,
  GERMANY_POSTAL_RIGHTS_TEMPLATES.access.key,
  GERMANY_POSTAL_RIGHTS_TEMPLATES.erasure.key,
  ...REQUEST_TEMPLATES.map((template) => template.key),
]);
const LEGAL_RULE_KEYS = new Set(
  LEGAL_RULES.map((rule) => `${rule.jurisdictionCode}:${rule.key}`)
);

/** Synthetic unreviewed entry used to isolate the emission mechanism. */
const SYNTHETIC_UNREVIEWED: RealBrokerDraftSeed = {
  slug: "synthetic-unreviewed",
  legalName: "Synthetic Unreviewed Broker",
  tradingNames: [],
  websiteUrl: "https://example.org/",
  category: "DATA_ENRICHMENT",
  countriesServed: ["DE"],
  sourceUrl: "https://example.org/privacy",
  sourceTitle: "Synthetic privacy page",
  portalUrl: "https://example.org/privacy",
  portalLabel: "Synthetic portal",
  supportedRequestTypes: ["OPT_OUT"],
  coverageCodes: ["DE"],
  accountRequired: false,
  instructions: "Synthetic instructions for the emission guard.",
  verifiedManualRoute: {
    reviewedAt: "2026-12-01T00:00:00.000Z",
    reviewedBy: "Synthetic review",
    verificationNote: "Synthetic verification note for the emission guard.",
    coverageType: "VOLUNTARY_OPT_OUT",
    coverageConfidence: "LOW",
    coverageNotes: "Synthetic coverage notes for the emission guard.",
    responseBehaviorNotes: "Synthetic response notes for the emission guard.",
  },
};

/** Satellite review keys that must never appear in the legacy seed payload. */
const SATELLITE_KEYS = [
  "requiresLegalReview",
  "legalRuleVersionId",
  "sourceUrl",
  "reviewedAt",
  "reviewedBy",
] as const;

describe("D2 foundation route declarations", () => {
  it("declares exactly the five Germany pilot routes", () => {
    expect(DECLARED.map((entry) => entry.slug).sort()).toEqual(
      [
        "acxiom-deutschland",
        "az-direct",
        "deutsche-post-direkt",
        "jannausch-dialogmarketing",
        "media-information-systems-deutschland",
      ].sort()
    );
  });

  it("only declares routes on reviewed entries with recorded review evidence", () => {
    for (const entry of DECLARED) {
      expect(
        entry.verifiedManualRoute,
        `${entry.slug} lacks a verified route`
      ).toBeDefined();
      expect(
        entry.verifiedManualRoute?.reviewedAt,
        `${entry.slug} lacks reviewedAt`
      ).toBeTruthy();
      expect(
        entry.verifiedManualRoute?.reviewedBy,
        `${entry.slug} lacks reviewedBy`
      ).toBeTruthy();
    }
  });

  it("references only shipped jurisdictions, template keys and legal rule keys", () => {
    for (const entry of DECLARED) {
      const declaration = entry.routeSeed!;
      expect(
        JURISDICTION_CODES.has(declaration.jurisdictionCode),
        `${entry.slug} declares unknown jurisdiction ${declaration.jurisdictionCode}`
      ).toBe(true);
      if (declaration.templateKey !== null) {
        expect(
          TEMPLATE_KEYS.has(declaration.templateKey),
          `${entry.slug} declares unknown template ${declaration.templateKey}`
        ).toBe(true);
      }
      if (declaration.legalRuleKey !== null) {
        expect(
          LEGAL_RULE_KEYS.has(
            `${declaration.jurisdictionCode}:${declaration.legalRuleKey}`
          ),
          `${entry.slug} declares unknown legal rule ${declaration.legalRuleKey}`
        ).toBe(true);
      }
    }
  });

  it("keeps the five Germany declarations on the amended R4/Q1 ruling", () => {
    expect(DECLARED).toHaveLength(5);
    for (const entry of DECLARED) {
      expect(entry.verifiedManualRoute?.coverageType, entry.slug).toBe("STATUTORY");
      expect(entry.verifiedManualRoute?.coverageRequiresLegalReview, entry.slug).toBe(
        false
      );
      expect(entry.verifiedManualRoute?.legalRuleKey, entry.slug).toBeTruthy();
      expect(entry.routeSeed?.status, entry.slug).toBe("REVIEWED");
      expect(entry.routeSeed?.channel, entry.slug).toBe("POSTAL");
      expect(entry.routeSeed?.jurisdictionCode, entry.slug).toBe("DE");
      expect(entry.routeSeed?.legalRuleKey, entry.slug).toBe(
        entry.verifiedManualRoute?.legalRuleKey
      );
      expect(entry.routeSeed?.templateKey, entry.slug).toBeTruthy();
    }
    const bySlug = new Map(DECLARED.map((entry) => [entry.slug, entry.routeSeed]));
    expect(bySlug.get("acxiom-deutschland")).toMatchObject({
      requestType: "SUPPRESSION",
      templateKey: "de.postal-suppression",
      legalRuleKey: "gdpr-objection-and-consent-withdrawal",
      matchingDetail: "postalAddress",
    });
    expect(bySlug.get("az-direct")).toMatchObject({
      requestType: "SUPPRESSION",
      templateKey: "de.postal-suppression",
      matchingDetail: "postalAddress",
    });
    expect(bySlug.get("deutsche-post-direkt")).toMatchObject({
      requestType: "SUPPRESSION",
      templateKey: "de.postal-suppression",
      matchingDetail: "postalAddress",
    });
    expect(bySlug.get("jannausch-dialogmarketing")).toMatchObject({
      requestType: "ACCESS",
      templateKey: "de.postal-address-publisher-access",
      legalRuleKey: "gdpr-access-rectification-erasure",
      matchingDetail: "companyName",
    });
    expect(bySlug.get("media-information-systems-deutschland")).toMatchObject({
      requestType: "DELETION",
      templateKey: "de.postal-marketing-erasure",
      legalRuleKey: "gdpr-access-rectification-erasure",
      matchingDetail: "postalAddress",
    });
    // Amended R4: original review references are kept (no fresh legal review
    // is implied) — suppression pilot 2026-12-09, postal rights 2026-12-10.
    expect(
      DECLARED.find((entry) => entry.slug === "jannausch-dialogmarketing")
        ?.verifiedManualRoute?.reviewedAt
    ).toBe("2026-12-10T00:00:00.000Z");
    expect(
      DECLARED.find((entry) => entry.slug === "acxiom-deutschland")?.verifiedManualRoute
        ?.reviewedAt
    ).toBe("2026-12-09T00:00:00.000Z");
  });
});

describe("sourcedBrokerSeedData legacy payload shape (satellite foundation)", () => {
  it("emits no satellite review keys inside jurisdictionCoverage.create", () => {
    for (const entry of [...GERMANY_ENTRIES, SYNTHETIC_UNREVIEWED]) {
      const rows = sourcedBrokerSeedData(entry).jurisdictionCoverage.create;
      expect(rows.length, entry.slug).toBe(entry.coverageCodes.length);
      for (const row of rows) {
        for (const key of SATELLITE_KEYS) {
          expect(
            Object.keys(row),
            `${entry.slug} emitted ${key} in the legacy payload`
          ).not.toContain(key);
        }
      }
    }
  });

  it("keeps the exact base coverage row key set for reviewed Germany entries", () => {
    for (const entry of GERMANY_ENTRIES) {
      const rows = sourcedBrokerSeedData(entry).jurisdictionCoverage.create;
      expect(rows).toHaveLength(1);
      expect(Object.keys(rows[0]!).sort()).toEqual(
        [
          "code",
          "confidence",
          "coverageType",
          "isActive",
          "notes",
          "supportedRequestTypes",
        ].sort()
      );
      expect(rows[0]).toMatchObject({
        code: "DE",
        coverageType: "STATUTORY",
        isActive: true,
        supportedRequestTypes: entry.supportedRequestTypes,
      });
    }
  });
});

describe("sourcedBrokerCoverageReviewData (separate satellite helper)", () => {
  it("returns the Q1 review package for the five Germany declarations", () => {
    for (const entry of GERMANY_ENTRIES) {
      const declarations = sourcedBrokerCoverageReviewData(entry);
      expect(declarations, entry.slug).toHaveLength(entry.coverageCodes.length);
      expect(declarations[0]).toMatchObject({
        code: "DE",
        requiresLegalReview: false,
        reviewedBy: "Brokermogger source review",
        sourceUrl: entry.sourceUrl,
      });
      expect(declarations[0]?.reviewedAt).toEqual(
        new Date(entry.verifiedManualRoute!.reviewedAt)
      );
    }
  });

  it("returns no declarations for unreviewed entries (absence is the default)", () => {
    expect(sourcedBrokerCoverageReviewData(SYNTHETIC_UNREVIEWED)).toEqual([]);
  });
});

describe("R3 research note enrichments (notes only)", () => {
  it("records the AZ Direct processing time and email channel note", () => {
    const azDirect = GERMANY_BROKER_PILOT.find((entry) => entry.slug === "az-direct");
    expect(azDirect?.instructions).toContain("datenschutz@az-direct.com");
    expect(azDirect?.instructions).toMatch(/1–2 weeks/);
    expect(azDirect?.verifiedManualRoute.verificationNote).toContain(
      "datenschutz@az-direct.com"
    );
  });

  it("records the Acxiom HBDI Wiesbaden authority note", () => {
    const acxiom = GERMANY_BROKER_PILOT.find(
      (entry) => entry.slug === "acxiom-deutschland"
    );
    expect(acxiom?.verifiedManualRoute.verificationNote).toContain("HBDI");
    expect(acxiom?.verifiedManualRoute.verificationNote).toContain("65021 Wiesbaden");
  });

  it("records the Deutsche Post Direkt PDF date and citation nuance", () => {
    const dpd = GERMANY_BROKER_PILOT.find(
      (entry) => entry.slug === "deutsche-post-direkt"
    );
    expect(dpd?.verifiedManualRoute.verificationNote).toContain("Stand: 06.12.2021");
    expect(dpd?.verifiedManualRoute.verificationNote).toContain("21(III)");
  });

  it("refreshes the Jannausch source title and names LDI NRW", () => {
    const jannausch = GERMANY_POSTAL_RIGHTS_BROKERS.find(
      (entry) => entry.slug === "jannausch-dialogmarketing"
    );
    expect(jannausch?.sourceTitle).toContain("Stand: Oktober 2026");
    expect(jannausch?.verifiedManualRoute.verificationNote).toContain("LDI NRW");
    expect(jannausch?.verifiedManualRoute.verificationNote).toContain("40213 Düsseldorf");
  });

  it("refreshes the Media Information Systems source title and names BayLDA", () => {
    const mis = GERMANY_POSTAL_RIGHTS_BROKERS.find(
      (entry) => entry.slug === "media-information-systems-deutschland"
    );
    expect(mis?.sourceTitle).toContain("Stand: 25.07.2025");
    expect(mis?.sourceTitle).toContain("2026-11-18");
    expect(mis?.verifiedManualRoute.verificationNote).toContain("BayLDA");
    expect(mis?.verifiedManualRoute.verificationNote).toContain("91504 Ansbach");
  });
});
