/**
 * Unit tests for the pure readiness derivation in
 * lib/db/repositories/instanceReadiness.ts. All rows are synthetic; no
 * database and no network are involved.
 */
import { describe, expect, it } from "vitest";

import {
  deriveInstanceReadinessRows,
  deriveSetupChecklist,
  selectPublishedTemplate,
  type InstanceReadinessSnapshot,
  type ReadinessBrokerRow,
  type ReadinessJurisdictionRow,
  type ReadinessLegalRuleVersionRow,
  type ReadinessTemplateRow,
} from "@/lib/db/repositories/instanceReadiness";

const now = new Date("2026-12-01T12:00:00Z");

const jurisdiction: ReadinessJurisdictionRow = {
  id: "j1",
  code: "US-CA",
  name: "California",
  isActive: true,
  sortOrder: 10,
};

function ruleVersion(
  overrides: Partial<ReadinessLegalRuleVersionRow> = {}
): ReadinessLegalRuleVersionRow {
  return {
    legalRuleId: "rule-1",
    jurisdictionId: "j1",
    ruleIsActive: true,
    version: 1,
    status: "PUBLISHED",
    effectiveFrom: new Date("2023-01-01T00:00:00Z"),
    effectiveUntil: null,
    updatedAt: new Date("2026-09-30T00:00:00Z"),
    supportedRequestTypes: ["DELETION"],
    verificationRequirements: {},
    ...overrides,
  };
}

const verifiedEmailContact = {
  id: "method-1",
  type: "EMAIL" as const,
  value: "privacy@example.org",
  isActive: true,
  isVerified: true,
  isPreferred: true,
  priority: 10,
  verifiedAt: new Date("2026-10-01T00:00:00Z"),
  sourceUrl: "https://example.org/privacy",
  verificationNote: "Synthetic operator evidence; no external contact.",
};

const verifiedPortalContact = {
  ...verifiedEmailContact,
  id: "method-2",
  type: "PRIVACY_PORTAL_URL" as const,
  value: "https://example.org/opt-out",
};

function broker(overrides: Partial<ReadinessBrokerRow> = {}): ReadinessBrokerRow {
  return {
    id: "broker-1",
    slug: "synthetic-broker",
    legalName: "Synthetic Broker",
    isActive: true,
    isDemoData: false,
    deletedAt: null,
    productionSendingEnabled: false,
    productionUnsafeFlag: false,
    sourceUrl: "https://example.org/privacy",
    lastVerifiedAt: new Date("2026-10-01T00:00:00Z"),
    verificationStatus: "REQUEST_METHOD_VERIFIED",
    contactMethods: [verifiedEmailContact],
    jurisdictionCoverage: [
      {
        jurisdictionId: "j1",
        isActive: true,
        coverageType: "STATUTORY",
        supportedRequestTypes: ["DELETION"],
        jurisdiction: { isActive: true },
      },
    ],
    ...overrides,
  };
}

function template(overrides: Partial<ReadinessTemplateRow> = {}): ReadinessTemplateRow {
  return {
    id: "template-generic",
    key: "generic.deletion",
    requestType: "DELETION",
    channel: "EMAIL",
    jurisdictionId: null,
    isActive: true,
    deletedAt: null,
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    versions: [{ id: "v1", version: 1, status: "PUBLISHED", locale: "en" }],
    ...overrides,
  };
}

function snapshot(
  overrides: Partial<InstanceReadinessSnapshot> = {}
): InstanceReadinessSnapshot {
  return {
    now,
    jurisdictions: [jurisdiction],
    legalRuleVersions: [ruleVersion()],
    brokers: [],
    templates: [],
    emailEnabled: false,
    ...overrides,
  };
}

describe("deriveInstanceReadinessRows", () => {
  it("returns no rows without jurisdictions or published rules", () => {
    expect(deriveInstanceReadinessRows(snapshot({ jurisdictions: [] }))).toEqual([]);
    expect(deriveInstanceReadinessRows(snapshot({ legalRuleVersions: [] }))).toEqual([]);
  });

  it("emits no rows for inactive jurisdictions or inactive rules", () => {
    expect(
      deriveInstanceReadinessRows(
        snapshot({ jurisdictions: [{ ...jurisdiction, isActive: false }] })
      )
    ).toEqual([]);
    expect(
      deriveInstanceReadinessRows(
        snapshot({ legalRuleVersions: [ruleVersion({ ruleIsActive: false })] })
      )
    ).toEqual([]);
  });

  it("reports missing-broker-route without any broker", () => {
    const rows = deriveInstanceReadinessRows(snapshot());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      jurisdictionCode: "US-CA",
      requestType: "DELETION",
      status: "missing-broker-route",
      brokerName: null,
      channel: null,
      fixHref: "/admin/brokers",
    });
    expect(rows[0]!.reason.length).toBeGreaterThan(0);
  });

  it("never lists demo brokers as routes", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({ brokers: [broker({ isDemoData: true })] })
    );
    expect(rows[0]).toMatchObject({ status: "missing-broker-route", brokerName: null });
  });

  it("deep-links an unconfirmed sourced draft instead of calling it a route", () => {
    const draft = broker({
      jurisdictionCoverage: [
        {
          jurisdictionId: "j1",
          isActive: true,
          coverageType: "UNKNOWN",
          supportedRequestTypes: ["DELETION"],
          jurisdiction: { isActive: true },
        },
      ],
    });
    const rows = deriveInstanceReadinessRows(snapshot({ brokers: [draft] }));
    expect(rows[0]).toMatchObject({
      status: "missing-broker-route",
      brokerName: "Synthetic Broker",
      fixHref: "/admin/brokers/broker-1",
    });
    expect(rows[0]!.reason).toContain("not confirmed");
  });

  it("reports the activation blockers of a confirmed but unusable broker", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({ brokers: [broker({ contactMethods: [] })] })
    );
    expect(rows[0]).toMatchObject({
      status: "missing-broker-route",
      brokerName: "Synthetic Broker",
      fixHref: "/admin/brokers/broker-1",
    });
    expect(rows[0]!.reason).toContain("verified contact");
  });

  it("reports missing-template when no published letter exists", () => {
    const rows = deriveInstanceReadinessRows(snapshot({ brokers: [broker()] }));
    expect(rows[0]).toMatchObject({
      status: "missing-template",
      channel: "EMAIL",
      brokerName: "Synthetic Broker",
      fixHref: "/admin/templates",
    });
  });

  it("reports missing-approved-translation while a scoped letter is unpublished", () => {
    const scopedDraft = template({
      id: "template-scoped",
      key: "us-ca.deletion",
      jurisdictionId: "j1",
      versions: [{ id: "v2", version: 1, status: "DRAFT", locale: "en" }],
    });
    const rows = deriveInstanceReadinessRows(
      snapshot({ brokers: [broker()], templates: [template(), scopedDraft] })
    );
    expect(rows[0]).toMatchObject({
      status: "missing-approved-translation",
      fixHref: "/admin/templates/template-scoped",
    });
  });

  it("reports sending-disabled for an email route while instance sending is off", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({ brokers: [broker()], templates: [template()], emailEnabled: false })
    );
    expect(rows[0]).toMatchObject({
      status: "sending-disabled",
      channel: "EMAIL",
      fixHref: "/admin/settings",
    });
  });

  it("reports sending-disabled for the per-broker switch", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({
        brokers: [broker({ productionSendingEnabled: false })],
        templates: [template()],
        emailEnabled: true,
      })
    );
    expect(rows[0]).toMatchObject({
      status: "sending-disabled",
      fixHref: "/admin/brokers/broker-1",
    });
  });

  it("reports ready for an email route with all switches on", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({
        brokers: [broker({ productionSendingEnabled: true })],
        templates: [template()],
        emailEnabled: true,
      })
    );
    expect(rows[0]).toMatchObject({
      status: "ready",
      channel: "EMAIL",
      brokerName: "Synthetic Broker",
      fixHref: null,
    });
  });

  it("reports ready for a reviewed manual route while email sending is off", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({
        brokers: [broker({ contactMethods: [verifiedPortalContact] })],
        templates: [template()],
        emailEnabled: false,
      })
    );
    expect(rows[0]).toMatchObject({
      status: "ready",
      channel: "WEB_FORM",
      fixHref: null,
    });
  });

  it("emits one row per supported initial request type in contract order", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({
        legalRuleVersions: [
          ruleVersion({ supportedRequestTypes: ["DELETION", "OPT_OUT", "FOLLOW_UP"] }),
        ],
      })
    );
    expect(rows.map((row) => row.requestType)).toEqual(["DELETION", "OPT_OUT"]);
  });
});

describe("selectPublishedTemplate", () => {
  it("prefers the jurisdiction-scoped letter over the generic fallback", () => {
    const scoped = template({
      id: "template-scoped",
      jurisdictionId: "j1",
      updatedAt: new Date("2025-01-01T00:00:00Z"),
    });
    const selected = selectPublishedTemplate(
      [template(), scoped],
      "j1",
      "DELETION",
      "EMAIL"
    );
    expect(selected?.template.id).toBe("template-scoped");
  });

  it("falls back to the EMAIL letter for a manual channel", () => {
    const selected = selectPublishedTemplate([template()], "j1", "DELETION", "WEB_FORM");
    expect(selected?.template.id).toBe("template-generic");
  });

  it("selects the newest published version", () => {
    const withVersions = template({
      versions: [
        { id: "v1", version: 1, status: "PUBLISHED", locale: "en" },
        { id: "v2", version: 2, status: "PUBLISHED", locale: "en" },
        { id: "v3", version: 3, status: "DRAFT", locale: "en" },
      ],
    });
    const selected = selectPublishedTemplate([withVersions], "j1", "DELETION", "EMAIL");
    expect(selected?.version.id).toBe("v2");
  });

  it("returns null when nothing is published", () => {
    const draftOnly = template({
      versions: [{ id: "v1", version: 1, status: "DRAFT", locale: "en" }],
    });
    expect(selectPublishedTemplate([draftOnly], "j1", "DELETION", "EMAIL")).toBeNull();
  });
});

describe("deriveSetupChecklist", () => {
  const healthy = {
    migrations: {
      applied: 12,
      failed: 0,
      readable: true,
      lastApplied: "20261201000000_catalogue",
    },
    catalogueState: "installed" as const,
    activeAdminAccounts: 1,
    emailProvider: "resend",
    isProduction: true,
    sendingEnabledByAdmin: true,
    allowExternalSending: true,
  };

  it("reports every check ok on a healthy instance", () => {
    const items = deriveSetupChecklist(healthy);
    expect(items.every((item) => item.status === "ok")).toBe(true);
    expect(items.map((item) => item.id)).toEqual([
      "schema-migrated",
      "catalogue-installed",
      "first-admin-account",
      "email-provider",
      "instance-sending-switch",
      "deployment-sending-flag",
    ]);
  });

  it("marks an uninstalled catalogue as missing with the install command", () => {
    const items = deriveSetupChecklist({ ...healthy, catalogueState: "empty" });
    const catalogue = items.find((item) => item.id === "catalogue-installed");
    expect(catalogue).toMatchObject({
      status: "missing",
      command: "npm run db:install-catalogue",
      // The setup page renders the install form directly below the checklist,
      // so the item must not link back to /admin/setup itself.
      fixHref: null,
    });
  });

  it("distinguishes unreadable and failed migrations", () => {
    const unreadable = deriveSetupChecklist({
      ...healthy,
      migrations: { applied: 0, failed: 0, readable: false, lastApplied: null },
    });
    expect(unreadable.find((item) => item.id === "schema-migrated")?.status).toBe(
      "missing"
    );
    const failed = deriveSetupChecklist({
      ...healthy,
      migrations: {
        applied: 12,
        failed: 1,
        readable: true,
        lastApplied: "20261201000000_catalogue",
      },
    });
    expect(failed.find((item) => item.id === "schema-migrated")?.status).toBe(
      "action-required"
    );
    // Failures take precedence over an empty applied count: an all-failed
    // history must not be reported as "no migrations applied".
    const allFailed = deriveSetupChecklist({
      ...healthy,
      migrations: { applied: 0, failed: 3, readable: true, lastApplied: null },
    });
    const item = allFailed.find((entry) => entry.id === "schema-migrated")!;
    expect(item.status).toBe("action-required");
    expect(item.detail).toMatch(/3 migration\(s\) did not finish/);
  });

  it("marks a missing first admin account", () => {
    const items = deriveSetupChecklist({ ...healthy, activeAdminAccounts: 0 });
    expect(items.find((item) => item.id === "first-admin-account")?.status).toBe(
      "missing"
    );
  });

  it("marks an unreadable admin count as actionable instead of missing", () => {
    const items = deriveSetupChecklist({ ...healthy, activeAdminAccounts: null });
    const admin = items.find((item) => item.id === "first-admin-account")!;
    expect(admin.status).toBe("action-required");
    expect(admin.detail).toMatch(/could not be read/);
  });

  it("accepts the mock provider outside production but not inside", () => {
    const development = deriveSetupChecklist({
      ...healthy,
      emailProvider: "mock",
      isProduction: false,
    });
    expect(development.find((item) => item.id === "email-provider")?.status).toBe("ok");
    const production = deriveSetupChecklist({
      ...healthy,
      emailProvider: "mock",
      isProduction: true,
    });
    expect(production.find((item) => item.id === "email-provider")?.status).toBe(
      "action-required"
    );
  });

  it("marks both sending switches as action-required while off", () => {
    const items = deriveSetupChecklist({
      ...healthy,
      sendingEnabledByAdmin: false,
      allowExternalSending: false,
    });
    expect(items.find((item) => item.id === "instance-sending-switch")).toMatchObject({
      status: "action-required",
      fixHref: "/admin/settings",
    });
    expect(items.find((item) => item.id === "deployment-sending-flag")?.status).toBe(
      "action-required"
    );
  });
});
