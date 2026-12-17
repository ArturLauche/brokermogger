/**
 * Integration tests for the catalogue install engine (lib/catalogue/install.ts).
 *
 * The end-to-end first-run flow through the instance-admin wrapper (permission,
 * audit, checklist, readiness rows) is covered by
 * tests/integration/setup/firstRunBootstrap.test.ts. This file covers the
 * engine-level guarantees: read-only planning, fingerprint-stable idempotency
 * and conflict detection when a shipped broker slug is already occupied.
 */
import { describe, expect, it } from "vitest";

import {
  applyCatalogueInstall,
  getCatalogueInstallStatus,
  planCatalogueInstall,
  resolveCatalogueTarget,
} from "@/lib/catalogue/install";
import { REAL_BROKER_DRAFTS } from "@/prisma/seeds/data/real-brokers";

import { testPrisma } from "../../helpers/db";
import { TEST_DATABASE_URL } from "../../setup/integration-env";

async function catalogueRowCounts() {
  const [
    jurisdictions,
    legalRules,
    legalRuleVersions,
    templates,
    templateVersions,
    settings,
    brokers,
    contactMethods,
    coverages,
    seedSources,
  ] = await Promise.all([
    testPrisma.jurisdiction.count(),
    testPrisma.legalRule.count(),
    testPrisma.legalRuleVersion.count(),
    testPrisma.requestTemplate.count(),
    testPrisma.requestTemplateVersion.count(),
    testPrisma.systemSetting.count(),
    testPrisma.broker.count(),
    testPrisma.brokerContactMethod.count(),
    testPrisma.brokerJurisdictionCoverage.count(),
    testPrisma.brokerSeedSource.count(),
  ]);
  return {
    jurisdictions,
    legalRules,
    legalRuleVersions,
    templates,
    templateVersions,
    settings,
    brokers,
    contactMethods,
    coverages,
    seedSources,
  };
}

describe("catalogue install engine", () => {
  it("plans read-only and converges with a stable content fingerprint", async () => {
    const target = await resolveCatalogueTarget(testPrisma, TEST_DATABASE_URL);
    expect(target.label).toMatch(/^db-[a-f0-9]{12}$/);

    const before = await catalogueRowCounts();
    const plan = await planCatalogueInstall(testPrisma, target);
    expect(plan.state).toBe("empty");
    expect(plan.wouldChange).toBe(true);
    expect(plan.target).toBe(target.label);
    // Planning never writes.
    expect(await catalogueRowCounts()).toEqual(before);

    const applied = await applyCatalogueInstall(testPrisma, target);
    expect(applied.status).toBe("applied");
    expect(applied.changed).toBe(true);
    expect(applied.conflicts).toEqual([]);
    expect((await getCatalogueInstallStatus(testPrisma)).state).toBe("installed");

    // Second run: no duplicates, stable fingerprint, no changes.
    const snapshot = await catalogueRowCounts();
    const again = await applyCatalogueInstall(testPrisma, target);
    expect(again.status).toBe("already-current");
    expect(again.changed).toBe(false);
    expect(again.fingerprint).toBe(applied.fingerprint);
    expect(await catalogueRowCounts()).toEqual(snapshot);
  });

  it("reports a conflict when a shipped broker slug is occupied by demo data", async () => {
    const occupiedSlug = REAL_BROKER_DRAFTS[0]!.slug;
    await testPrisma.broker.create({
      data: {
        slug: occupiedSlug,
        legalName: "Fictional practice entry",
        category: "ADTECH_AUDIENCE_DATA",
        isDemoData: true,
        productionSendingEnabled: false,
      },
    });

    const target = await resolveCatalogueTarget(testPrisma, TEST_DATABASE_URL);
    const result = await applyCatalogueInstall(testPrisma, target);
    expect(result.status).toBe("conflict");
    expect(result.conflicts.some((conflict) => conflict.includes("demo data"))).toBe(
      true
    );
    expect(result.conflicts.some((conflict) => conflict.includes(occupiedSlug))).toBe(
      true
    );

    // The occupying demo row is left untouched; the reviewed entry was not installed.
    const occupant = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: occupiedSlug },
    });
    expect(occupant).toMatchObject({
      isDemoData: true,
      legalName: "Fictional practice entry",
    });
    expect((await getCatalogueInstallStatus(testPrisma)).state).toBe("partial");
  });
});
