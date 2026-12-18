/**
 * Production catalogue install engine.
 *
 * Installs the reviewed, production-safe catalogue on a migrated database by
 * reusing the existing idempotent writers from prisma/seeds. The writer subset
 * is deliberately limited to:
 *
 *   - seedJurisdictions     all shipped jurisdictions
 *   - seedLegalRules        all shipped legal rules and versions (also retires
 *                            the retired default rules when untouched)
 *   - seedRequestTemplates  all shipped request templates and versions
 *   - seedRealBrokerDrafts  the sourced real-broker entries (isDemoData=false;
 *                            reviewed manual routes become active for
 *                            preparation, unverified sourced entries stay
 *                            inactive drafts, sending stays disabled)
 *   - seedSystemSettings    inserts missing system settings only, never
 *                            overwrites an existing value
 *
 * Excluded on purpose:
 *
 *   - seedBrokers           writes DEMO_BROKERS; every row is marked
 *                            Broker.isDemoData=true (fictional practice
 *                            brokers with sending disabled)
 *   - seedDemoUsers         writes demo accounts on example.invalid, opt-in
 *                            via SEED_DEMO_USERS
 *
 * Demo entries are marked with Broker.isDemoData=true /
 * BrokerSeedSource.isDemo=true and example.invalid addresses; none of the
 * included writers creates such rows, and the engine never calls the excluded
 * writers.
 *
 * All functions take the Prisma client as a parameter, same pattern as the
 * prisma/seeds writers. The type is derived from the client factory because
 * lib/** outside lib/db may not import PrismaClient from @prisma/client
 * directly (eslint no-restricted-imports); the alias is exactly the client
 * type the factory returns and the writers accept. plan/status are read-only;
 * apply runs the converging writers and reports the authoritative changed
 * flag from a before/after content fingerprint over exactly the rows the
 * writers can write (ids and timestamps excluded, so a no-op run is stable).
 */
import type { createPrismaClient } from "@/lib/db/createPrismaClient";

import { ALL_SETTINGS } from "@/lib/config/systemSettings";
import { canonicalJson, sha256Hex } from "@/lib/security/crypto";
import {
  catalogueEndpoint,
  catalogueTargetIdentity,
} from "@/prisma/catalogue/databaseTarget";
import { JURISDICTIONS } from "@/prisma/seeds/data/jurisdictions";
import {
  LEGAL_RULES,
  RETIRED_DEFAULT_LEGAL_RULES,
} from "@/prisma/seeds/data/legal-rules";
import { REAL_BROKER_DRAFTS } from "@/prisma/seeds/data/real-brokers";
import { REQUEST_TEMPLATES } from "@/prisma/seeds/data/templates";
import { seedJurisdictions } from "@/prisma/seeds/jurisdictions";
import { seedLegalRules } from "@/prisma/seeds/legalRules";
import { seedRealBrokerDrafts } from "@/prisma/seeds/realBrokers";
import { seedSystemSettings } from "@/prisma/seeds/settings";
import { seedRequestTemplates } from "@/prisma/seeds/templates";
import type { SeedStepResult } from "@/prisma/seeds/types";

/** The client type the engine takes: exactly what createPrismaClient returns. */
export type CatalogueInstallClient = ReturnType<typeof createPrismaClient>;

export interface CatalogueInstallTargetInfo {
  /** Short label safe for logs and UI, e.g. "db-a1b2c3d4e5f6". */
  label: string;
  /** Full fingerprint of the target database and schema. */
  identity: string;
}

export interface CatalogueInstallStepStatus {
  key: "jurisdictions" | "legal-rules" | "templates" | "settings" | "real-brokers";
  label: string;
  expected: number;
  present: number;
  /** Stable keys of the shipped data set that have no row yet. */
  missing: string[];
}

export type CatalogueInstallState = "empty" | "partial" | "installed";

export interface CatalogueInstallStatusReport {
  state: CatalogueInstallState;
  steps: CatalogueInstallStepStatus[];
}

export interface CatalogueInstallPlan extends CatalogueInstallStatusReport {
  /** Target label shaped like "db-a1b2c3d4e5f6". */
  target: string;
  /** Content fingerprint of the managed catalogue rows at plan time. */
  fingerprint: string;
  /**
   * True when catalogue entries are missing. Apply always runs the converging
   * writers; its changed flag (before/after fingerprint) is authoritative and
   * also covers content updates to already installed entries.
   */
  wouldChange: boolean;
}

export type CatalogueInstallApplyStatus = "applied" | "already-current" | "conflict";

export interface CatalogueInstallApplyResult {
  target: string;
  status: CatalogueInstallApplyStatus;
  changed: boolean;
  /** Content fingerprint after the run. */
  fingerprint: string;
  steps: SeedStepResult[];
  conflicts: string[];
}

// ---------------------------------------------------------------------------
// Shipped data set keys
// ---------------------------------------------------------------------------

const SHIPPED_JURISDICTION_CODES = JURISDICTIONS.map((jurisdiction) => jurisdiction.code);
const SHIPPED_RULE_KEYS = LEGAL_RULES.map(
  (rule) => `${rule.jurisdictionCode}/${rule.key}`
);
const SHIPPED_TEMPLATE_KEYS = REQUEST_TEMPLATES.map((template) => template.key);
const SHIPPED_SETTING_KEYS = ALL_SETTINGS.map((setting) => setting.key);
const SHIPPED_BROKER_SLUGS = REAL_BROKER_DRAFTS.map((broker) => broker.slug);

// ---------------------------------------------------------------------------
// Pure derivation (unit tested without a database)
// ---------------------------------------------------------------------------

export function deriveStepStatus(
  key: CatalogueInstallStepStatus["key"],
  label: string,
  expected: readonly string[],
  present: readonly string[]
): CatalogueInstallStepStatus {
  const presentSet = new Set(present);
  const missing = expected.filter((entry) => !presentSet.has(entry));
  return {
    key,
    label,
    expected: expected.length,
    present: expected.length - missing.length,
    missing,
  };
}

export function deriveCatalogueInstallState(
  steps: readonly CatalogueInstallStepStatus[]
): CatalogueInstallState {
  if (steps.every((step) => step.present === 0)) return "empty";
  if (steps.every((step) => step.missing.length === 0)) return "installed";
  return "partial";
}

export function summariseApplyStatus(
  changed: boolean,
  conflicts: readonly string[]
): CatalogueInstallApplyStatus {
  if (conflicts.length > 0) return "conflict";
  return changed ? "applied" : "already-current";
}

export interface BrokerOccupantRow {
  slug: string;
  isDemoData: boolean;
  deletedAt: Date | null;
}

/**
 * Conflicts are derived from the real database state after the run: shipped
 * broker slugs occupied by demo data or archived by an operator, and any
 * shipped key that is still missing.
 */
export function deriveInstallConflicts(
  steps: readonly CatalogueInstallStepStatus[],
  brokerOccupants: readonly BrokerOccupantRow[]
): string[] {
  const conflicts: string[] = [];
  const reportedSlugs = new Set<string>();
  const brokerStep = steps.find((step) => step.key === "real-brokers");
  for (const occupant of brokerOccupants) {
    if (!brokerStep?.missing.includes(occupant.slug)) continue;
    reportedSlugs.add(occupant.slug);
    if (occupant.isDemoData) {
      conflicts.push(
        `Broker slug "${occupant.slug}" is occupied by demo data. The reviewed entry was not installed; remove the demo row first.`
      );
    } else if (occupant.deletedAt) {
      conflicts.push(
        `Broker "${occupant.slug}" was archived by an operator. The install left the archived entry untouched.`
      );
    }
  }
  for (const step of steps) {
    for (const missing of step.missing) {
      if (step.key === "real-brokers" && reportedSlugs.has(missing)) continue;
      conflicts.push(
        `${step.label}: "${missing}" is still missing after the install run.`
      );
    }
  }
  return conflicts;
}

/**
 * Content fingerprint over the managed catalogue rows. Array order does not
 * matter; object keys are sorted by canonicalJson. Ids and timestamps are
 * excluded by the selects, so a no-op writer run leaves the fingerprint
 * stable while any content change (including appended versions) changes it.
 */
export function fingerprintCatalogueRows(rows: unknown): string {
  return sha256Hex(canonicalJson(stableArrayOrder(rows)));
}

function stableArrayOrder(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value
      .map((entry) => stableArrayOrder(entry))
      .map((entry) => canonicalJson(entry))
      .sort();
  }
  if (value !== null && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, stableArrayOrder(entry)])
    );
  }
  return value;
}

// ---------------------------------------------------------------------------
// Target identification (reuses the catalogue fingerprint helpers)
// ---------------------------------------------------------------------------

export async function resolveCatalogueTarget(
  prisma: CatalogueInstallClient,
  connectionString: string
): Promise<CatalogueInstallTargetInfo> {
  const endpoint = catalogueEndpoint(connectionString);
  const identity = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    return catalogueTargetIdentity(tx, endpoint);
  });
  return { label: `db-${identity.slice(0, 12)}`, identity };
}

// ---------------------------------------------------------------------------
// Status and plan (read-only)
// ---------------------------------------------------------------------------

async function readStepPresence(
  prisma: CatalogueInstallClient
): Promise<CatalogueInstallStepStatus[]> {
  const [jurisdictionRows, ruleRows, templateRows, settingRows, brokerRows] =
    await Promise.all([
      prisma.jurisdiction.findMany({
        where: { code: { in: SHIPPED_JURISDICTION_CODES } },
        select: { code: true, isActive: true },
      }),
      prisma.legalRule.findMany({
        where: {
          OR: LEGAL_RULES.map((rule) => ({
            key: rule.key,
            jurisdiction: { code: rule.jurisdictionCode },
          })),
        },
        select: {
          key: true,
          isActive: true,
          deletedAt: true,
          jurisdiction: { select: { code: true } },
        },
      }),
      prisma.requestTemplate.findMany({
        where: { key: { in: SHIPPED_TEMPLATE_KEYS } },
        select: { key: true, isActive: true, deletedAt: true },
      }),
      prisma.systemSetting.findMany({
        where: { key: { in: SHIPPED_SETTING_KEYS } },
        select: { key: true },
      }),
      prisma.broker.findMany({
        where: { slug: { in: SHIPPED_BROKER_SLUGS } },
        select: { slug: true, isDemoData: true, deletedAt: true },
      }),
    ]);

  return [
    deriveStepStatus(
      "jurisdictions",
      "Jurisdictions",
      SHIPPED_JURISDICTION_CODES,
      // Only an active row counts as installed. The writers never reactivate
      // an operator-deactivated row, so a deactivated jurisdiction stays
      // missing and the install reports it instead of signalling false
      // readiness.
      jurisdictionRows.filter((row) => row.isActive).map((row) => row.code)
    ),
    deriveStepStatus(
      "legal-rules",
      "Legal rules",
      SHIPPED_RULE_KEYS,
      ruleRows
        .filter((row) => row.isActive && !row.deletedAt)
        .map((row) => `${row.jurisdiction.code}/${row.key}`)
    ),
    deriveStepStatus(
      "templates",
      "Request templates",
      SHIPPED_TEMPLATE_KEYS,
      templateRows.filter((row) => row.isActive && !row.deletedAt).map((row) => row.key)
    ),
    deriveStepStatus(
      "settings",
      "System settings",
      SHIPPED_SETTING_KEYS,
      settingRows.map((row) => row.key)
    ),
    deriveStepStatus(
      "real-brokers",
      "Reviewed broker routes",
      SHIPPED_BROKER_SLUGS,
      // Only a reviewed, non-demo, non-archived row counts as installed. A demo
      // occupant or an operator-archived row keeps the slug missing so the
      // conflict derivation reports it instead of signalling false readiness.
      // isActive is deliberately NOT part of presence: most shipped entries
      // are sourced drafts imported inactive for individual operator opt-in
      // (seedRealBrokerDrafts), and an operator-deactivated route is surfaced
      // per route in the readiness matrix (missing-broker-route with a fix
      // link), not by the catalogue install state.
      brokerRows.filter((row) => !row.isDemoData && !row.deletedAt).map((row) => row.slug)
    ),
  ];
}

export async function getCatalogueInstallStatus(
  prisma: CatalogueInstallClient
): Promise<CatalogueInstallStatusReport> {
  const steps = await readStepPresence(prisma);
  return { state: deriveCatalogueInstallState(steps), steps };
}

export async function planCatalogueInstall(
  prisma: CatalogueInstallClient,
  target: CatalogueInstallTargetInfo
): Promise<CatalogueInstallPlan> {
  const [report, fingerprint] = await Promise.all([
    getCatalogueInstallStatus(prisma),
    readCatalogueFingerprint(prisma),
  ]);
  return {
    ...report,
    target: target.label,
    fingerprint,
    wouldChange: report.state !== "installed",
  };
}

// ---------------------------------------------------------------------------
// Content fingerprint over exactly the rows the writers can write
// ---------------------------------------------------------------------------

const LEGAL_RULE_VERSION_FINGERPRINT_SELECT = {
  legalRuleId: true,
  version: true,
  status: true,
  supportedRequestTypes: true,
  legalBasisText: true,
  deadlineDays: true,
  deadlineRule: true,
  verificationRequirements: true,
  escalationPath: true,
  escalationAuthority: true,
  escalationUrl: true,
  templateClauses: true,
  riskNotes: true,
  requiresLegalReview: true,
  confidence: true,
  sourceUrl: true,
  sourceTitle: true,
  additionalSources: true,
  lastReviewedAt: true,
  reviewedBy: true,
  effectiveFrom: true,
  effectiveUntil: true,
  changeNotes: true,
  createdById: true,
} as const;

async function readCatalogueFingerprint(prisma: CatalogueInstallClient): Promise<string> {
  const managedRulePairs = [...LEGAL_RULES, ...RETIRED_DEFAULT_LEGAL_RULES].map(
    (rule) => ({
      key: rule.key,
      jurisdiction: { code: rule.jurisdictionCode },
    })
  );

  const [jurisdictions, legalRules, templates, settings, brokers] = await Promise.all([
    prisma.jurisdiction.findMany({
      where: { code: { in: SHIPPED_JURISDICTION_CODES } },
      select: {
        code: true,
        name: true,
        countryCode: true,
        region: true,
        description: true,
        isActive: true,
        sortOrder: true,
      },
      orderBy: { code: "asc" },
    }),
    prisma.legalRule.findMany({
      where: { OR: managedRulePairs },
      select: {
        jurisdictionId: true,
        key: true,
        lawName: true,
        shortName: true,
        description: true,
        isActive: true,
        deletedAt: true,
        createdById: true,
        updatedById: true,
        versions: {
          select: LEGAL_RULE_VERSION_FINGERPRINT_SELECT,
          orderBy: { version: "asc" },
        },
      },
      orderBy: [{ jurisdictionId: "asc" }, { key: "asc" }],
    }),
    prisma.requestTemplate.findMany({
      where: { key: { in: SHIPPED_TEMPLATE_KEYS } },
      select: {
        key: true,
        name: true,
        description: true,
        requestType: true,
        channel: true,
        jurisdictionId: true,
        isActive: true,
        hasOperatorPublication: true,
        deletedAt: true,
        createdById: true,
        updatedById: true,
        versions: {
          select: {
            version: true,
            status: true,
            subjectTemplate: true,
            bodyTemplate: true,
            requiredVariables: true,
            optionalVariables: true,
            locale: true,
            changeNotes: true,
            checksum: true,
            createdById: true,
          },
          orderBy: { version: "asc" },
        },
      },
      orderBy: { key: "asc" },
    }),
    prisma.systemSetting.findMany({
      where: { key: { in: SHIPPED_SETTING_KEYS } },
      select: {
        key: true,
        valueJson: true,
        description: true,
        category: true,
        isSensitive: true,
        updatedByUserId: true,
      },
      orderBy: { key: "asc" },
    }),
    prisma.broker.findMany({
      where: { slug: { in: SHIPPED_BROKER_SLUGS } },
      select: {
        slug: true,
        legalName: true,
        tradingNames: true,
        websiteUrl: true,
        category: true,
        subcategories: true,
        countriesServed: true,
        regionsServed: true,
        dataCategories: true,
        privacyEmail: true,
        privacyRequestUrl: true,
        optOutUrl: true,
        webFormUrl: true,
        postalAddress: true,
        apiSupported: true,
        apiNotes: true,
        verificationRequirements: true,
        knownResponseBehavior: true,
        confidenceScore: true,
        sourceUrl: true,
        lastVerifiedAt: true,
        manualReviewRequired: true,
        isActive: true,
        verificationStatus: true,
        productionSendingEnabled: true,
        productionUnsafeFlag: true,
        isDemoData: true,
        riskTier: true,
        notes: true,
        deletedAt: true,
        createdById: true,
        updatedById: true,
        aliases: {
          select: { alias: true, kind: true },
          orderBy: { alias: "asc" },
        },
        contactMethods: {
          select: {
            type: true,
            value: true,
            label: true,
            isPreferred: true,
            isVerified: true,
            verifiedAt: true,
            verifiedBy: true,
            verificationNote: true,
            sourceUrl: true,
            priority: true,
            isActive: true,
            deletedAt: true,
            createdById: true,
            updatedById: true,
          },
          orderBy: [{ type: "asc" }, { value: "asc" }],
        },
        jurisdictionCoverage: {
          select: {
            jurisdictionId: true,
            coverageType: true,
            supportedRequestTypes: true,
            notes: true,
            confidence: true,
            isActive: true,
          },
          orderBy: { jurisdictionId: "asc" },
        },
        seedSources: {
          select: {
            sourceUrl: true,
            sourceTitle: true,
            sourceType: true,
            retrievedAt: true,
            isDemo: true,
            notes: true,
          },
          orderBy: { sourceTitle: "asc" },
        },
      },
      orderBy: { slug: "asc" },
    }),
  ]);

  return fingerprintCatalogueRows({
    jurisdictions,
    legalRules,
    templates,
    settings,
    brokers,
  });
}

// ---------------------------------------------------------------------------
// Apply
// ---------------------------------------------------------------------------

async function detectInstallConflicts(prisma: CatalogueInstallClient): Promise<string[]> {
  const status = await getCatalogueInstallStatus(prisma);
  const missingSlugs =
    status.steps.find((step) => step.key === "real-brokers")?.missing ?? [];
  const occupants = missingSlugs.length
    ? await prisma.broker.findMany({
        where: { slug: { in: missingSlugs } },
        select: { slug: true, isDemoData: true, deletedAt: true },
      })
    : [];
  return deriveInstallConflicts(status.steps, occupants);
}

/**
 * Runs the production-safe writers in dependency order. Idempotent: the
 * writers converge on the shipped data set, and a second run leaves the
 * content fingerprint unchanged, so changed is false and the caller writes no
 * second audit event. Data writes are serialized by the writers' own per-row
 * advisory locks; two truly concurrent first-time applies could still both
 * observe changed=true, which is why callers should serialize the button.
 * Database errors from the writers propagate to the caller.
 */
export async function applyCatalogueInstall(
  prisma: CatalogueInstallClient,
  target: CatalogueInstallTargetInfo
): Promise<CatalogueInstallApplyResult> {
  const before = await readCatalogueFingerprint(prisma);

  const steps: SeedStepResult[] = [];
  steps.push(await seedJurisdictions(prisma));
  steps.push(await seedLegalRules(prisma));
  steps.push(await seedRequestTemplates(prisma));
  steps.push(await seedRealBrokerDrafts(prisma));
  steps.push(await seedSystemSettings(prisma));

  const after = await readCatalogueFingerprint(prisma);
  const changed = before !== after;
  const conflicts = await detectInstallConflicts(prisma);

  return {
    target: target.label,
    status: summariseApplyStatus(changed, conflicts),
    changed,
    fingerprint: after,
    steps,
    conflicts,
  };
}
