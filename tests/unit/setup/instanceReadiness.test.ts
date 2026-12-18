/**
 * Unit tests for the pure setup/readiness derivation in
 * lib/db/repositories/instanceReadiness.ts (shared contract item 3).
 *
 * The repository functions are thin wrappers (permission check + snapshot
 * load); the derivation lives in the exported pure functions
 * deriveInstanceReadinessRows, deriveSetupChecklist and
 * selectPublishedTemplate, so these tests run without a database. The
 * database-backed behaviour is covered by
 * tests/integration/setup/firstRunBootstrap.test.ts.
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
  type SetupChecklistSnapshot,
} from "@/lib/db/repositories/instanceReadiness";

const NOW = new Date("2026-12-17T12:00:00Z");
const REVIEWED_AT = new Date("2026-12-04T00:00:00Z");
const PORTAL_URL = "https://liveramp.com/privacy/my-privacy-choices";

function californiaJurisdiction(
  overrides: Partial<ReadinessJurisdictionRow> = {}
): ReadinessJurisdictionRow {
  return {
    id: "jur-ca",
    code: "US-CA",
    name: "California",
    isActive: true,
    sortOrder: 100,
    ...overrides,
  };
}

function optOutRuleVersion(
  overrides: Partial<ReadinessLegalRuleVersionRow> = {}
): ReadinessLegalRuleVersionRow {
  return {
    legalRuleId: "lr-1",
    jurisdictionId: "jur-ca",
    ruleIsActive: true,
    version: 1,
    status: "PUBLISHED",
    effectiveFrom: new Date("2020-01-01T00:00:00Z"),
    effectiveUntil: null,
    updatedAt: new Date("2026-09-30T00:00:00Z"),
    supportedRequestTypes: ["OPT_OUT"],
    // No allowedChannels key: the ordinary legal channels apply.
    verificationRequirements: {},
    ...overrides,
  };
}

function portalContact(overrides: Record<string, unknown> = {}) {
  return {
    id: "cm-1",
    type: "PRIVACY_PORTAL_URL" as const,
    value: PORTAL_URL,
    isActive: true,
    isVerified: true,
    isPreferred: true,
    priority: 10,
    deletedAt: null,
    verifiedAt: REVIEWED_AT,
    sourceUrl: PORTAL_URL,
    verificationNote: "Official page reviewed; synthetic fixture note with length.",
    ...overrides,
  };
}

function emailContact(overrides: Record<string, unknown> = {}) {
  return portalContact({
    type: "EMAIL" as const,
    value: "privacy@liveramp.com",
    ...overrides,
  });
}

function liverampBroker(overrides: Partial<ReadinessBrokerRow> = {}): ReadinessBrokerRow {
  return {
    id: "br-1",
    slug: "liveramp",
    legalName: "LiveRamp",
    isActive: true,
    isDemoData: false,
    productionSendingEnabled: false,
    productionUnsafeFlag: false,
    deletedAt: null,
    lastVerifiedAt: REVIEWED_AT,
    sourceUrl: PORTAL_URL,
    verificationStatus: "REQUEST_METHOD_VERIFIED",
    contactMethods: [portalContact()],
    jurisdictionCoverage: [
      {
        jurisdictionId: "jur-ca",
        isActive: true,
        coverageType: "VOLUNTARY_OPT_OUT",
        supportedRequestTypes: ["OPT_OUT"],
        jurisdiction: { isActive: true },
      },
    ],
    ...overrides,
  };
}

function optOutTemplate(
  overrides: Partial<ReadinessTemplateRow> = {}
): ReadinessTemplateRow {
  return {
    id: "tpl-1",
    key: "us-ca.opt-out",
    requestType: "OPT_OUT",
    channel: "EMAIL",
    jurisdictionId: "jur-ca",
    isActive: true,
    deletedAt: null,
    updatedAt: new Date("2026-09-30T00:00:00Z"),
    versions: [{ id: "tplv-1", version: 1, status: "PUBLISHED", locale: "en" }],
    ...overrides,
  };
}

function snapshot(
  overrides: Partial<InstanceReadinessSnapshot> = {}
): InstanceReadinessSnapshot {
  return {
    now: NOW,
    jurisdictions: [californiaJurisdiction()],
    legalRuleVersions: [optOutRuleVersion()],
    brokers: [liverampBroker()],
    templates: [optOutTemplate()],
    emailEnabled: false,
    ...overrides,
  };
}

describe("deriveInstanceReadinessRows", () => {
  it("returns no rows without jurisdictions or effective rules", () => {
    expect(
      deriveInstanceReadinessRows(
        snapshot({ jurisdictions: [], legalRuleVersions: [], brokers: [], templates: [] })
      )
    ).toEqual([]);
    // A jurisdiction without effective published rule versions gets no rows.
    expect(deriveInstanceReadinessRows(snapshot({ legalRuleVersions: [] }))).toEqual([]);
    // Request types outside the initial set never produce rows.
    expect(
      deriveInstanceReadinessRows(
        snapshot({
          legalRuleVersions: [
            optOutRuleVersion({ supportedRequestTypes: ["FOLLOW_UP"] }),
          ],
        })
      )
    ).toEqual([]);
  });

  it("reports a reviewed manual route as ready while email sending is off", () => {
    const rows = deriveInstanceReadinessRows(snapshot());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      jurisdictionCode: "US-CA",
      jurisdictionName: "California",
      requestType: "OPT_OUT",
      channel: "WEB_FORM",
      brokerName: "LiveRamp",
      status: "ready",
      fixHref: null,
    });
    expect(rows[0]!.reason).toMatch(/manual route/i);
  });

  it("reports sending-disabled for an email route while instance sending is off", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({ brokers: [liverampBroker({ contactMethods: [emailContact()] })] })
    );
    expect(rows[0]).toMatchObject({
      status: "sending-disabled",
      channel: "EMAIL",
      brokerName: "LiveRamp",
      fixHref: "/admin/settings",
    });
  });

  it("reports sending-disabled when the broker itself has production sending off", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({
        emailEnabled: true,
        brokers: [
          liverampBroker({
            contactMethods: [emailContact()],
            productionSendingEnabled: false,
          }),
        ],
      })
    );
    expect(rows[0]).toMatchObject({
      status: "sending-disabled",
      fixHref: "/admin/brokers/br-1",
    });
  });

  it("reports ready for an email route only when both sending switches allow it", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({
        emailEnabled: true,
        brokers: [
          liverampBroker({
            contactMethods: [emailContact()],
            productionSendingEnabled: true,
          }),
        ],
      })
    );
    expect(rows[0]).toMatchObject({ status: "ready", channel: "EMAIL" });
    expect(rows[0]!.reason).toMatch(/email route is ready/i);
  });

  it("reports missing-broker-route when no broker covers the request type", () => {
    const rows = deriveInstanceReadinessRows(snapshot({ brokers: [] }));
    expect(rows[0]).toMatchObject({
      status: "missing-broker-route",
      brokerName: null,
      fixHref: "/admin/brokers",
    });
  });

  it("never counts demo data brokers as a route", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({ brokers: [liverampBroker({ isDemoData: true })] })
    );
    expect(rows[0]).toMatchObject({
      status: "missing-broker-route",
      brokerName: null,
    });
  });

  it("reports missing-broker-route for a confirmed but inactive broker", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({ brokers: [liverampBroker({ isActive: false })] })
    );
    expect(rows[0]).toMatchObject({
      status: "missing-broker-route",
      brokerName: "LiveRamp",
      fixHref: "/admin/brokers/br-1",
    });
  });

  it("reports missing-template when no published letter covers the channel", () => {
    const rows = deriveInstanceReadinessRows(snapshot({ templates: [] }));
    expect(rows[0]).toMatchObject({
      status: "missing-template",
      channel: "WEB_FORM",
      brokerName: "LiveRamp",
      fixHref: "/admin/templates",
    });
  });

  it("links the missing-template fix only at drafts that can serve the blocked channel", () => {
    // A jurisdiction EMAIL draft can serve the blocked WEB_FORM route (manual
    // routes reuse a plain email letter), so it is a valid fix target.
    const emailDraft = deriveInstanceReadinessRows(
      snapshot({
        templates: [
          optOutTemplate({
            id: "tpl-email-draft",
            jurisdictionId: "jur-ca",
            channel: "EMAIL",
            versions: [{ id: "tplv-3", version: 1, status: "DRAFT", locale: "en" }],
          }),
        ],
      })
    );
    expect(emailDraft[0]).toMatchObject({
      status: "missing-template",
      fixHref: "/admin/templates/tpl-email-draft",
    });
    // A jurisdiction POSTAL draft cannot serve the WEB_FORM route; linking it
    // would send the admin to a letter for an unrelated channel.
    const postalDraft = deriveInstanceReadinessRows(
      snapshot({
        templates: [
          optOutTemplate({
            id: "tpl-postal-draft",
            jurisdictionId: "jur-ca",
            channel: "POSTAL",
            versions: [{ id: "tplv-4", version: 1, status: "DRAFT", locale: "en" }],
          }),
        ],
      })
    );
    expect(postalDraft[0]).toMatchObject({
      status: "missing-template",
      fixHref: "/admin/templates",
    });
  });

  it("reports missing-approved-translation when a scoped letter is still a draft", () => {
    const rows = deriveInstanceReadinessRows(
      snapshot({
        templates: [
          // Generic fallback is published ...
          optOutTemplate({
            id: "tpl-generic",
            key: "generic.opt-out",
            jurisdictionId: null,
          }),
          // ... but the jurisdiction-scoped letter is still a draft.
          optOutTemplate({
            id: "tpl-scoped",
            key: "us-ca.opt-out",
            jurisdictionId: "jur-ca",
            versions: [{ id: "tplv-2", version: 2, status: "DRAFT", locale: "en" }],
          }),
        ],
      })
    );
    expect(rows[0]).toMatchObject({
      status: "missing-approved-translation",
      fixHref: "/admin/templates/tpl-scoped",
    });
  });

  it("emits no rows for inactive jurisdictions (one row per active jurisdiction)", () => {
    // The jurisdiction-inactive status stays in the contract union for the
    // defensive deriveRow branch, but the row loop only covers active
    // jurisdictions per the shared contract wording.
    const rows = deriveInstanceReadinessRows(
      snapshot({ jurisdictions: [californiaJurisdiction({ isActive: false })] })
    );
    expect(rows).toEqual([]);
  });
});

describe("selectPublishedTemplate", () => {
  it("prefers the jurisdiction-scoped letter over the generic fallback", () => {
    const generic = optOutTemplate({
      id: "tpl-generic",
      key: "generic.opt-out",
      jurisdictionId: null,
    });
    const scoped = optOutTemplate({ id: "tpl-scoped" });
    const selected = selectPublishedTemplate(
      [generic, scoped],
      "jur-ca",
      "OPT_OUT",
      "WEB_FORM"
    );
    expect(selected?.template.id).toBe("tpl-scoped");
  });

  it("falls back to an email letter for a manual channel and returns null without a published version", () => {
    const emailOnly = optOutTemplate({ id: "tpl-email", channel: "EMAIL" });
    expect(
      selectPublishedTemplate([emailOnly], "jur-ca", "OPT_OUT", "WEB_FORM")?.template.id
    ).toBe("tpl-email");
    const draftOnly = optOutTemplate({
      versions: [{ id: "tplv-9", version: 1, status: "DRAFT", locale: "en" }],
    });
    expect(
      selectPublishedTemplate([draftOnly], "jur-ca", "OPT_OUT", "WEB_FORM")
    ).toBeNull();
  });
});

describe("deriveSetupChecklist", () => {
  function checklistSnapshot(
    overrides: Partial<SetupChecklistSnapshot> = {}
  ): SetupChecklistSnapshot {
    return {
      migrations: {
        applied: 12,
        failed: 0,
        readable: true,
        lastApplied: "20261201000000_catalogue",
      },
      catalogueState: "installed",
      activeAdminAccounts: 1,
      emailProvider: "resend",
      isProduction: true,
      sendingEnabledByAdmin: true,
      allowExternalSending: true,
      ...overrides,
    };
  }

  it("returns the six contract items in order, all ok in a healthy production scene", () => {
    const items = deriveSetupChecklist(checklistSnapshot());
    expect(items.map((item) => item.id)).toEqual([
      "schema-migrated",
      "catalogue-installed",
      "first-admin-account",
      "email-provider",
      "instance-sending-switch",
      "deployment-sending-flag",
    ]);
    for (const item of items) {
      expect(item.status).toBe("ok");
    }
  });

  it("marks the catalogue missing unless the install state is installed", () => {
    for (const state of ["empty", "partial", "unreadable"] as const) {
      const items = deriveSetupChecklist(checklistSnapshot({ catalogueState: state }));
      const catalogue = items.find((item) => item.id === "catalogue-installed")!;
      expect(catalogue.status).toBe("missing");
      expect(catalogue.command).toBe("npm run db:install-catalogue");
      // No self-link: the setup page renders the install form below the checklist.
      expect(catalogue.fixHref).toBeNull();
    }
  });

  it("derives the schema item from the migration state", () => {
    const unreadable = deriveSetupChecklist(
      checklistSnapshot({
        migrations: { applied: 0, failed: 0, readable: false, lastApplied: null },
      })
    );
    expect(unreadable[0]).toMatchObject({ id: "schema-migrated", status: "missing" });
    const none = deriveSetupChecklist(
      checklistSnapshot({
        migrations: { applied: 0, failed: 0, readable: true, lastApplied: null },
      })
    );
    expect(none[0]).toMatchObject({ status: "missing" });
    const failed = deriveSetupChecklist(
      checklistSnapshot({
        migrations: {
          applied: 12,
          failed: 1,
          readable: true,
          lastApplied: "20261201000000_catalogue",
        },
      })
    );
    expect(failed[0]).toMatchObject({ status: "action-required" });
    expect(failed[0]!.command).toBe("npm run db:migrate");
    // An all-failed history is a failure to resolve, not an empty history:
    // the item must not claim no migrations were applied.
    const allFailed = deriveSetupChecklist(
      checklistSnapshot({
        migrations: { applied: 0, failed: 2, readable: true, lastApplied: null },
      })
    );
    expect(allFailed[0]).toMatchObject({ status: "action-required" });
    expect(allFailed[0]!.detail).toMatch(/2 migration\(s\) did not finish/);
    // The healthy detail names the newest applied migration so operators can
    // compare it with the release notes.
    const healthy = deriveSetupChecklist(checklistSnapshot());
    expect(healthy[0]!.detail).toMatch(/latest: 20261201000000_catalogue/);
  });

  it("refuses the mock email provider only in production", () => {
    const production = deriveSetupChecklist(
      checklistSnapshot({ emailProvider: "mock", isProduction: true })
    );
    expect(production.find((item) => item.id === "email-provider")?.status).toBe(
      "action-required"
    );
    const development = deriveSetupChecklist(
      checklistSnapshot({ emailProvider: "mock", isProduction: false })
    );
    expect(development.find((item) => item.id === "email-provider")?.status).toBe("ok");
  });

  it("marks a missing first admin account and open sending switches", () => {
    const items = deriveSetupChecklist(
      checklistSnapshot({
        activeAdminAccounts: 0,
        sendingEnabledByAdmin: false,
        allowExternalSending: false,
      })
    );
    expect(items.find((item) => item.id === "first-admin-account")?.status).toBe(
      "missing"
    );
    expect(items.find((item) => item.id === "instance-sending-switch")).toMatchObject({
      status: "action-required",
      fixHref: "/admin/settings",
    });
    expect(items.find((item) => item.id === "deployment-sending-flag")?.status).toBe(
      "action-required"
    );
  });

  it("reports an unreadable admin count as actionable, never as no admin", () => {
    const items = deriveSetupChecklist(checklistSnapshot({ activeAdminAccounts: null }));
    const admin = items.find((item) => item.id === "first-admin-account")!;
    expect(admin.status).toBe("action-required");
    expect(admin.detail).toMatch(/could not be read/);
    expect(admin.detail).not.toMatch(/No active instance admin account exists/);
  });
});
