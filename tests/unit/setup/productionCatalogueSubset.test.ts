/**
 * Pins the production-safe catalogue subset that the first-run install may
 * write (shared contract item 1): the prisma/seeds/* writers minus demo data.
 *
 * These are pure data invariants over the shipped seed data, so they run
 * without a database and independently of agent 2's engine implementation.
 * The integration suite (tests/integration/setup/firstRunBootstrap.test.ts)
 * asserts the same invariants against the real install run.
 */
import { describe, expect, it } from "vitest";

import { ALL_SETTINGS } from "@/lib/config/systemSettings";
import { DEMO_BROKERS } from "@/prisma/seeds/data/brokers";
import { JURISDICTIONS } from "@/prisma/seeds/data/jurisdictions";
import { LEGAL_RULES } from "@/prisma/seeds/data/legal-rules";
import { REAL_BROKER_DRAFTS } from "@/prisma/seeds/data/real-brokers";
import { REQUEST_TEMPLATES } from "@/prisma/seeds/data/templates";
import { sourcedBrokerSeedData } from "@/prisma/seeds/realBrokers";

// prisma/seeds/demoUsers.ts keeps this list module-private; the production
// install must never create these accounts.
const DEMO_USER_EMAILS = [
  "admin@example.invalid",
  "maintainer@example.invalid",
  "user@example.invalid",
];

const FICTIONAL_HOST = /\.(example|invalid|test)$|^localhost$/i;

function hostOf(url: string): string {
  return new URL(url).hostname.toLowerCase();
}

describe("production-safe catalogue subset", () => {
  it("materializes every sourced real-broker draft without demo or sending flags", () => {
    expect(REAL_BROKER_DRAFTS.length).toBeGreaterThan(0);
    for (const entry of REAL_BROKER_DRAFTS) {
      const data = sourcedBrokerSeedData(entry);
      expect(data.isDemoData).toBe(false);
      expect(data.productionSendingEnabled).toBe(false);
      expect(data.productionUnsafeFlag).toBe(false);
    }
  });

  it("activates only reviewed manual routes and keeps unreviewed drafts inactive", () => {
    for (const entry of REAL_BROKER_DRAFTS) {
      const data = sourcedBrokerSeedData(entry);
      const contact = data.contactMethods.create;
      if (entry.verifiedManualRoute) {
        expect(data.verificationStatus).toBe("REQUEST_METHOD_VERIFIED");
        expect(data.isActive).toBe(true);
        expect(data.lastVerifiedAt).toEqual(
          new Date(entry.verifiedManualRoute.reviewedAt)
        );
        expect(contact.isVerified).toBe(true);
        expect(contact.verifiedAt).toEqual(
          new Date(entry.verifiedManualRoute.reviewedAt)
        );
      } else {
        expect(data.verificationStatus).toBe("SOURCE_FOUND");
        expect(data.isActive).toBe(false);
        expect(data.lastVerifiedAt).toBeNull();
        expect(contact.isVerified).toBe(false);
      }
    }
  });

  it("never addresses a fictional recipient from the production subset", () => {
    for (const entry of REAL_BROKER_DRAFTS) {
      const urls = [entry.websiteUrl, entry.sourceUrl, entry.portalUrl];
      for (const url of urls) {
        expect(hostOf(url)).not.toMatch(FICTIONAL_HOST);
      }
      for (const source of entry.additionalSources ?? []) {
        expect(hostOf(source.url)).not.toMatch(FICTIONAL_HOST);
      }
    }
  });

  it("shares no slug with the fictional demo brokers", () => {
    const demoSlugs = new Set(DEMO_BROKERS.map((broker) => broker.slug));
    for (const entry of REAL_BROKER_DRAFTS) {
      expect(demoSlugs.has(entry.slug)).toBe(false);
    }
  });

  it("contains no demo account anywhere in the production seed data", () => {
    const productionData = [
      JURISDICTIONS,
      LEGAL_RULES,
      REQUEST_TEMPLATES,
      REAL_BROKER_DRAFTS,
      ALL_SETTINGS,
    ];
    const serialized = JSON.stringify(productionData);
    for (const email of DEMO_USER_EMAILS) {
      expect(serialized).not.toContain(email);
    }
  });
});
