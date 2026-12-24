/**
 * Deterministic catalogue coverage measurement and reporting.
 *
 * Computes machine-readable and human-readable coverage matrices directly from
 * the shipped jurisdiction, legal rule, request template, and real-broker
 * catalogues without requiring a database connection.
 */
import type { ContactMethodType, RequestChannel, RequestType } from "@prisma/client";
import { requestChannelForContact } from "@/lib/brokers/sendable";
import { classifyRuleBasis, isScheduledRuleVersion } from "@/lib/jurisdiction/basis";
import { INITIAL_REQUEST_TYPES } from "@/lib/requests/initial";
import { US_STATES } from "@/lib/jurisdiction/locations";
import { COUNTRY_NAMES } from "@/lib/jurisdiction/types";
import { templateChannels } from "@/lib/templates/scopes";
import { JURISDICTIONS, type JurisdictionSeed } from "@/prisma/seeds/data/jurisdictions";
import { LEGAL_RULES, type LegalRuleSeed } from "@/prisma/seeds/data/legal-rules";
import {
  REAL_BROKER_DRAFTS,
  type RealBrokerDraftSeed,
} from "@/prisma/seeds/data/real-brokers";
import {
  REQUEST_TEMPLATES,
  type RequestTemplateSeed,
} from "@/prisma/seeds/data/templates";

export interface RegionCoverageCell {
  requestType: RequestType;
  ruleSupported: boolean;
  ruleMode: "statutory" | "voluntary" | "scheduled" | "unsupported";
  templateAvailable: boolean;
  templateLocales: string[];
  activeRealBrokerCount: number;
  unverifiedBrokerCount: number;
  manualBrokerCount: number;
  emailBrokerCount: number;
  channels: ContactMethodType[];
  requestChannels: RequestChannel[];
  actionableWithoutSmtp: boolean;
}

export interface JurisdictionCoverageRow {
  code: string;
  name: string;
  countryCode: string;
  region: string | null;
  isActive: boolean;
  publishedRuleCount: number;
  draftRuleCount: number;
  supportedInitialTypes: RequestType[];
  actionableInitialTypes: RequestType[];
  activeRealBrokerCount: number;
  totalRealBrokerCount: number;
  cells: RegionCoverageCell[];
}

export interface CoverageSummary {
  generatedAt: string;
  selectableCountries: number;
  selectableUsStatesAndDc: number;
  totalJurisdictions: number;
  activeJurisdictions: number;
  totalLegalRules: number;
  publishedLegalRuleVersions: number;
  draftLegalRuleVersions: number;
  totalTemplates: number;
  publishedTemplates: number;
  templateLocales: string[];
  totalRealBrokers: number;
  activeReviewedRealBrokers: number;
  inactiveDraftRealBrokers: number;
  jurisdictionsWithActiveRealBrokers: number;
  supportedInitialPairs: number;
  scheduledInitialPairs: number;
  unsupportedInitialPairs: number;
  actionableInitialPairsWithoutSmtp: number;
  actionablePairCoveragePct: number;
  priorityJurisdictions: {
    code: string;
    present: boolean;
    active: boolean;
    publishedRules: number;
    activeRealBrokers: number;
    actionableTypes: number;
  }[];
}

export interface CoverageReport {
  summary: CoverageSummary;
  jurisdictions: JurisdictionCoverageRow[];
}

export const PRIORITY_JURISDICTION_CODES: readonly string[] = [
  // EU 27
  "AT",
  "BE",
  "BG",
  "HR",
  "CY",
  "CZ",
  "DK",
  "EE",
  "FI",
  "FR",
  "DE",
  "GR",
  "HU",
  "IE",
  "IT",
  "LV",
  "LT",
  "LU",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SK",
  "SI",
  "ES",
  "SE",
  // Remaining EEA
  "IS",
  "LI",
  "NO",
  // UK & Switzerland
  "GB",
  "CH",
  // US statutory + fallback
  "US-CA",
  "US-CO",
  "US-CT",
  "US-VA",
  "US-TX",
  "US-OTHER",
  // Canada + provincial frameworks
  "CA",
  "CA-QC",
  "CA-AB",
  "CA-BC",
  // APAC & Americas & Africa priority
  "AU",
  "NZ",
  "BR",
  "MX",
  "AR",
  "ZA",
  "IN",
  "JP",
  "KR",
  "SG",
];

export function isPublishedNow(
  version: LegalRuleSeed["versions"][number],
  now: Date
): boolean {
  if (version.status !== "PUBLISHED") return false;
  const from = new Date(version.effectiveFrom);
  if (from > now) return false;
  if (version.effectiveUntil && new Date(version.effectiveUntil) <= now) return false;
  return true;
}

function brokerChannel(broker: RealBrokerDraftSeed): ContactMethodType {
  if ("contactType" in broker && broker.contactType) {
    return broker.contactType;
  }
  return "PRIVACY_PORTAL_URL";
}

function isManualRequestChannel(channel: RequestChannel): boolean {
  return channel === "WEB_FORM" || channel === "POSTAL" || channel === "DROP";
}

function ruleAllowsChannel(
  version: LegalRuleSeed["versions"][number],
  channel: RequestChannel
): boolean {
  const allowed = version.verificationRequirements?.allowedChannels;
  if (!allowed || allowed.length === 0) return true;
  return allowed.includes(channel);
}

export function buildCoverageReport(
  input: {
    jurisdictions?: readonly JurisdictionSeed[];
    legalRules?: readonly LegalRuleSeed[];
    templates?: readonly RequestTemplateSeed[];
    realBrokers?: readonly RealBrokerDraftSeed[];
    now?: Date;
  } = {}
): CoverageReport {
  const jurisdictions = input.jurisdictions ?? JURISDICTIONS;
  const legalRules = input.legalRules ?? LEGAL_RULES;
  const templates = input.templates ?? REQUEST_TEMPLATES;
  const realBrokers = input.realBrokers ?? REAL_BROKER_DRAFTS;
  const now = input.now ?? new Date();

  const publishedTemplates = templates.filter((t) => t.version.status === "PUBLISHED");
  const templateLocales = [
    ...new Set(publishedTemplates.map((t) => t.version.locale)),
  ].sort();

  let supportedInitialPairs = 0;
  let scheduledInitialPairs = 0;
  let unsupportedInitialPairs = 0;
  let actionableInitialPairsWithoutSmtp = 0;

  const rows: JurisdictionCoverageRow[] = jurisdictions.map((j) => {
    const jRules = legalRules.filter((r) => r.jurisdictionCode === j.code);
    const activeVersions = jRules.flatMap((r) =>
      r.versions
        .filter((v) => isPublishedNow(v, now))
        .map((v) => ({ rule: r, version: v }))
    );
    const futureOrDraftVersions = jRules.flatMap((r) =>
      r.versions.filter((v) => isScheduledRuleVersion(v, now))
    );

    const matchingBrokers = realBrokers.filter((b) => b.coverageCodes.includes(j.code));
    const activeMatchingBrokers = matchingBrokers.filter(
      (b) => b.verifiedManualRoute !== undefined
    );

    const cells: RegionCoverageCell[] = INITIAL_REQUEST_TYPES.map((requestType) => {
      const supporting = activeVersions.filter((entry) =>
        entry.version.supportedRequestTypes.includes(requestType)
      );
      const scheduled = futureOrDraftVersions.filter((v) =>
        v.supportedRequestTypes.includes(requestType)
      );

      let ruleMode: RegionCoverageCell["ruleMode"] = "unsupported";
      if (supporting.length > 0) {
        // Same shared signal as the public availability action: a cell is
        // voluntary only when every effective published rule supporting the
        // request type is explicitly voluntary.
        const basis = classifyRuleBasis(
          supporting.map(({ rule, version }) => ({
            key: rule.key,
            lawName: rule.lawName,
            legalBasisText: version.legalBasisText,
          }))
        );
        ruleMode = basis === "voluntary-only" ? "voluntary" : "statutory";
      } else if (scheduled.length > 0) {
        ruleMode = "scheduled";
      }

      const ruleSupported = supporting.length > 0;
      const unverifiedBrokerCount = matchingBrokers.filter(
        (b) =>
          b.verifiedManualRoute === undefined &&
          b.supportedRequestTypes.includes(requestType)
      ).length;

      // Evaluate each active reviewed broker against runtime channel, legal-rule
      // allowedChannels, and template channel compatibility (templateChannels).
      const eligibleBrokers = activeMatchingBrokers.filter((b) => {
        if (!b.supportedRequestTypes.includes(requestType)) return false;
        const channel = requestChannelForContact(brokerChannel(b));
        const ruleAllows =
          supporting.length > 0 &&
          supporting.some(({ version }) => ruleAllowsChannel(version, channel));
        if (!ruleAllows) return false;
        const compatibleChannels = templateChannels(channel);
        return publishedTemplates.some(
          (t) =>
            t.requestType === requestType &&
            compatibleChannels.includes(t.channel) &&
            (t.jurisdictionCode === j.code || t.jurisdictionCode === undefined)
        );
      });

      const channels = [...new Set(eligibleBrokers.map((b) => brokerChannel(b)))].sort();
      const requestChannels = [
        ...new Set(
          eligibleBrokers.map((b) => requestChannelForContact(brokerChannel(b)))
        ),
      ].sort();
      const compatibleTemplateChannelSet = new Set(
        requestChannels.flatMap((ch) => templateChannels(ch))
      );
      const matchingTemplates = publishedTemplates.filter(
        (t) =>
          t.requestType === requestType &&
          (t.jurisdictionCode === j.code || t.jurisdictionCode === undefined) &&
          (compatibleTemplateChannelSet.size === 0 ||
            compatibleTemplateChannelSet.has(t.channel))
      );
      const locales = [...new Set(matchingTemplates.map((t) => t.version.locale))].sort();
      const templateAvailable = matchingTemplates.length > 0;

      const manualBrokerCount = eligibleBrokers.filter((b) =>
        isManualRequestChannel(requestChannelForContact(brokerChannel(b)))
      ).length;
      const emailBrokerCount = eligibleBrokers.filter(
        (b) => requestChannelForContact(brokerChannel(b)) === "EMAIL"
      ).length;
      const actionableWithoutSmtp =
        j.isActive && ruleSupported && templateAvailable && manualBrokerCount > 0;

      if (j.isActive) {
        if (ruleSupported) {
          supportedInitialPairs++;
          if (actionableWithoutSmtp) {
            actionableInitialPairsWithoutSmtp++;
          }
        } else if (ruleMode === "scheduled") {
          scheduledInitialPairs++;
        } else {
          unsupportedInitialPairs++;
        }
      }

      return {
        requestType,
        ruleSupported,
        ruleMode,
        templateAvailable,
        templateLocales: locales,
        activeRealBrokerCount: eligibleBrokers.length,
        unverifiedBrokerCount,
        manualBrokerCount,
        emailBrokerCount,
        channels,
        requestChannels,
        actionableWithoutSmtp,
      };
    });

    return {
      code: j.code,
      name: j.name,
      countryCode: j.countryCode,
      region: j.region ?? null,
      isActive: j.isActive,
      publishedRuleCount: activeVersions.length,
      draftRuleCount: futureOrDraftVersions.length,
      supportedInitialTypes: cells
        .filter((c) => c.ruleSupported)
        .map((c) => c.requestType),
      actionableInitialTypes: cells
        .filter((c) => c.actionableWithoutSmtp)
        .map((c) => c.requestType),
      activeRealBrokerCount: activeMatchingBrokers.length,
      totalRealBrokerCount: matchingBrokers.length,
      cells,
    };
  });

  const rowMap = new Map(rows.map((r) => [r.code, r]));
  const publishedLegalRuleVersions = legalRules.reduce(
    (acc, r) => acc + r.versions.filter((v) => v.status === "PUBLISHED").length,
    0
  );
  const draftLegalRuleVersions = legalRules.reduce(
    (acc, r) => acc + r.versions.filter((v) => v.status === "DRAFT").length,
    0
  );
  const activeReviewedRealBrokers = realBrokers.filter(
    (b) => b.verifiedManualRoute !== undefined
  ).length;

  const summary: CoverageSummary = {
    generatedAt: now.toISOString(),
    selectableCountries: Object.keys(COUNTRY_NAMES).length,
    selectableUsStatesAndDc: Object.keys(US_STATES).length,
    totalJurisdictions: jurisdictions.length,
    activeJurisdictions: jurisdictions.filter((j) => j.isActive).length,
    totalLegalRules: legalRules.length,
    publishedLegalRuleVersions,
    draftLegalRuleVersions,
    totalTemplates: templates.length,
    publishedTemplates: publishedTemplates.length,
    templateLocales,
    totalRealBrokers: realBrokers.length,
    activeReviewedRealBrokers,
    inactiveDraftRealBrokers: realBrokers.length - activeReviewedRealBrokers,
    jurisdictionsWithActiveRealBrokers: rows.filter((r) => r.activeRealBrokerCount > 0)
      .length,
    supportedInitialPairs,
    scheduledInitialPairs,
    unsupportedInitialPairs,
    actionableInitialPairsWithoutSmtp,
    actionablePairCoveragePct:
      supportedInitialPairs > 0
        ? Math.round((actionableInitialPairsWithoutSmtp / supportedInitialPairs) * 1000) /
          10
        : 0,
    priorityJurisdictions: PRIORITY_JURISDICTION_CODES.map((code) => {
      const row = rowMap.get(code);
      return {
        code,
        present: Boolean(row),
        active: row?.isActive ?? false,
        publishedRules: row?.publishedRuleCount ?? 0,
        activeRealBrokers: row?.activeRealBrokerCount ?? 0,
        actionableTypes: row?.actionableInitialTypes.length ?? 0,
      };
    }),
  };

  return { summary, jurisdictions: rows };
}

export function renderCoverageMarkdown(report: CoverageReport): string {
  const { summary, jurisdictions } = report;
  const lines: string[] = [
    "# Brokermogger Catalogue Coverage Report",
    "",
    `Generated: ${summary.generatedAt}`,
    "",
    "## Summary Metrics",
    "",
    "| Metric | Value |",
    "| --- | ---: |",
    `| Selectable countries | ${summary.selectableCountries} |`,
    `| Selectable US states + DC | ${summary.selectableUsStatesAndDc} |`,
    `| Configured jurisdictions (active / total) | ${summary.activeJurisdictions} / ${summary.totalJurisdictions} |`,
    `| Legal rules (published / draft versions) | ${summary.totalLegalRules} (${summary.publishedLegalRuleVersions} published, ${summary.draftLegalRuleVersions} draft) |`,
    `| Request templates (published / total) | ${summary.publishedTemplates} / ${summary.totalTemplates} |`,
    `| Template locales | ${summary.templateLocales.join(", ")} |`,
    `| Real-world brokers (active reviewed / unverified drafts / total) | ${summary.activeReviewedRealBrokers} / ${summary.inactiveDraftRealBrokers} / ${summary.totalRealBrokers} |`,
    `| Jurisdictions with >=1 active real broker | ${summary.jurisdictionsWithActiveRealBrokers} / ${summary.activeJurisdictions} |`,
    `| Actionable (jurisdiction, request type) pairs without SMTP | ${summary.actionableInitialPairsWithoutSmtp} / ${summary.supportedInitialPairs} (${summary.actionablePairCoveragePct}%) |`,
    `| Scheduled (future/draft) initial pairs | ${summary.scheduledInitialPairs} |`,
    `| Unsupported initial pairs | ${summary.unsupportedInitialPairs} |`,
    "",
    "## Priority Jurisdictions Status",
    "",
    "| Code | Present | Active | Published rules | Active real brokers | Actionable request types |",
    "| --- | --- | --- | ---: | ---: | ---: |",
    ...summary.priorityJurisdictions.map(
      (p) =>
        `| ${p.code} | ${p.present ? "Yes" : "No"} | ${p.active ? "Yes" : "No"} | ${p.publishedRules} | ${p.activeRealBrokers} | ${p.actionableTypes} |`
    ),
    "",
    "## Jurisdiction Coverage Matrix",
    "",
    "| Code | Name | Active | Rules | Active real brokers | Supported types | Actionable types (no SMTP) |",
    "| --- | --- | --- | ---: | ---: | --- | --- |",
    ...jurisdictions.map(
      (j) =>
        `| ${j.code} | ${j.name} | ${j.isActive ? "Yes" : "No"} | ${j.publishedRuleCount} | ${j.activeRealBrokerCount} | ${j.supportedInitialTypes.join(", ") || "—"} | ${j.actionableInitialTypes.join(", ") || "—"} |`
    ),
    "",
  ];
  return lines.join("\n");
}
