#!/usr/bin/env tsx
/**
 * D2 backfill: route-level identity (BrokerRequestRoute) + one-to-one
 * coverage-review satellite (BrokerJurisdictionCoverageReview). Run
 * post-migrate (ruling Q5); the migration itself is DDL only.
 *
 *   npx tsx scripts/backfill-broker-routes.ts            # dry run: plan only, no writes
 *   npx tsx scripts/backfill-broker-routes.ts --apply    # apply in one transaction
 *
 * Apply serializes on the catalogue and locks broker parents before reading.
 * R1/R3 demote unsupported legacy claims, R2 fills source URLs only. R4
 * verifies the exact shipped destination and scopes route and coverage
 * independently. Never revive history, overwrite operator evidence or
 * assume that the legal rule alone confirms a broker-specific claim.
 */
import "dotenv/config";
import { parseArgs } from "node:util";

import type { Prisma, PrismaClient, RequestType } from "@prisma/client";
import { createPrismaClient } from "@/lib/db/createPrismaClient";
import {
  assertRouteCreationStatus,
  routeMatchingRequirementsSchema,
  selectBindableVersion,
} from "@/lib/brokers/routes";
import { requestChannelForContact } from "@/lib/brokers/sendable";
import { writeAuditEntry } from "@/lib/audit/record";
import { appendAuditLogInTransaction } from "@/lib/db/repositories/auditAppend";
import { systemActor } from "@/lib/permissions/actor";
import { canonicalJson } from "@/lib/security/crypto";
import { sourcedBrokerSeedData, reviewedSeedContact } from "@/prisma/seeds/realBrokers";
import { GERMANY_BROKER_PILOT } from "@/prisma/seeds/data/germany-brokers";
import { GERMANY_POSTAL_RIGHTS_BROKERS } from "@/prisma/seeds/data/germany-postal-rights";
import {
  REAL_BROKER_DRAFTS,
  type BrokerRouteSeed,
  type RealBrokerDraftSeed,
  type ReviewedPostalBrokerSeed,
} from "@/prisma/seeds/data/real-brokers";

type Tx = Prisma.TransactionClient;

/** P0 containment fix (08fc834): kaspr keeps its reviewed voluntary claim. */
const BLANKET_PRESERVE_SLUGS: readonly string[] = ["kaspr"];

/** Rows in these jurisdictions receive no legacy or satellite writes. */
const BACKFILL_SKIPPED_JURISDICTION_CODES: readonly string[] = ["US-CA"];

type SeedEntry = RealBrokerDraftSeed | ReviewedPostalBrokerSeed;

/** Every seed entry that declares a D2 foundation route. */
const DECLARED_ROUTE_ENTRIES: readonly SeedEntry[] = [
  ...GERMANY_BROKER_PILOT,
  ...GERMANY_POSTAL_RIGHTS_BROKERS,
  ...REAL_BROKER_DRAFTS,
].filter((entry) => entry.routeSeed && entry.verifiedManualRoute);

export interface BackfillReport {
  mode: "dry-run" | "applied";
  r1BlanketDemotions: { broker: string; rows: number }[];
  r1Preserved: { broker: string; rows: number }[];
  r2SingletonMetadata: {
    broker: string;
    jurisdictionCode: string;
    result: "created" | "updated";
  }[];
  r3StatutoryDemotions: { broker: string; jurisdictionCode: string }[];
  declaredRoutes: {
    slug: string;
    jurisdictionCode: string;
    requestType: string;
    /** Actual persisted route status (never the declaration's aspiration). */
    status: string | null;
    result:
      | "created"
      | "existing"
      | "missing-broker"
      | "missing-jurisdiction"
      | "historical"
      | "unverified-contact"
      | "missing-contact";
    /** Actual persisted binding state. */
    boundVersion: boolean;
  }[];
  declaredCoveragePackages: {
    slug: string;
    jurisdictionCode: string;
    bound: boolean;
    result: "created" | "updated" | "existing" | "skipped" | "missing-coverage";
  }[];
  warnings: string[];
}

type CoverageReviewRow = {
  requiresLegalReview: boolean;
  reviewedAt: Date | null;
  reviewedBy: string | null;
  sourceUrl: string | null;
  legalRuleVersionId: string | null;
};

type CoverageRow = {
  id: string;
  brokerId: string;
  jurisdictionId: string;
  coverageType: "STATUTORY" | "VOLUNTARY_OPT_OUT" | "UNKNOWN";
  supportedRequestTypes: readonly string[];
  notes: string | null;
  confidence: string;
  review: CoverageReviewRow | null;
  jurisdiction: { code: string };
};

/**
 * Rows with a recorded HUMAN review are never demoted or re-flagged. Human
 * review means an explicitly cleared flag or complete reviewedAt+reviewedBy
 * evidence — a bare retrieval timestamp (reviewedAt with a null reviewer,
 * e.g. copied from a seed source) is source retrieval, not human review.
 */
function hasRecordedReviewValue(review: CoverageReviewRow | null): boolean {
  return (
    review !== null &&
    (review.requiresLegalReview === false ||
      (review.reviewedAt !== null && review.reviewedBy !== null))
  );
}

function hasRecordedReview(row: CoverageRow): boolean {
  return hasRecordedReviewValue(row.review);
}

/** Satellite absence is the fail-closed default (requiresLegalReview=true). */
function reviewFlagIsTrue(row: CoverageRow): boolean {
  return row.review === null || row.review.requiresLegalReview !== false;
}

function coverageGroupKey(row: CoverageRow): string {
  return [
    row.coverageType,
    [...row.supportedRequestTypes].sort().join(","),
    row.notes ?? "",
    row.confidence,
  ].join("|");
}

async function findBindableVersion(
  tx: Tx,
  jurisdictionId: string,
  ruleKey: string,
  types: readonly RequestType[],
  now: Date
) {
  const rule = await tx.legalRule.findUnique({
    where: { jurisdictionId_key: { jurisdictionId, key: ruleKey } },
    include: {
      versions: { where: { status: "PUBLISHED" }, orderBy: { version: "desc" } },
    },
  });
  if (!rule) return null;
  return selectBindableVersion(
    rule.versions.map((version) => ({ ...version, legalRule: rule })),
    jurisdictionId,
    types,
    now
  );
}

async function run(
  tx: Tx,
  apply: boolean,
  now: Date,
  entries: readonly SeedEntry[]
): Promise<BackfillReport> {
  const report: BackfillReport = {
    mode: apply ? "applied" : "dry-run",
    r1BlanketDemotions: [],
    r1Preserved: [],
    r2SingletonMetadata: [],
    r3StatutoryDemotions: [],
    declaredRoutes: [],
    declaredCoveragePackages: [],
    warnings: [],
  };

  const jurisdictions = await tx.jurisdiction.findMany({
    select: { id: true, code: true },
  });
  const jurisdictionIdByCode = new Map(jurisdictions.map((j) => [j.code, j.id]));

  // Editors serialize contact, coverage and route changes on the parent.
  // Limit writes to IDs actually locked, excluding concurrent new installs.
  const locked = apply
    ? await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Broker"
      WHERE NOT "isDemoData" AND "deletedAt" IS NULL AND slug <> 'liveramp'
      ORDER BY slug FOR UPDATE`
    : null;
  const brokers = await tx.broker.findMany({
    where: {
      isDemoData: false,
      deletedAt: null,
      slug: { not: "liveramp" },
      ...(locked ? { id: { in: locked.map((row) => row.id) } } : {}),
    },
    orderBy: { slug: "asc" },
    include: {
      jurisdictionCoverage: {
        orderBy: { jurisdictionId: "asc" },
        include: {
          jurisdiction: { select: { code: true } },
          review: true,
        },
      },
      contactMethods: {
        where: { deletedAt: null },
        select: {
          id: true,
          type: true,
          value: true,
          verificationNote: true,
          isActive: true,
          isVerified: true,
          verifiedAt: true,
          verifiedBy: true,
          sourceUrl: true,
        },
      },
      seedSources: {
        where: { isDemo: false, sourceType: "OFFICIAL_PRIVACY_PAGE" },
        select: { sourceUrl: true, sourceTitle: true, retrievedAt: true },
      },
    },
  });

  const declaredKeys = new Set(
    entries.map((entry) => `${entry.slug}:${entry.routeSeed!.jurisdictionCode}`)
  );
  // Rows whose review package the declared-route loop applies itself.
  const declaredCoverageKeys = new Set(
    entries
      .filter((entry) => entry.verifiedManualRoute!.coverageRequiresLegalReview === false)
      .map((entry) => `${entry.slug}:${entry.routeSeed!.jurisdictionCode}`)
  );

  // B5a resulting-state overlay. The broker/coverage snapshot above is loaded
  // once, but R1/R3 demotions and R2/package satellite writes earlier in THIS
  // run change the state the declared-package loop must reason about. The
  // overlay records this run's own mutation decisions — computed identically
  // in dry-run and apply (a plain reload would diverge: dry-run sees no
  // writes) — so both modes evaluate the same resulting state:
  // - resultingCoverageTypeById: coverageId -> coverageType after R1/R3
  //   demotions (supportedRequestTypes are never mutated by any step, so the
  //   snapshot's request-type list is already the resulting one);
  // - resultingReviewById: coverageId -> satellite row after R2 or package
  //   creates/updates earlier in this run.
  const resultingCoverageTypeById = new Map<string, CoverageRow["coverageType"]>();
  const resultingReviewById = new Map<string, CoverageReviewRow>();

  // ---- R1 + R2 + R3: coverage rows -------------------------------------
  for (const broker of brokers) {
    const groups = new Map<string, CoverageRow[]>();
    for (const row of broker.jurisdictionCoverage) {
      const key = coverageGroupKey(row);
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
    }
    const demotedRows: string[] = [];
    let preservedRows = 0;
    for (const group of groups.values()) {
      const blanket = group.length >= 2;
      for (const row of group) {
        if (hasRecordedReview(row)) continue;
        if (BACKFILL_SKIPPED_JURISDICTION_CODES.includes(row.jurisdiction.code)) continue;
        if (blanket) {
          // R1: legacy demotion only. The satellite is left untouched — its
          // absence (or an uncleared flag) already represents
          // requiresLegalReview=true.
          if (
            BLANKET_PRESERVE_SLUGS.includes(broker.slug) &&
            row.coverageType === "VOLUNTARY_OPT_OUT"
          ) {
            preservedRows += 1;
            continue;
          }
          if (row.coverageType === "UNKNOWN" && reviewFlagIsTrue(row)) continue;
          demotedRows.push(row.id);
          // B5a overlay: the resulting coverageType after this run's demotion
          // (recorded in dry-run too, so both modes agree).
          resultingCoverageTypeById.set(row.id, "UNKNOWN");
          continue;
        }
        // Singleton rows.
        if (
          row.coverageType === "STATUTORY" &&
          !declaredKeys.has(`${broker.slug}:${row.jurisdiction.code}`)
        ) {
          // R3: no explicit declaration, no deterministic binding -> UNKNOWN.
          // Legacy demotion only; the satellite keeps its fail-closed default.
          resultingCoverageTypeById.set(row.id, "UNKNOWN");
          if (apply) {
            await tx.brokerJurisdictionCoverage.update({
              where: { id: row.id },
              data: { coverageType: "UNKNOWN" },
            });
          }
          report.r3StatutoryDemotions.push({
            broker: broker.slug,
            jurisdictionCode: row.jurisdiction.code,
          });
          continue;
        }
        // R2: singleton review metadata on the satellite, missing-values-only.
        // Rows with a declared review package are handled by the declared
        // route loop below instead. UNKNOWN rows are excluded on EVERY run so
        // an R3 demotion in a previous run cannot fall into R2 later and
        // break re-run idempotency; R2 stays available for eligible
        // non-blanket, non-UNKNOWN rows. Absent evidence stays NULL — nothing
        // is fabricated, and satellite absence keeps the fail-closed default.
        if (row.coverageType === "UNKNOWN") continue;
        if (declaredCoverageKeys.has(`${broker.slug}:${row.jurisdiction.code}`)) continue;
        const verifiedContacts = broker.contactMethods.filter(
          (contact) => contact.isVerified && contact.isActive
        );
        // A retrieval or contact check is never evidence of a coverage review.
        // Leave both review fields alone, even on a partially filled row.
        const sourceUrl =
          verifiedContacts.length === 1
            ? verifiedContacts[0]!.sourceUrl
            : broker.seedSources.length === 1
              ? broker.seedSources[0]!.sourceUrl
              : null;
        if (!sourceUrl || row.review?.sourceUrl != null) continue;
        const review = row.review;
        report.r2SingletonMetadata.push({
          broker: broker.slug,
          jurisdictionCode: row.jurisdiction.code,
          result: review ? "updated" : "created",
        });
        resultingReviewById.set(
          row.id,
          review
            ? { ...review, sourceUrl }
            : {
                requiresLegalReview: true,
                sourceUrl,
                reviewedAt: null,
                reviewedBy: null,
                legalRuleVersionId: null,
              }
        );
        if (apply) {
          if (review)
            await tx.brokerJurisdictionCoverageReview.update({
              where: { coverageId: row.id },
              data: { sourceUrl },
            });
          else
            await tx.brokerJurisdictionCoverageReview.create({
              data: { coverageId: row.id, requiresLegalReview: true, sourceUrl },
            });
        }
      }
    }
    if (demotedRows.length > 0) {
      if (apply)
        await tx.brokerJurisdictionCoverage.updateMany({
          where: { brokerId: broker.id, id: { in: demotedRows } },
          data: { coverageType: "UNKNOWN" },
        });
      report.r1BlanketDemotions.push({ broker: broker.slug, rows: demotedRows.length });
    }
    if (preservedRows > 0)
      report.r1Preserved.push({ broker: broker.slug, rows: preservedRows });
  }

  // ---- R4: declared routes + coverage review packages --------------------
  for (const entry of entries) {
    const declaration = entry.routeSeed as BrokerRouteSeed;
    if (BACKFILL_SKIPPED_JURISDICTION_CODES.includes(declaration.jurisdictionCode)) {
      continue;
    }
    const reviewed = entry.verifiedManualRoute!;
    const broker = brokers.find((candidate) => candidate.slug === entry.slug);
    const jurisdictionId = jurisdictionIdByCode.get(declaration.jurisdictionCode);
    const base = {
      slug: entry.slug,
      jurisdictionCode: declaration.jurisdictionCode,
      requestType: declaration.requestType,
    };
    if (!broker) {
      report.declaredRoutes.push({
        ...base,
        status: null,
        result: "missing-broker",
        boundVersion: false,
      });
      report.warnings.push(
        `${entry.slug}: broker row not found; skipping declared route (install the catalogue first).`
      );
      continue;
    }
    if (!jurisdictionId) {
      report.declaredRoutes.push({
        ...base,
        status: null,
        result: "missing-jurisdiction",
        boundVersion: false,
      });
      report.warnings.push(
        `${entry.slug}: jurisdiction ${declaration.jurisdictionCode} not found; skipping declared route.`
      );
      continue;
    }

    const identity = {
      brokerId: broker.id,
      jurisdictionId,
      requestType: declaration.requestType,
      channel: declaration.channel,
    };
    const routes = await tx.brokerRequestRoute.findMany({
      where: identity,
      select: {
        status: true,
        deletedAt: true,
        legalRuleVersionId: true,
        contactMethodId: true,
      },
    });
    const existing = routes.find((row) => !row.deletedAt && row.status !== "RETIRED");
    if (!existing && routes.length) {
      report.declaredRoutes.push({
        ...base,
        result: "historical",
        status: null,
        boundVersion: false,
      });
      report.warnings.push(
        `${entry.slug}: archived or retired route preserved. Automatic replacement is disabled.`
      );
      continue;
    }
    const expected = sourcedBrokerSeedData(entry);
    const candidates = broker.contactMethods.filter(
      (method) =>
        method.isActive && requestChannelForContact(method.type) === declaration.channel
    );
    const contact = reviewedSeedContact(entry, candidates, now);
    if (
      !contact ||
      (existing && existing.contactMethodId !== contact.id) ||
      broker.productionUnsafeFlag ||
      broker.legalName !== entry.legalName ||
      broker.sourceUrl !== entry.sourceUrl ||
      broker.verificationStatus !== expected.verificationStatus ||
      broker.lastVerifiedAt?.getTime() !== expected.lastVerifiedAt?.getTime() ||
      canonicalJson(broker.verificationRequirements) !==
        canonicalJson(expected.verificationRequirements) ||
      !broker.seedSources.some(
        (source) =>
          source.sourceUrl === entry.sourceUrl &&
          source.sourceTitle === entry.sourceTitle &&
          source.retrievedAt.getTime() === expected.lastVerifiedAt?.getTime()
      )
    ) {
      report.declaredRoutes.push({
        ...base,
        result: existing
          ? "existing"
          : candidates.length
            ? "unverified-contact"
            : "missing-contact",
        status: existing?.status ?? null,
        boundVersion: existing?.legalRuleVersionId != null,
      });
      report.warnings.push(
        candidates.length
          ? `${entry.slug}: destination or review evidence is ambiguous or differs from the declaration. Review manually.`
          : `${entry.slug}: no active contact method matches channel ${declaration.channel}; skipping declared route.`
      );
      continue;
    }

    // Deterministic version binding for the route (route request type only,
    // route key only). B6: an absent legalRuleKey on a STATUTORY claim is a
    // binding failure, not a voluntary case — the claim stays fail-closed:
    // never create REVIEWED/ACTIVE on a null binding (no guessed link).
    // Voluntary no-key declarations may stay REVIEWED. The coverage package
    // below is evaluated independently against its own key and resulting
    // state, so these warnings state the ROUTE outcome only.
    const claimIsStatutory = reviewed.coverageType === "STATUTORY";
    let boundVersionId: string | null = null;
    let bindingFailed = false;
    if (declaration.legalRuleKey) {
      const version = await findBindableVersion(
        tx,
        jurisdictionId,
        declaration.legalRuleKey,
        [declaration.requestType],
        now
      );
      if (version) boundVersionId = version.id;
      else {
        bindingFailed = true;
        report.warnings.push(
          `${entry.slug}: no reviewed in-force version of route key ${declaration.legalRuleKey} binds ${declaration.requestType} in ${declaration.jurisdictionCode}; fail-closed — a creation is declined to UNVERIFIED with a null binding and null review evidence, and an existing route is left untouched (no guessed link).`
        );
      }
    } else if (claimIsStatutory) {
      bindingFailed = true;
      report.warnings.push(
        `${entry.slug}: STATUTORY claim declares no route legalRuleKey; fail-closed — a creation is declined to UNVERIFIED with a null binding and null review evidence, and an existing route is left untouched (no guessed link).`
      );
    }
    // Creation status: a failed required binding downgrades creation to
    // UNVERIFIED with null review evidence, preserving deterministic identity.
    const creationStatus =
      bindingFailed && declaration.status !== "UNVERIFIED"
        ? "UNVERIFIED"
        : declaration.status;

    if (!existing) {
      // Fail-closed creation carries no review clearance evidence.
      const reviewedAt =
        creationStatus === "REVIEWED" ? new Date(reviewed.reviewedAt) : null;
      const reviewedBy = creationStatus === "REVIEWED" ? reviewed.reviewedBy : null;
      assertRouteCreationStatus(creationStatus, { reviewedAt, reviewedBy });
      if (apply) {
        await tx.brokerRequestRoute.create({
          data: {
            ...identity,
            status: creationStatus,
            contactMethodId: contact.id,
            legalRuleVersionId: boundVersionId,
            templateKey: declaration.templateKey,
            matchingRequirements: routeMatchingRequirementsSchema.parse({
              identityDocument: false,
              accountRequired: entry.accountRequired,
              notarised: false,
              matchingDetail: declaration.matchingDetail ?? "none",
              notes: "",
            }),
            sourceUrl: entry.sourceUrl,
            sourceTitle: entry.sourceTitle,
            evidenceNote: reviewed.verificationNote,
            reviewedAt,
            reviewedBy,
          },
        });
      }
    }
    report.declaredRoutes.push({
      ...base,
      status: existing?.status ?? creationStatus,
      result: existing ? "existing" : "created",
      boundVersion: existing
        ? existing.legalRuleVersionId !== null
        : boundVersionId !== null,
    });

    // Declared coverage review package (B5a/B5b/B6a): evaluated independently
    // of the route BINDING outcome (reached only when the route was created
    // or already exists — a missing-contact skip above bypasses this loop),
    // against the ACTUAL RESULTING coverage+satellite state — read through
    // the B5a overlay, not the load-time snapshot, so dry-run and apply
    // agree even when R1/R3 demoted the row or R2/the package loop wrote
    // its satellite earlier in this same run.
    // - B6a: the package resolves the COVERAGE key
    //   (verifiedManualRoute.legalRuleKey) against ALL resulting coverage
    //   request types, mirroring the seed emitters; the route key governs
    //   route creation only.
    // - Resulting binding = an existing non-null binding (preserved, but
    //   validated against every resulting coverage request type) when present,
    //   otherwise the coverage key resolved against ALL resulting types.
    // - An absent coverage key on a STATUTORY row, an unresolvable key, an
    //   invalid existing binding, or a resulting UNKNOWN coverage type (R1/R3
    //   demotion stands) all block clearance: the flag stays true/absent,
    //   every non-null operator field and any existing binding is preserved,
    //   and the report states the actual persisted state — `existing` when a
    //   cleared row is already persisted (cleared-but-invalid stays
    //   fail-closed under strict reads), `skipped` otherwise.
    if (reviewed.coverageRequiresLegalReview === false) {
      const coverage = broker.jurisdictionCoverage.find(
        (row) => row.jurisdictionId === jurisdictionId
      );
      if (!coverage) {
        report.declaredCoveragePackages.push({
          slug: entry.slug,
          jurisdictionCode: declaration.jurisdictionCode,
          bound: false,
          result: "missing-coverage",
        });
        report.warnings.push(
          `${entry.slug}: no coverage row for ${declaration.jurisdictionCode}; skipping declared coverage package.`
        );
        continue;
      }
      // B5a: resulting state via the overlay (identical in dry-run and apply).
      const resultingCoverageType =
        resultingCoverageTypeById.get(coverage.id) ?? coverage.coverageType;
      const review = resultingReviewById.get(coverage.id) ?? coverage.review;
      const resultingTypes = coverage.supportedRequestTypes as RequestType[];
      const coverageIsStatutory = resultingCoverageType === "STATUTORY";
      // B6a: the coverage key is independent of the route key.
      const coverageKey = reviewed.legalRuleKey ?? null;
      // B5a: a row demoted to UNKNOWN earlier in this run (or already UNKNOWN)
      // keeps its demotion — no clearance on a demoted row.
      if (resultingCoverageType === "UNKNOWN") {
        const alreadyCleared = review?.requiresLegalReview === false;
        report.declaredCoveragePackages.push({
          slug: entry.slug,
          jurisdictionCode: declaration.jurisdictionCode,
          bound: review?.legalRuleVersionId != null,
          result: alreadyCleared ? "existing" : "skipped",
        });
        report.warnings.push(
          alreadyCleared
            ? `${entry.slug}: resulting coverage type is UNKNOWN in ${declaration.jurisdictionCode}; the persisted cleared satellite is left untouched and strict reads stay fail-closed.`
            : `${entry.slug}: resulting coverage type is UNKNOWN in ${declaration.jurisdictionCode} (demoted earlier in this run or already unknown); review clearance skipped (fail-closed).`
        );
        continue;
      }
      const claim = expected.jurisdictionCoverage.create.find(
        (row) => row.code === declaration.jurisdictionCode
      );
      if (
        !claim ||
        resultingCoverageType !== claim.coverageType ||
        !coverage.isActive ||
        !resultingTypes.length ||
        !resultingTypes.every((type) => claim.supportedRequestTypes.includes(type)) ||
        coverage.notes !== claim.notes ||
        coverage.confidence !== claim.confidence
      ) {
        report.declaredCoveragePackages.push({
          slug: entry.slug,
          jurisdictionCode: declaration.jurisdictionCode,
          bound: review?.legalRuleVersionId != null,
          result: review?.requiresLegalReview === false ? "existing" : "skipped",
        });
        report.warnings.push(
          `${entry.slug}: local coverage differs from the reviewed declaration in ${declaration.jurisdictionCode}. Review the claim manually.`
        );
        continue;
      }
      // Resulting binding for coverage clearance: existing non-null binding wins
      // (preserved, but validated); otherwise the COVERAGE key resolved against
      // every resulting coverage request type (not just the route type).
      let resultingBindingId: string | null = review?.legalRuleVersionId ?? null;
      let resultingBindingValid = true;
      if (resultingBindingId) {
        const existingRow = await tx.legalRuleVersion.findFirst({
          where: { id: resultingBindingId },
          include: { legalRule: true },
        });
        resultingBindingValid =
          !!existingRow &&
          (review?.requiresLegalReview === false ||
            existingRow.legalRule.key === coverageKey) &&
          selectBindableVersion([existingRow], jurisdictionId, resultingTypes, now) !==
            null;
      } else if (coverageKey) {
        const version = await findBindableVersion(
          tx,
          jurisdictionId,
          coverageKey,
          resultingTypes,
          now
        );
        if (version) resultingBindingId = version.id;
      }
      // Clearance requires a valid resulting binding whenever the resulting
      // coverage claim is STATUTORY or a coverage key was declared; voluntary
      // no-key claims need none.
      const needsValidBinding = coverageIsStatutory || coverageKey != null;
      const clearanceAllowed =
        resultingBindingValid &&
        (!needsValidBinding ||
          ((coverageKey !== null || review?.requiresLegalReview === false) &&
            resultingBindingId !== null));
      if (!clearanceAllowed) {
        // No clearance: preserve every non-null operator field and any existing
        // binding; report the actual persisted state; strict reads stay
        // fail-closed. A pre-existing invalid cleared row is reported as
        // existing — never silently rewritten.
        const alreadyCleared = review?.requiresLegalReview === false;
        report.declaredCoveragePackages.push({
          slug: entry.slug,
          jurisdictionCode: declaration.jurisdictionCode,
          bound: review?.legalRuleVersionId != null,
          result: alreadyCleared ? "existing" : "skipped",
        });
        report.warnings.push(
          alreadyCleared
            ? `${entry.slug}: persisted coverage binding is missing or invalid for the resulting request types in ${declaration.jurisdictionCode}; strict reads stay fail-closed and the operator state is left untouched.`
            : coverageKey === null
              ? `${entry.slug}: STATUTORY coverage declares no coverage legalRuleKey in ${declaration.jurisdictionCode}; review clearance skipped (fail-closed, no guessed link).`
              : `${entry.slug}: no valid reviewed in-force version of coverage key ${coverageKey} supports every resulting coverage request type in ${declaration.jurisdictionCode}; review clearance skipped (fail-closed, no guessed link).`
        );
        continue;
      }
      if (review === null) {
        const createdReview: CoverageReviewRow = {
          requiresLegalReview: false,
          reviewedAt: new Date(reviewed.reviewedAt),
          reviewedBy: reviewed.reviewedBy,
          sourceUrl: entry.sourceUrl,
          legalRuleVersionId: resultingBindingId,
        };
        report.declaredCoveragePackages.push({
          slug: entry.slug,
          jurisdictionCode: declaration.jurisdictionCode,
          bound: resultingBindingId !== null,
          result: "created",
        });
        // B5a overlay: resulting satellite row after this run's package create.
        resultingReviewById.set(coverage.id, createdReview);
        if (apply) {
          await tx.brokerJurisdictionCoverageReview.create({
            data: { coverageId: coverage.id, ...createdReview },
          });
        }
        continue;
      }
      if (hasRecordedReviewValue(review)) {
        // An operator's recorded review or cleared flag is never overwritten.
        report.declaredCoveragePackages.push({
          slug: entry.slug,
          jurisdictionCode: declaration.jurisdictionCode,
          bound: review.legalRuleVersionId !== null,
          result: "existing",
        });
        continue;
      }
      // Default/untouched satellite row: missing-values-only completion.
      // Every non-null field is preserved independently — an existing
      // reviewedBy, retrieval timestamp, binding or cleared flag is never
      // overwritten. A null binding may be filled from the valid resulting
      // declared version.
      const patch = {
        ...(review.requiresLegalReview ? { requiresLegalReview: false } : {}),
        ...(review.reviewedAt === null
          ? { reviewedAt: new Date(reviewed.reviewedAt) }
          : {}),
        ...(review.reviewedBy === null ? { reviewedBy: reviewed.reviewedBy } : {}),
        ...(review.sourceUrl === null ? { sourceUrl: entry.sourceUrl } : {}),
        ...(resultingBindingId !== null && review.legalRuleVersionId === null
          ? { legalRuleVersionId: resultingBindingId }
          : {}),
      };
      const updated = Object.keys(patch).length > 0;
      report.declaredCoveragePackages.push({
        slug: entry.slug,
        jurisdictionCode: declaration.jurisdictionCode,
        bound: resultingBindingId !== null,
        result: updated ? "updated" : "existing",
      });
      if (updated) {
        // B5a overlay: resulting satellite row after this run's package patch.
        resultingReviewById.set(coverage.id, { ...review, ...patch });
      }
      if (apply && updated) {
        await tx.brokerJurisdictionCoverageReview.update({
          where: { coverageId: coverage.id },
          data: patch,
        });
      }
    }
  }

  if (apply) {
    for (const { id, slug } of brokers) {
      const demotions =
        (report.r1BlanketDemotions.find((row) => row.broker === slug)?.rows ?? 0) +
        report.r3StatutoryDemotions.filter((row) => row.broker === slug).length;
      const reviewsChanged =
        report.r2SingletonMetadata.filter((row) => row.broker === slug).length +
        report.declaredCoveragePackages.filter(
          (row) =>
            row.slug === slug && (row.result === "created" || row.result === "updated")
        ).length;
      const routesCreated = report.declaredRoutes.filter(
        (row) => row.slug === slug && row.result === "created"
      ).length;
      if (!demotions && !reviewsChanged && !routesCreated) continue;
      await writeAuditEntry(
        {
          actor: systemActor("broker-route-backfill"),
          action: "system.broker_routes_backfilled",
          resourceType: "broker",
          resourceId: id,
          metadata: { slug, demotions, reviewsChanged, routesCreated },
        },
        (input, hash) => appendAuditLogInTransaction(tx, input, hash)
      );
    }
  }
  return report;
}

/**
 * Plan (default) or apply the D2 backfill. Exported for the integration
 * tests; the CLI below is a thin wrapper.
 */
export async function backfillBrokerRoutes(
  db: PrismaClient,
  options: {
    apply?: boolean | undefined;
    now?: Date | undefined;
    /** Declared entries to process; defaults to the shipped declarations. */
    entries?: readonly SeedEntry[] | undefined;
  } = {}
): Promise<BackfillReport> {
  const entries = options.entries ?? DECLARED_ROUTE_ENTRIES;
  const apply = options.apply === true;
  return db.$transaction(
    async (tx) => {
      if (apply)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':broker-route-backfill', 0))`;
      else await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return run(tx, apply, options.now ?? new Date(), entries);
    },
    { isolationLevel: apply ? "ReadCommitted" : "RepeatableRead", timeout: 60_000 }
  );
}

const usage = `Inspect the D2 broker-route backfill plan: npx tsx scripts/backfill-broker-routes.ts
Apply the plan: npx tsx scripts/backfill-broker-routes.ts --apply`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      apply: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to run the broker-route backfill.");
  }
  const prisma = createPrismaClient({
    connectionString,
    requireExplicitSsl:
      process.env.NODE_ENV === "production" || process.env.APP_ENV === "production",
    log: ["error"],
  });
  try {
    const report = await backfillBrokerRoutes(prisma, { apply: values.apply });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

const invokedDirectly = process.argv[1]?.endsWith("backfill-broker-routes.ts");
if (invokedDirectly) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
