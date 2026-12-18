/**
 * Runtime and compile-time guard for the shared first-run contract surface
 * (lib/catalogue/install.ts, lib/db/repositories/catalogueInstall.ts,
 * lib/db/repositories/instanceReadiness.ts).
 *
 * The status-literal arrays only typecheck while the unions still match the
 * shared contract, so `npm run typecheck` catches vocabulary drift even
 * before this file runs.
 */
import { describe, expect, it } from "vitest";

import * as catalogueInstall from "@/lib/catalogue/install";
import {
  applyReviewedCatalogueInstall,
  ensureCatalogueInstallAudit,
} from "@/lib/db/repositories/catalogueInstall";
import * as instanceReadiness from "@/lib/db/repositories/instanceReadiness";
import type {
  InstanceReadinessRow,
  RouteReadinessStatus,
  SetupChecklistItem,
} from "@/lib/db/repositories/instanceReadiness";

// Compile-time guard: every literal below must remain a member of the
// contract unions, otherwise typecheck fails here.
const ROUTE_STATUSES: RouteReadinessStatus[] = [
  "ready",
  "missing-broker-route",
  "missing-template",
  "missing-approved-translation",
  "sending-disabled",
  "jurisdiction-inactive",
];
const CHECKLIST_STATUSES: SetupChecklistItem["status"][] = [
  "ok",
  "missing",
  "action-required",
];

const SYNTHETIC_ROW: InstanceReadinessRow = {
  jurisdictionCode: "US-CA",
  jurisdictionName: "California",
  requestType: "OPT_OUT",
  channel: "WEB_FORM",
  brokerName: "LiveRamp",
  status: "ready",
  reason: "Synthetic contract-shape fixture.",
  fixHref: null,
};

describe("shared first-run contract surface", () => {
  it("exports the agreed catalogue install engine functions", () => {
    expect(typeof catalogueInstall.resolveCatalogueTarget).toBe("function");
    expect(typeof catalogueInstall.planCatalogueInstall).toBe("function");
    expect(typeof catalogueInstall.applyCatalogueInstall).toBe("function");
    expect(typeof catalogueInstall.getCatalogueInstallStatus).toBe("function");
  });

  it("exports the agreed repository and wrapper functions", () => {
    expect(typeof instanceReadiness.listInstanceReadiness).toBe("function");
    expect(typeof instanceReadiness.getSetupChecklist).toBe("function");
    expect(typeof instanceReadiness.deriveInstanceReadinessRows).toBe("function");
    expect(typeof instanceReadiness.deriveSetupChecklist).toBe("function");
    expect(typeof applyReviewedCatalogueInstall).toBe("function");
    expect(typeof ensureCatalogueInstallAudit).toBe("function");
  });

  it("keeps the agreed status vocabularies and row shape", () => {
    expect(ROUTE_STATUSES).toHaveLength(6);
    expect(CHECKLIST_STATUSES).toHaveLength(3);
    expect(SYNTHETIC_ROW.status).toBe("ready");
    expect(SYNTHETIC_ROW.fixHref).toBeNull();
  });
});
