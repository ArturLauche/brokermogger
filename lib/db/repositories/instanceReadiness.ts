/**
 * Instance-level setup and route readiness, derived from the real database
 * state (never from audit events).
 *
 * The pure derivation lives in `deriveInstanceReadinessRows`,
 * `deriveSetupChecklist` and `selectPublishedTemplate` so it is unit testable
 * without a database. The exported repository functions only load the
 * snapshot, enforce permissions and hand the rows to the derivation.
 *
 * Broker route checks reuse lib/brokers/readiness.ts (activation evaluation,
 * contact verification), lib/brokers/sendable.ts (preferred contact, channel
 * mapping) and lib/brokers/coverage.ts (confirmed coverage). Legal rule
 * schedule selection reuses lib/catalogue/legalRuleSchedule.ts, channel
 * allowances reuse lib/jurisdiction/channels.ts and the instance email switch
 * reuses brokerEmailEnabled() from ./catalog.
 *
 * Rows are emitted per active jurisdiction and supported request type, as the
 * shared contract specifies; inactive jurisdictions produce no rows (their
 * rules stay visible in the legal-rules admin). "missing-approved-translation"
 * means: the selectable published letter is the generic fallback while a
 * jurisdiction-scoped letter for the same request type exists whose newest
 * version is not published yet (drafted translation, not approved).
 */
import type {
  Prisma,
  PublicationStatus,
  RequestChannel,
  RequestType,
} from "@prisma/client";

import { confirmedRequestCoverage, requestCoverage } from "@/lib/brokers/coverage";
import {
  contactVerificationComplete,
  evaluateBrokerActivation,
  type BrokerReadinessInput,
  type ReadinessCoverage,
} from "@/lib/brokers/readiness";
import { preferredContact, requestChannelForContact } from "@/lib/brokers/sendable";
import { selectEffectiveLegalRuleVersions } from "@/lib/catalogue/legalRuleSchedule";
import {
  getCatalogueInstallStatus,
  type CatalogueInstallState,
} from "@/lib/catalogue/install";
import { env } from "@/lib/config/env";
import { getSetting } from "@/lib/config/runtimeSettings";
import { prisma } from "@/lib/db/client";
import { isScheduledRuleVersion } from "@/lib/jurisdiction/basis";
import { legalRuleAllowsChannel } from "@/lib/jurisdiction/channels";
import type { ActorContext } from "@/lib/permissions/actor";
import { requirePermission } from "@/lib/permissions/policy";
import { INITIAL_REQUEST_TYPES } from "@/lib/requests/initial";
import { isValidEmailAddress } from "@/lib/security/sanitize";
import { templateChannels } from "@/lib/templates/scopes";
import { publicUrlSchema } from "@/lib/validation/publicUrl";

import { BROKER_READINESS_SELECT } from "./brokerReadiness";
import { brokerEmailEnabled } from "./catalog";

export type RouteReadinessStatus =
  | "ready"
  | "missing-broker-route"
  | "missing-template"
  | "missing-approved-translation"
  | "sending-disabled"
  | "jurisdiction-inactive";

export interface InstanceReadinessRow {
  jurisdictionCode: string;
  jurisdictionName: string;
  requestType: RequestType;
  channel: string | null;
  brokerName: string | null;
  status: RouteReadinessStatus;
  reason: string;
  fixHref: string | null;
}

export interface SetupChecklistItem {
  id: string;
  label: string;
  status: "ok" | "missing" | "action-required";
  detail: string;
  fixHref: string | null;
  command: string | null;
}

// ---------------------------------------------------------------------------
// Snapshot types (plain data, no Prisma types leaking into the derivation)
// ---------------------------------------------------------------------------

export interface ReadinessJurisdictionRow {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
}

export interface ReadinessLegalRuleVersionRow {
  legalRuleId: string;
  jurisdictionId: string;
  ruleIsActive: boolean;
  version: number;
  status: PublicationStatus;
  effectiveFrom: Date;
  effectiveUntil: Date | null;
  updatedAt: Date;
  supportedRequestTypes: readonly RequestType[];
  verificationRequirements: unknown;
}

export type ReadinessBrokerRow = Omit<BrokerReadinessInput, "jurisdictionCoverage"> & {
  legalName: string;
  jurisdictionCoverage: readonly (ReadinessCoverage & { jurisdictionId: string })[];
};

export interface ReadinessTemplateVersionRow {
  id: string;
  version: number;
  status: string;
  locale: string;
}

export interface ReadinessTemplateRow {
  id: string;
  key: string;
  requestType: RequestType;
  channel: RequestChannel;
  jurisdictionId: string | null;
  isActive: boolean;
  deletedAt: Date | null;
  updatedAt: Date;
  versions: readonly ReadinessTemplateVersionRow[];
}

export interface InstanceReadinessSnapshot {
  now: Date;
  jurisdictions: readonly ReadinessJurisdictionRow[];
  legalRuleVersions: readonly ReadinessLegalRuleVersionRow[];
  brokers: readonly ReadinessBrokerRow[];
  templates: readonly ReadinessTemplateRow[];
  /** Instance email dispatch, from brokerEmailEnabled() (both switches). */
  emailEnabled: boolean;
}

// ---------------------------------------------------------------------------
// Pure derivation
// ---------------------------------------------------------------------------

/**
 * Mirrors readPublishedTemplate in ./catalog: jurisdiction-scoped letters
 * first, then the generic fallback; the exact route channel before the EMAIL
 * fallback; newest published version wins. The Germany pilot exclusions of
 * the request flow are out of scope for this coarse instance-level signal.
 */
export function selectPublishedTemplate(
  templates: readonly ReadinessTemplateRow[],
  jurisdictionId: string,
  requestType: RequestType,
  routeChannel: RequestChannel
): { template: ReadinessTemplateRow; version: ReadinessTemplateVersionRow } | null {
  const channels = templateChannels(routeChannel);
  const candidates = templates.filter(
    (template) =>
      template.requestType === requestType &&
      template.isActive &&
      !template.deletedAt &&
      (template.jurisdictionId === jurisdictionId || template.jurisdictionId === null) &&
      channels.includes(template.channel) &&
      template.versions.some((version) => version.status === "PUBLISHED")
  );
  candidates.sort(
    (a, b) =>
      Number(a.jurisdictionId !== jurisdictionId) -
        Number(b.jurisdictionId !== jurisdictionId) ||
      channels.indexOf(a.channel) - channels.indexOf(b.channel) ||
      b.updatedAt.getTime() - a.updatedAt.getTime() ||
      a.id.localeCompare(b.id)
  );
  const template = candidates[0];
  if (!template) return null;
  const version = template.versions
    .filter((candidate) => candidate.status === "PUBLISHED")
    .sort((a, b) => b.version - a.version)[0];
  return version ? { template, version } : null;
}

function newestVersion(template: ReadinessTemplateRow) {
  return [...template.versions].sort((a, b) => b.version - a.version)[0];
}

function deriveRow(
  snapshot: InstanceReadinessSnapshot,
  jurisdiction: ReadinessJurisdictionRow,
  requestType: RequestType,
  effectiveVersions: readonly ReadinessLegalRuleVersionRow[],
  scheduledVersions: readonly ReadinessLegalRuleVersionRow[]
): InstanceReadinessRow {
  const { now } = snapshot;
  const base = {
    jurisdictionCode: jurisdiction.code,
    jurisdictionName: jurisdiction.name,
    requestType,
  };

  const ruleVersions = effectiveVersions.filter(
    (version) =>
      version.jurisdictionId === jurisdiction.id &&
      version.supportedRequestTypes.includes(requestType)
  );

  const brokers = snapshot.brokers.filter(
    (broker) => !broker.isDemoData && !broker.deletedAt
  );
  const coverageFor = (broker: ReadinessBrokerRow) =>
    requestCoverage(broker.jurisdictionCoverage, jurisdiction.id);
  const withCoverage = brokers.filter((broker) => {
    const coverage = coverageFor(broker);
    return !!coverage && coverage.supportedRequestTypes.includes(requestType);
  });
  const confirmed = withCoverage.filter((broker) =>
    confirmedRequestCoverage(coverageFor(broker), requestType)
  );

  if (confirmed.length === 0) {
    const draft = withCoverage[0];
    return {
      ...base,
      channel: null,
      brokerName: draft?.legalName ?? null,
      status: "missing-broker-route",
      reason: draft
        ? "A sourced broker entry lists this request type, but its route for this jurisdiction is not confirmed yet."
        : "No broker route covers this request type in this jurisdiction.",
      fixHref: draft ? `/admin/brokers/${draft.id}` : "/admin/brokers",
    };
  }

  const capable = confirmed.filter(
    (broker) => broker.isActive && evaluateBrokerActivation(broker, now).sendable
  );
  if (capable.length === 0) {
    const best = confirmed[0]!;
    const activation = evaluateBrokerActivation(best, now);
    return {
      ...base,
      channel: null,
      brokerName: best.legalName,
      status: "missing-broker-route",
      reason:
        activation.reasons[0] ??
        "The broker route needs an operator review before it can be used.",
      fixHref: `/admin/brokers/${best.id}`,
    };
  }

  const ordered = [...capable].sort(
    (a, b) => a.legalName.localeCompare(b.legalName) || a.id.localeCompare(b.id)
  );

  let templateBlockedChannel: RequestChannel | null = null;
  let firstRouteIssue: { broker: ReadinessBrokerRow; reason: string } | null = null;

  for (const broker of ordered) {
    const contact = preferredContact(broker);
    const channel: RequestChannel = contact
      ? requestChannelForContact(contact.type)
      : "EMAIL";
    const fail = (reason: string): void => {
      firstRouteIssue ??= { broker, reason };
    };
    if (!contact || !contactVerificationComplete(contact, now)) {
      fail("The preferred contact method is not fully verified.");
      continue;
    }
    if (channel === "EMAIL" && !isValidEmailAddress(contact.value)) {
      fail("The verified contact is not a valid email address.");
      continue;
    }
    if (
      channel !== "EMAIL" &&
      channel !== "POSTAL" &&
      !publicUrlSchema.safeParse(contact.value).success
    ) {
      fail("The verified contact is not a valid public URL.");
      continue;
    }
    if (
      !ruleVersions.some((version) =>
        legalRuleAllowsChannel(version.verificationRequirements, channel)
      )
    ) {
      // Scheduled-rules awareness (D1): when a scheduled rule for this
      // jurisdiction and type would allow the channel, say so instead of
      // reporting a bare gap. Scheduled law is never treated as effective.
      const scheduled = scheduledVersions.find(
        (version) =>
          version.jurisdictionId === jurisdiction.id &&
          version.ruleIsActive &&
          version.supportedRequestTypes.includes(requestType) &&
          legalRuleAllowsChannel(version.verificationRequirements, channel)
      );
      fail(
        scheduled
          ? `No currently effective legal rule allows this channel for the request type; a scheduled rule takes effect on ${scheduled.effectiveFrom.toISOString().slice(0, 10)} and is not yet a basis.`
          : "No published legal rule allows this channel for the request type."
      );
      continue;
    }
    const published = selectPublishedTemplate(
      snapshot.templates,
      jurisdiction.id,
      requestType,
      channel
    );
    if (!published) {
      templateBlockedChannel ??= channel;
      continue;
    }

    // A jurisdiction-scoped letter that is still unpublished blocks the row
    // even when the generic fallback is published (translation not approved).
    if (published.template.jurisdictionId === null) {
      const pending = snapshot.templates.find((template) => {
        if (
          template.jurisdictionId !== jurisdiction.id ||
          template.requestType !== requestType ||
          !template.isActive ||
          template.deletedAt ||
          !templateChannels(channel).includes(template.channel)
        )
          return false;
        const newest = newestVersion(template);
        return !!newest && newest.status !== "PUBLISHED";
      });
      if (pending) {
        return {
          ...base,
          channel,
          brokerName: broker.legalName,
          status: "missing-approved-translation",
          reason:
            "A jurisdiction-specific letter is drafted but not yet published. Publish it to approve the translation.",
          fixHref: `/admin/templates/${pending.id}`,
        };
      }
    }

    if (channel === "EMAIL" && !snapshot.emailEnabled) {
      return {
        ...base,
        channel,
        brokerName: broker.legalName,
        status: "sending-disabled",
        reason:
          "Email sending is switched off for this instance. Enable the instance sending switch and the deployment sending flag to dispatch requests.",
        fixHref: "/admin/settings",
      };
    }
    if (channel === "EMAIL" && !broker.productionSendingEnabled) {
      return {
        ...base,
        channel,
        brokerName: broker.legalName,
        status: "sending-disabled",
        reason: "Production sending is not enabled for this broker.",
        fixHref: `/admin/brokers/${broker.id}`,
      };
    }

    return {
      ...base,
      channel,
      brokerName: broker.legalName,
      status: "ready",
      reason:
        channel === "EMAIL"
          ? "A reviewed email route is ready and instance sending is on."
          : "A reviewed manual route is ready; the user submits the request themselves.",
      fixHref: null,
    };
  }

  if (templateBlockedChannel) {
    // Deep-link only at a draft that could actually serve the blocked route:
    // the same fallback-expanded channel set the letter selection uses, so the
    // fix link never points at a draft for an unrelated channel.
    const draft = snapshot.templates.find(
      (template) =>
        template.jurisdictionId === jurisdiction.id &&
        template.requestType === requestType &&
        template.isActive &&
        !template.deletedAt &&
        templateChannels(templateBlockedChannel).includes(template.channel)
    );
    return {
      ...base,
      channel: templateBlockedChannel,
      brokerName: ordered[0]!.legalName,
      status: "missing-template",
      reason: "No published letter template covers this request type and channel.",
      fixHref: draft ? `/admin/templates/${draft.id}` : "/admin/templates",
    };
  }

  const issue = firstRouteIssue ?? {
    broker: ordered[0]!,
    reason: "The broker route needs an operator review before it can be used.",
  };
  return {
    ...base,
    channel: null,
    brokerName: issue.broker.legalName,
    status: "missing-broker-route",
    reason: issue.reason,
    fixHref: `/admin/brokers/${issue.broker.id}`,
  };
}

export function deriveInstanceReadinessRows(
  snapshot: InstanceReadinessSnapshot
): InstanceReadinessRow[] {
  const { now } = snapshot;
  // Same ordering contract as listPublishedLegalRules in ./catalog: newest
  // effective version first per rule before the schedule selection runs.
  const ordered = [...snapshot.legalRuleVersions].sort(
    (a, b) =>
      a.legalRuleId.localeCompare(b.legalRuleId) ||
      b.effectiveFrom.getTime() - a.effectiveFrom.getTime() ||
      b.version - a.version
  );
  const effective = selectEffectiveLegalRuleVersions(
    ordered.filter((version) => version.ruleIsActive),
    now
  );
  // Scheduled rules (D1 resolution input): latest DRAFT or future-PUBLISHED
  // version per rule, the same contract as listScheduledLegalRules in
  // ./catalog. They never count as effective; they only refine advisory
  // reasons in the rows below.
  const seenScheduled = new Set<string>();
  const scheduled: ReadinessLegalRuleVersionRow[] = [];
  for (const version of ordered) {
    if (seenScheduled.has(version.legalRuleId)) continue;
    if (!isScheduledRuleVersion(version, now)) continue;
    seenScheduled.add(version.legalRuleId);
    scheduled.push(version);
  }

  const supportedByJurisdiction = new Map<string, Set<RequestType>>();
  for (const version of effective) {
    const supported = supportedByJurisdiction.get(version.jurisdictionId) ?? new Set();
    for (const type of version.supportedRequestTypes) {
      if ((INITIAL_REQUEST_TYPES as readonly RequestType[]).includes(type)) {
        supported.add(type);
      }
    }
    supportedByJurisdiction.set(version.jurisdictionId, supported);
  }

  const rows: InstanceReadinessRow[] = [];
  // Database row order is unspecified; sort once so every derived row is
  // deterministic for the same database state.
  const orderedSnapshot: InstanceReadinessSnapshot = {
    ...snapshot,
    brokers: [...snapshot.brokers].sort(
      (a, b) => a.legalName.localeCompare(b.legalName) || a.id.localeCompare(b.id)
    ),
    templates: [...snapshot.templates].sort(
      (a, b) => a.key.localeCompare(b.key) || a.id.localeCompare(b.id)
    ),
  };
  const jurisdictions = [...snapshot.jurisdictions].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code)
  );
  for (const jurisdiction of jurisdictions) {
    // Contract: one row per active jurisdiction and supported request type.
    if (!jurisdiction.isActive) continue;
    const supported = supportedByJurisdiction.get(jurisdiction.id);
    if (!supported || supported.size === 0) continue;
    for (const requestType of INITIAL_REQUEST_TYPES) {
      if (!supported.has(requestType)) continue;
      rows.push(
        deriveRow(orderedSnapshot, jurisdiction, requestType, effective, scheduled)
      );
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Setup checklist
// ---------------------------------------------------------------------------

export interface SetupChecklistSnapshot {
  migrations: {
    applied: number;
    failed: number;
    readable: boolean;
    /** Newest successfully applied migration name, for comparison with release notes. */
    lastApplied: string | null;
  };
  catalogueState: CatalogueInstallState | "unreadable";
  /** Null when the count could not be read; never rendered as "no admin". */
  activeAdminAccounts: number | null;
  emailProvider: string;
  isProduction: boolean;
  sendingEnabledByAdmin: boolean;
  allowExternalSending: boolean;
}

export function deriveSetupChecklist(
  snapshot: SetupChecklistSnapshot
): SetupChecklistItem[] {
  // A failed migration is actionable even when nothing applied yet: report
  // the failure first so an all-failed database is not told "no migrations
  // have been applied" as if the history were merely empty.
  const schemaStatus = !snapshot.migrations.readable
    ? ("missing" as const)
    : snapshot.migrations.failed > 0
      ? ("action-required" as const)
      : snapshot.migrations.applied === 0
        ? ("missing" as const)
        : ("ok" as const);
  const emailUsable = snapshot.emailProvider !== "mock" || !snapshot.isProduction;

  return [
    {
      id: "schema-migrated",
      label: "Database schema migrated",
      status: schemaStatus,
      detail: !snapshot.migrations.readable
        ? "No migration history could be read. Run the migrations first."
        : snapshot.migrations.failed > 0
          ? `${snapshot.migrations.failed} migration(s) did not finish. Resolve them before installing the catalogue.`
          : snapshot.migrations.applied === 0
            ? "No migrations have been applied to this database."
            : `${snapshot.migrations.applied} migration(s) applied${
                snapshot.migrations.lastApplied
                  ? ` (latest: ${snapshot.migrations.lastApplied})`
                  : ""
              }. Compare the latest name with the release notes to spot a pending migration.`,
      fixHref: null,
      command: "npm run db:migrate",
    },
    {
      id: "catalogue-installed",
      label: "Reviewed catalogue installed",
      status:
        snapshot.catalogueState === "installed" ? ("ok" as const) : ("missing" as const),
      detail:
        snapshot.catalogueState === "installed"
          ? "Jurisdictions, legal rules, request templates, system settings and reviewed broker routes are present."
          : snapshot.catalogueState === "unreadable"
            ? "The catalogue state could not be read. Run the migrations first."
            : "The reviewed catalogue is not fully installed on this instance.",
      // The setup page itself renders the install form directly below the
      // checklist, so this item must not link back to /admin/setup.
      fixHref: null,
      command: "npm run db:install-catalogue",
    },
    {
      id: "first-admin-account",
      label: "First admin account exists",
      status:
        snapshot.activeAdminAccounts === null
          ? ("action-required" as const)
          : snapshot.activeAdminAccounts > 0
            ? ("ok" as const)
            : ("missing" as const),
      detail:
        snapshot.activeAdminAccounts === null
          ? "The admin account count could not be read. Check the database connection before assuming no admin exists."
          : snapshot.activeAdminAccounts > 0
            ? `${snapshot.activeAdminAccounts} active instance admin account(s).`
            : "No active instance admin account exists. Sign in with an address listed in INSTANCE_ADMIN_EMAILS to create the first one.",
      fixHref: null,
      command: null,
    },
    {
      id: "email-provider",
      label: "Email provider usable in production",
      status: emailUsable ? ("ok" as const) : ("action-required" as const),
      detail: emailUsable
        ? `Configured email provider: ${snapshot.emailProvider}.`
        : "The mock email provider cannot deliver real email in production. Configure a live provider.",
      fixHref: null,
      command: null,
    },
    {
      id: "instance-sending-switch",
      label: "Instance sending switch",
      status: snapshot.sendingEnabledByAdmin
        ? ("ok" as const)
        : ("action-required" as const),
      detail: snapshot.sendingEnabledByAdmin
        ? "The instance sending switch is on."
        : "The instance sending switch is off. No broker email leaves the instance while it is off.",
      fixHref: "/admin/settings",
      command: null,
    },
    {
      id: "deployment-sending-flag",
      label: "Deployment sending flag",
      status: snapshot.allowExternalSending
        ? ("ok" as const)
        : ("action-required" as const),
      detail: snapshot.allowExternalSending
        ? "ALLOW_EXTERNAL_SENDING is true in the deployment environment."
        : "ALLOW_EXTERNAL_SENDING is not true in the deployment environment.",
      fixHref: null,
      command: null,
    },
  ];
}

// ---------------------------------------------------------------------------
// Database-backed repository functions
// ---------------------------------------------------------------------------

const READINESS_BROKER_SELECT = {
  ...BROKER_READINESS_SELECT,
  legalName: true,
} satisfies Prisma.BrokerSelect;

export async function listInstanceReadiness(
  actor: ActorContext
): Promise<InstanceReadinessRow[]> {
  requirePermission(actor, "admin:broker:read");
  requirePermission(actor, "admin:template:read");
  requirePermission(actor, "admin:legalRule:read");

  const [jurisdictions, legalRuleVersions, brokers, templates, emailEnabled] =
    await Promise.all([
      prisma.jurisdiction.findMany({
        select: {
          id: true,
          code: true,
          name: true,
          isActive: true,
          sortOrder: true,
        },
      }),
      prisma.legalRuleVersion.findMany({
        where: {
          // DRAFTs are included so the derivation sees scheduled rules (the
          // D1 resolution input); they never select as effective below.
          status: { in: ["DRAFT", "PUBLISHED", "SUPERSEDED", "ARCHIVED"] },
          legalRule: { deletedAt: null },
        },
        select: {
          legalRuleId: true,
          version: true,
          status: true,
          effectiveFrom: true,
          effectiveUntil: true,
          updatedAt: true,
          supportedRequestTypes: true,
          verificationRequirements: true,
          legalRule: { select: { isActive: true, jurisdictionId: true } },
        },
        orderBy: [{ legalRuleId: "asc" }, { effectiveFrom: "desc" }, { version: "desc" }],
      }),
      prisma.broker.findMany({
        where: { isDemoData: false, deletedAt: null },
        select: READINESS_BROKER_SELECT,
      }),
      prisma.requestTemplate.findMany({
        where: { isActive: true, deletedAt: null },
        select: {
          id: true,
          key: true,
          requestType: true,
          channel: true,
          jurisdictionId: true,
          isActive: true,
          deletedAt: true,
          updatedAt: true,
          versions: {
            select: { id: true, version: true, status: true, locale: true },
          },
        },
      }),
      brokerEmailEnabled(),
    ]);

  const snapshot: InstanceReadinessSnapshot = {
    now: new Date(),
    jurisdictions,
    legalRuleVersions: legalRuleVersions.map((version) => ({
      legalRuleId: version.legalRuleId,
      jurisdictionId: version.legalRule.jurisdictionId,
      ruleIsActive: version.legalRule.isActive,
      version: version.version,
      status: version.status,
      effectiveFrom: version.effectiveFrom,
      effectiveUntil: version.effectiveUntil,
      updatedAt: version.updatedAt,
      supportedRequestTypes: version.supportedRequestTypes,
      verificationRequirements: version.verificationRequirements,
    })),
    brokers,
    templates,
    emailEnabled,
  };
  return deriveInstanceReadinessRows(snapshot);
}

async function readMigrationState(): Promise<{
  applied: number;
  failed: number;
  readable: boolean;
  lastApplied: string | null;
}> {
  // The app image carries no Prisma CLI and no migrations directory (the
  // separate migrate image does), so pending migrations cannot be diffed
  // in-process; the deployment topology gates the app on a successful migrate
  // run. Surfacing the newest applied name lets operators compare it with the
  // release notes instead of guessing from a bare count.
  const rows = await prisma.$queryRaw<
    { applied: number; failed: number; lastApplied: string | null }[]
  >`
    SELECT count(*) FILTER (WHERE finished_at IS NOT NULL)::int AS applied,
           count(*) FILTER (
             WHERE finished_at IS NULL AND rolled_back_at IS NULL AND logs IS NOT NULL
           )::int AS failed,
           (SELECT migration_name FROM "_prisma_migrations"
             WHERE finished_at IS NOT NULL
             ORDER BY finished_at DESC LIMIT 1) AS "lastApplied"
    FROM "_prisma_migrations"
  `;
  const row = rows[0];
  return {
    applied: row?.applied ?? 0,
    failed: row?.failed ?? 0,
    readable: true,
    lastApplied: row?.lastApplied ?? null,
  };
}

export async function getSetupChecklist(
  actor: ActorContext
): Promise<SetupChecklistItem[]> {
  requirePermission(actor, "admin:console:access");
  requirePermission(actor, "admin:settings:read");

  const [migrations, catalogueState, activeAdminAccounts, sendingEnabledByAdmin] =
    await Promise.all([
      readMigrationState().catch(() => ({
        applied: 0,
        failed: 0,
        readable: false,
        lastApplied: null,
      })),
      getCatalogueInstallStatus(prisma)
        .then((status) => status.state)
        .catch(() => "unreadable" as const),
      // Guarded like the siblings: a transient failure must degrade to an
      // honest "could not be read" item, not reject the whole page or claim
      // no admin exists.
      prisma.user
        .count({
          where: { role: "INSTANCE_ADMIN", status: "ACTIVE", deletedAt: null },
        })
        .catch(() => null),
      getSetting("sendingEnabledByAdmin").catch(() => false),
    ]);

  return deriveSetupChecklist({
    migrations,
    catalogueState,
    activeAdminAccounts,
    emailProvider: env.EMAIL_PROVIDER,
    isProduction: env.isProduction,
    sendingEnabledByAdmin,
    allowExternalSending: env.ALLOW_EXTERNAL_SENDING,
  });
}
