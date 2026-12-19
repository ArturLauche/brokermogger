/**
 * First-run bootstrap regression tests (QA agent 4 of 4).
 *
 * Written against the implemented contract:
 * - lib/catalogue/install.ts: resolveCatalogueTarget, planCatalogueInstall,
 *   getCatalogueInstallStatus, applyCatalogueInstall (engine, PrismaClient
 *   parameter, no audit of its own).
 * - lib/db/repositories/catalogueInstall.ts: applyReviewedCatalogueInstall
 *   (instance-admin wrapper, writes the "admin.catalogue_installed" audit
 *   event when the apply changed something and recovers a lost audit event on
 *   the next no-op run without double-writing).
 * - lib/db/repositories/instanceReadiness.ts: listInstanceReadiness,
 *   getSetupChecklist.
 *
 * The production-safe subset is the prisma/seeds/* writers minus demo data
 * (jurisdictions, legal rules, templates, system settings, sourced real-broker
 * drafts). The reviewed route exercised below is LiveRamp US-CA OPT_OUT
 * (verifiedManualRoute, PRIVACY_PORTAL_URL contact -> WEB_FORM channel).
 */
import { describe, expect, it } from "vitest";

import { isAuditAction } from "@/lib/audit/actions";
import { verifyAuditChain } from "@/lib/audit/service";
import {
  applyCatalogueInstall,
  getCatalogueInstallStatus,
  planCatalogueInstall,
  resolveCatalogueTarget,
} from "@/lib/catalogue/install";
import { applyReviewedCatalogueInstall } from "@/lib/db/repositories/catalogueInstall";
import {
  getSetupChecklist,
  listInstanceReadiness,
} from "@/lib/db/repositories/instanceReadiness";
import { DEMO_BROKERS } from "@/prisma/seeds/data/brokers";

import { testActor } from "../../helpers/actor";
import { testPrisma } from "../../helpers/db";
import { TEST_DATABASE_URL } from "../../setup/integration-env";

const admin = testActor("synthetic-first-run-admin", "INSTANCE_ADMIN");
const DEMO_USER_EMAILS = [
  "admin@example.invalid",
  "maintainer@example.invalid",
  "user@example.invalid",
];
const DEMO_BROKER_SLUGS = DEMO_BROKERS.map((broker) => broker.slug);

/** Row counts over every table the install may write, plus users and audit. */
async function catalogueCounts() {
  const [
    jurisdictions,
    legalRules,
    legalRuleVersions,
    templates,
    templateVersions,
    brokers,
    aliases,
    contactMethods,
    coverages,
    seedSources,
    settings,
    users,
    audit,
  ] = await Promise.all([
    testPrisma.jurisdiction.count(),
    testPrisma.legalRule.count(),
    testPrisma.legalRuleVersion.count(),
    testPrisma.requestTemplate.count(),
    testPrisma.requestTemplateVersion.count(),
    testPrisma.broker.count(),
    testPrisma.brokerAlias.count(),
    testPrisma.brokerContactMethod.count(),
    testPrisma.brokerJurisdictionCoverage.count(),
    testPrisma.brokerSeedSource.count(),
    testPrisma.systemSetting.count(),
    testPrisma.user.count(),
    testPrisma.auditLog.count(),
  ]);
  return {
    jurisdictions,
    legalRules,
    legalRuleVersions,
    templates,
    templateVersions,
    brokers,
    aliases,
    contactMethods,
    coverages,
    seedSources,
    settings,
    users,
    audit,
  };
}

/** The readiness row for the reviewed LiveRamp US-CA opt-out route. */
function reviewedRouteRow(rows: Awaited<ReturnType<typeof listInstanceReadiness>>) {
  return rows.find(
    (row) => row.jurisdictionCode === "US-CA" && row.requestType === "OPT_OUT"
  );
}

describe("self-hosting first-run bootstrap", () => {
  it("plans an empty catalogue, applies once and re-applies idempotently without demo data", async () => {
    // The integration setup truncates every application table before each test.
    expect(await testPrisma.jurisdiction.count()).toBe(0);
    expect(await testPrisma.broker.count()).toBe(0);

    const target = await resolveCatalogueTarget(testPrisma, TEST_DATABASE_URL);
    expect(target.label).toMatch(/^db-[a-f0-9]{12}$/);

    // Dry-run plan: state empty, would change, and writes nothing.
    const plan = await planCatalogueInstall(testPrisma, target);
    expect(plan.state).toBe("empty");
    expect(plan.wouldChange).toBe(true);
    expect(plan.target).toBe(target.label);
    expect(plan.steps.map((step) => step.key)).toEqual([
      "jurisdictions",
      "legal-rules",
      "templates",
      "settings",
      "real-brokers",
    ]);
    expect(await catalogueCounts()).toMatchObject({
      jurisdictions: 0,
      brokers: 0,
      settings: 0,
      users: 0,
      audit: 0,
    });
    expect((await getCatalogueInstallStatus(testPrisma)).state).toBe("empty");

    // No jurisdictions yet, so no readiness rows can exist.
    expect(await listInstanceReadiness(admin)).toEqual([]);

    // The checklist marks the catalogue as missing.
    const beforeChecklist = await getSetupChecklist(admin);
    const catalogueBefore = beforeChecklist.find(
      (item) => item.id === "catalogue-installed"
    );
    expect(catalogueBefore?.status).toBe("missing");

    // Apply once through the instance-admin wrapper (permission + audit).
    const applied = await applyReviewedCatalogueInstall(admin);
    expect(applied.status).toBe("applied");
    expect(applied.changed).toBe(true);
    expect(applied.conflicts).toEqual([]);
    expect((await getCatalogueInstallStatus(testPrisma)).state).toBe("installed");

    // Exactly one audit event, using a canonical action constant.
    const auditRows = await testPrisma.auditLog.findMany({
      select: { action: true, resourceType: true, actorUserId: true },
    });
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]).toMatchObject({
      action: "admin.catalogue_installed",
      resourceType: "instance",
      actorUserId: admin.userId,
    });
    expect(isAuditAction(auditRows[0]!.action)).toBe(true);

    // Hard safety invariants: no demo users, no fictional or demo brokers,
    // no demo seed sources, no production sending enabled anywhere.
    expect(await testPrisma.user.count()).toBe(0);
    expect(
      await testPrisma.user.count({ where: { email: { in: DEMO_USER_EMAILS } } })
    ).toBe(0);
    expect(await testPrisma.broker.count({ where: { isDemoData: true } })).toBe(0);
    expect(
      await testPrisma.broker.count({ where: { slug: { in: DEMO_BROKER_SLUGS } } })
    ).toBe(0);
    expect(await testPrisma.brokerSeedSource.count({ where: { isDemo: true } })).toBe(0);
    expect(
      await testPrisma.broker.count({ where: { productionSendingEnabled: true } })
    ).toBe(0);

    // The reviewed real-broker route is installed active and verified.
    const liveramp = await testPrisma.broker.findUniqueOrThrow({
      where: { slug: "liveramp" },
    });
    expect(liveramp).toMatchObject({
      isDemoData: false,
      isActive: true,
      verificationStatus: "REQUEST_METHOD_VERIFIED",
      productionSendingEnabled: false,
      productionUnsafeFlag: false,
    });

    // Readiness rows flip for the reviewed route: a reviewed manual route is
    // ready even while instance email sending is off.
    const rows = await listInstanceReadiness(admin);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.jurisdictionName.length).toBeGreaterThan(0);
      expect(row.reason.length).toBeGreaterThan(0);
      if (row.status === "ready" || row.status === "jurisdiction-inactive") {
        expect(row.fixHref).toBeNull();
      } else {
        // Contract: fixHref deep-links to the admin screen that fixes the gap.
        expect(row.fixHref).toMatch(/^\/admin\//);
      }
    }
    const reviewed = reviewedRouteRow(rows);
    expect(reviewed).toMatchObject({
      status: "ready",
      channel: "WEB_FORM",
      fixHref: null,
    });
    // No fictional broker may appear in any readiness row.
    const demoNames = new Set(DEMO_BROKERS.map((broker) => broker.legalName));
    expect(rows.some((row) => row.brokerName && demoNames.has(row.brokerName))).toBe(
      false
    );
    // Unreviewed sourced drafts stay inactive even after catalogue installation.
    expect(
      await testPrisma.broker.count({ where: { isActive: false, isDemoData: false } })
    ).toBeGreaterThan(0);

    // The checklist now reports the catalogue as installed; the sending
    // switches remain action-required in the test environment.
    const afterChecklist = await getSetupChecklist(admin);
    const byId = new Map(afterChecklist.map((item) => [item.id, item]));
    expect(byId.get("catalogue-installed")?.status).toBe("ok");
    expect(byId.get("schema-migrated")?.status).toBe("ok");
    expect(byId.get("instance-sending-switch")?.status).toBe("action-required");
    expect(byId.get("deployment-sending-flag")?.status).toBe("action-required");

    // Re-apply through the wrapper: no duplicates, no second audit event.
    const snapshot = await catalogueCounts();
    const again = await applyReviewedCatalogueInstall(admin);
    expect(again.status).toBe("already-current");
    expect(again.changed).toBe(false);
    expect(await catalogueCounts()).toEqual(snapshot);
    expect(await verifyAuditChain()).toMatchObject({ valid: true });
  });

  it("recovers a lost install audit on the next no-op run without double-writing", async () => {
    const target = await resolveCatalogueTarget(testPrisma, TEST_DATABASE_URL);

    // Install through the engine only: the data commits without its audit
    // event, the failure mode where the process dies between the commit and
    // the audit append (the audit is written after the apply commits).
    const applied = await applyCatalogueInstall(testPrisma, target);
    expect(applied.changed).toBe(true);
    expect(await testPrisma.auditLog.count()).toBe(0);

    // The next no-op run through the wrapper notices the missing evidence and
    // writes exactly one recovered event for the same content fingerprint.
    const recovered = await applyReviewedCatalogueInstall(admin);
    expect(recovered.changed).toBe(false);
    const auditRows = await testPrisma.auditLog.findMany({
      select: { action: true, metadata: true },
    });
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]!.action).toBe("admin.catalogue_installed");
    expect(auditRows[0]!.metadata).toMatchObject({
      recovered: true,
      fingerprint: applied.fingerprint.slice(0, 16),
    });

    // A further no-op run finds the existing event and writes nothing.
    const again = await applyReviewedCatalogueInstall(admin);
    expect(again.changed).toBe(false);
    expect(await testPrisma.auditLog.count()).toBe(1);
    expect(await verifyAuditChain()).toMatchObject({ valid: true });
  });

  it("aborts mid-apply on a database failure and the re-run converges without false readiness", async () => {
    const target = await resolveCatalogueTarget(testPrisma, TEST_DATABASE_URL);

    // Failure injection follows the pattern in
    // tests/integration/seed/catalogueUpgrade.test.ts: a trigger aborts the
    // broker write partway through the apply. The writers own their
    // transactions, so the earlier steps stay committed (partial state).
    await testPrisma.$executeRaw`
      CREATE FUNCTION reject_first_run_install() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'synthetic install failure'; END; $$
    `;
    await testPrisma.$executeRaw`
      CREATE TRIGGER reject_first_run_install BEFORE INSERT ON "Broker"
      FOR EACH ROW EXECUTE FUNCTION reject_first_run_install()
    `;
    try {
      await expect(applyCatalogueInstall(testPrisma, target)).rejects.toThrow(
        /synthetic install failure/
      );

      // Safety invariants hold even for the interrupted install.
      expect(await testPrisma.user.count()).toBe(0);
      expect(await testPrisma.broker.count({ where: { isDemoData: true } })).toBe(0);

      // The interrupted install is partial, not installed.
      expect((await getCatalogueInstallStatus(testPrisma)).state).toBe("partial");

      // A partial install must not produce false readiness: while the broker
      // rows are missing, the reviewed route cannot report ready.
      const interrupted = await listInstanceReadiness(admin);
      expect(
        interrupted.some((row) => row.brokerName === "LiveRamp" && row.status === "ready")
      ).toBe(false);
      const optOutRow = interrupted.find(
        (row) => row.jurisdictionCode === "US-CA" && row.requestType === "OPT_OUT"
      );
      expect(optOutRow).toMatchObject({
        status: "missing-broker-route",
        brokerName: null,
      });
    } finally {
      await testPrisma.$executeRaw`DROP TRIGGER reject_first_run_install ON "Broker"`;
      await testPrisma.$executeRaw`DROP FUNCTION reject_first_run_install()`;
    }

    // The re-run converges on the fully installed state.
    const retried = await applyCatalogueInstall(testPrisma, target);
    expect(retried.status).toBe("applied");
    expect((await getCatalogueInstallStatus(testPrisma)).state).toBe("installed");

    const rows = await listInstanceReadiness(admin);
    expect(reviewedRouteRow(rows)).toMatchObject({ status: "ready" });

    // A further re-run is a no-op: no duplicates, stable content fingerprint.
    const snapshot = await catalogueCounts();
    const again = await applyCatalogueInstall(testPrisma, target);
    expect(again.status).toBe("already-current");
    expect(again.changed).toBe(false);
    expect(await catalogueCounts()).toEqual(snapshot);
  });

  it("reports operator-deactivated shipped rows as missing and never reactivates them", async () => {
    const target = await resolveCatalogueTarget(testPrisma, TEST_DATABASE_URL);
    await applyCatalogueInstall(testPrisma, target);
    expect((await getCatalogueInstallStatus(testPrisma)).state).toBe("installed");

    // Deactivate one shipped row per entity the way an operator would. The
    // install must report these as missing instead of claiming the catalogue
    // is installed while the readiness matrix shows the gap.
    const jurisdiction = await testPrisma.jurisdiction.findFirstOrThrow({
      where: { code: "DE" },
    });
    const rule = await testPrisma.legalRule.findFirstOrThrow({
      where: { jurisdictionId: jurisdiction.id },
    });
    const template = await testPrisma.requestTemplate.findFirstOrThrow({});
    await testPrisma.jurisdiction.update({
      where: { id: jurisdiction.id },
      data: { isActive: false },
    });
    await testPrisma.legalRule.update({
      where: { id: rule.id },
      data: { isActive: false },
    });
    await testPrisma.requestTemplate.update({
      where: { id: template.id },
      data: { isActive: false },
    });

    const status = await getCatalogueInstallStatus(testPrisma);
    expect(status.state).toBe("partial");
    expect(status.steps.find((step) => step.key === "jurisdictions")?.missing).toContain(
      "DE"
    );
    expect(status.steps.find((step) => step.key === "legal-rules")?.missing).toContain(
      `DE/${rule.key}`
    );
    expect(status.steps.find((step) => step.key === "templates")?.missing).toContain(
      template.key
    );

    // Re-applying converges but must not silently reactivate the operator's
    // decision; the conflict output tells the admin what is still missing.
    const reapplied = await applyCatalogueInstall(testPrisma, target);
    expect(reapplied.status).toBe("conflict");
    expect(reapplied.conflicts.join(" ")).toMatch(/still missing/);
    expect(
      await testPrisma.jurisdiction.findUniqueOrThrow({ where: { id: jurisdiction.id } })
    ).toMatchObject({ isActive: false });
    expect(
      await testPrisma.legalRule.findUniqueOrThrow({ where: { id: rule.id } })
    ).toMatchObject({ isActive: false });
    expect(
      await testPrisma.requestTemplate.findUniqueOrThrow({ where: { id: template.id } })
    ).toMatchObject({ isActive: false });
    expect((await getCatalogueInstallStatus(testPrisma)).state).toBe("partial");
  });

  it("keeps intentionally inactive shipped broker drafts installed and surfaces deactivation per route", async () => {
    const target = await resolveCatalogueTarget(testPrisma, TEST_DATABASE_URL);
    await applyCatalogueInstall(testPrisma, target);

    // Most shipped broker entries are sourced drafts imported inactive for
    // individual operator opt-in; they still count as installed catalogue rows.
    expect(
      await testPrisma.broker.count({ where: { isActive: false, isDemoData: false } })
    ).toBeGreaterThan(0);
    expect((await getCatalogueInstallStatus(testPrisma)).state).toBe("installed");

    // Deactivating every active broker covering US-CA OPT_OUT is a per-route
    // readiness gap with a fix link, not a catalogue install gap.
    await testPrisma.broker.updateMany({
      where: {
        isActive: true,
        isDemoData: false,
        jurisdictionCoverage: {
          some: {
            jurisdiction: { code: "US-CA" },
            supportedRequestTypes: { has: "OPT_OUT" },
          },
        },
      },
      data: { isActive: false },
    });
    expect((await getCatalogueInstallStatus(testPrisma)).state).toBe("installed");
    const rows = await listInstanceReadiness(admin);
    expect(reviewedRouteRow(rows)).toMatchObject({
      status: "missing-broker-route",
    });
    expect(reviewedRouteRow(rows)?.fixHref).toMatch(/^\/admin\/brokers\//);
  });

  it("keeps the checklist contract shape and rejects non-admin actors", async () => {
    const items = await getSetupChecklist(admin);
    expect(items.map((item) => item.id)).toEqual([
      "schema-migrated",
      "catalogue-installed",
      "first-admin-account",
      "email-provider",
      "instance-sending-switch",
      "deployment-sending-flag",
    ]);
    for (const item of items) {
      expect(item.label.length).toBeGreaterThan(0);
      expect(["ok", "missing", "action-required"]).toContain(item.status);
      expect(typeof item.detail).toBe("string");
      expect(item.fixHref === null || typeof item.fixHref === "string").toBe(true);
      expect(item.command === null || typeof item.command === "string").toBe(true);
    }

    // All three entry points enforce instance-admin permission through
    // lib/permissions/policy.ts (ForbiddenError, code FORBIDDEN).
    const user = testActor("synthetic-first-run-user", "USER");
    await expect(listInstanceReadiness(user)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(getSetupChecklist(user)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(applyReviewedCatalogueInstall(user)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    // A denied apply must not have written anything.
    expect(await testPrisma.broker.count()).toBe(0);
    expect(await testPrisma.auditLog.count()).toBe(0);
  });
});
