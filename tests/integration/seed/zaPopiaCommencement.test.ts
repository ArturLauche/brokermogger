/**
 * Option-A ZA POPIA commencement-evidence correction flow (integration).
 *
 * Simulates the cherry-pick upgrade on a disposable schema: an installation
 * that seeded the pre-evidence ZA v1 (shared initial change note, regulator
 * homepage source only) reseeds after the R.21/GG 43461 evidence capture and
 * must get an enriched v2 at the SAME effectiveFrom (2021-07-01, the
 * conservative compatibility date) with v1 intact as SUPERSEDED, exactly one
 * PUBLISHED row, the catalog serving v2, an idempotent second reseed, and
 * historical requests/snapshots keeping the original legalRuleVersionId.
 * The back-dated correction (options B/C) is out of scope and remains blocked
 * pending legal/maintainer design; effectiveFrom is deliberately unchanged.
 *
 * Needs postgres-test on port 5433; the orchestrator runs it serialized via
 * `npm run test:integration` after cherry-pick.
 */
import { describe, expect, it } from "vitest";

import { seedLegalRules } from "@/prisma/seeds/legalRules";
import { LEGAL_RULES } from "@/prisma/seeds/data/legal-rules";
import {
  invalidateCatalogCache,
  listPublishedLegalRules,
} from "@/lib/db/repositories/catalog";
import { testPrisma } from "../../helpers/db";
import { workflowFixture } from "../../helpers/workflow";
import { updateOwnedProfile } from "@/lib/db/repositories/profiles";
import { generateRequests } from "@/lib/requests/lifecycle";
import { getOwnedRequest } from "@/lib/db/repositories/requests";

const PROCLAMATION_R21_URL =
  "https://inforegulator.org.za/wp-content/uploads/2020/07/20200622-gg43461-rg11136-pr21-POPIAsections.pdf";

describe("ZA POPIA commencement evidence correction flow", () => {
  it("supersedes the pre-evidence ZA v1 with an enriched v2 at the same effectiveFrom without rewriting history", async () => {
    const rule = LEGAL_RULES.find((row) => row.key === "za-popia-data-subject-rights")!;
    const enriched = rule.versions[0]!;
    // Synthetic pre-enrichment v1, exactly as shipped before the evidence
    // capture: the shared initial change note and only the regulator homepage.
    const originalV1 = {
      ...enriched,
      additionalSources: [
        {
          title: "Information Regulator (South Africa)",
          url: "https://inforegulator.org.za/",
        },
      ],
      changeNotes:
        "Initial primary-source statutory pack. Requires independent counsel review for sector exemptions and territorial scope.",
    };
    let historicalId: string;
    let requestId: string;
    let actor: Awaited<ReturnType<typeof workflowFixture>>["actor"];
    try {
      rule.versions[0] = originalV1;
      const f = await workflowFixture({ catalogue: "all" });
      actor = f.actor;
      await updateOwnedProfile(actor, f.profile.id, {
        displayName: "My profile",
        legalName: "Alex Sample",
        contactEmail: "alex@example.org",
        countryCode: "ZA",
        region: null,
        residencyConfirmed: true,
      });
      const za = await testPrisma.jurisdiction.findUniqueOrThrow({
        where: { code: "ZA" },
      });
      await testPrisma.brokerJurisdictionCoverage.create({
        data: {
          brokerId: f.brokers[0]!.id,
          jurisdictionId: za.id,
        },
      });
      const generated = await generateRequests(actor, {
        ...f.input,
        requestType: "ACCESS",
      });
      requestId = generated.requestIds[0]!;
      historicalId = (await getOwnedRequest(actor, requestId)).legalRuleVersionId!;
    } finally {
      rule.versions[0] = enriched;
    }
    // The reseed after the evidence capture appends v2; it never rewrites v1.
    await seedLegalRules(testPrisma);
    const versions = await testPrisma.legalRuleVersion.findMany({
      where: { legalRule: { key: rule.key } },
      orderBy: { version: "asc" },
    });
    expect(versions).toHaveLength(2);
    // Original v1 content remains intact and becomes SUPERSEDED.
    expect(versions[0]).toMatchObject({
      id: historicalId,
      version: 1,
      status: "SUPERSEDED",
    });
    expect(versions[0]!.changeNotes).toBe(originalV1.changeNotes);
    expect(versions[0]!.additionalSources).toEqual(originalV1.additionalSources);
    expect(versions[0]!.legalBasisText).toBe(enriched.legalBasisText);
    // Enriched v2 is PUBLISHED with the SAME effectiveFrom (option A: no
    // back-dated correction).
    expect(versions[1]).toMatchObject({ version: 2, status: "PUBLISHED" });
    expect(versions[1]!.effectiveFrom).toEqual(versions[0]!.effectiveFrom);
    expect(versions[1]!.effectiveFrom).toEqual(new Date("2021-07-01T00:00:00.000Z"));
    expect(versions[1]!.changeNotes).toBe(enriched.changeNotes);
    expect(versions[1]!.additionalSources).toEqual(enriched.additionalSources);
    expect(
      (versions[1]!.additionalSources as { url: string }[]).map((source) => source.url)
    ).toContain(PROCLAMATION_R21_URL);
    // Exactly one PUBLISHED row exists for the rule.
    expect(versions.filter((version) => version.status === "PUBLISHED")).toHaveLength(1);
    // The catalog serves v2 after cache invalidation.
    invalidateCatalogCache();
    const published = await listPublishedLegalRules();
    const zaRow = published.find((row) => row.legalRuleKey === rule.key);
    expect(zaRow?.legalRuleVersionId).toBe(versions[1]!.id);
    // Historical request and snapshot keep the original legalRuleVersionId.
    const history = await getOwnedRequest(actor!, requestId!);
    expect(history.legalRuleVersionId).toBe(historicalId!);
    expect(history.snapshots[0]!.legalRuleVersionId).toBe(historicalId!);
    // A second reseed adds no rows.
    await seedLegalRules(testPrisma);
    expect(
      await testPrisma.legalRuleVersion.count({ where: { legalRule: { key: rule.key } } })
    ).toBe(2);
  });
});
