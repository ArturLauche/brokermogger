import type {
  BrokerContactMethod,
  CoverageType,
  Prisma,
  PrismaClient,
  RequestType,
} from "@prisma/client";
import { assertRouteCreationStatus, selectBindableVersion } from "@/lib/brokers/routes";
import { requestChannelForContact } from "@/lib/brokers/sendable";
import {
  REAL_BROKER_DRAFTS,
  BROKER_SOURCE_REVIEWED_AT,
  type RealBrokerDraftSeed,
  type ReviewedPostalBrokerSeed,
} from "./data/real-brokers";
import { loadJurisdictionIds, requireJurisdictionId } from "./jurisdictions";
import { emptyResult, type SeedStepResult } from "./types";

type SeedEntry = RealBrokerDraftSeed | ReviewedPostalBrokerSeed;

/** Create sourced entries once. All subsequent decisions belong to the operator. */
export async function seedRealBrokerDrafts(
  prisma: PrismaClient,
  entries: readonly SeedEntry[] = REAL_BROKER_DRAFTS
): Promise<SeedStepResult> {
  const result = emptyResult("Sourced broker entries");
  const jurisdictions = await loadJurisdictionIds(prisma);
  for (const entry of entries) {
    const created = await prisma.$transaction(async (tx) => {
      await lockBrokerSeedSlot(tx, entry.slug);
      if (
        await tx.broker.findUnique({ where: { slug: entry.slug }, select: { id: true } })
      )
        return false;
      const broker = await tx.broker.create({
        data: resolveSourcedBrokerCoverage(sourcedBrokerSeedData(entry), jurisdictions),
        select: {
          id: true,
          jurisdictionCoverage: {
            select: {
              id: true,
              jurisdictionId: true,
              coverageType: true,
              supportedRequestTypes: true,
            },
          },
        },
      });
      // D2 foundation: emit a declared route on first install only; existing
      // route rows are never overwritten. Declarations are applied to existing
      // databases by scripts/backfill-broker-routes.ts.
      if (entry.routeSeed && entry.verifiedManualRoute) {
        await createSeedRoute(tx, broker.id, entry, jurisdictions);
      }
      // D2 foundation: satellite review rows are written separately, after the
      // legacy broker/coverage rows exist, in the same transaction. Entries
      // without a review declaration produce none — satellite absence is the
      // fail-closed default.
      await createSourcedCoverageReviews(tx, broker, entry, jurisdictions);
      return true;
    });
    result[created ? "created" : "skipped"] += 1;
  }
  result.notes.push(
    "Reviewed routes are active for manual preparation; the other sourced entries remain inactive drafts. Sending stays disabled, and existing entries and operator decisions are never overwritten."
  );
  return result;
}

export function resolveSourcedBrokerCoverage(
  { jurisdictionCoverage, ...data }: ReturnType<typeof sourcedBrokerSeedData>,
  jurisdictions: Awaited<ReturnType<typeof loadJurisdictionIds>>
) {
  return {
    ...data,
    jurisdictionCoverage: {
      create: jurisdictionCoverage.create.map(({ code, ...coverage }) => ({
        ...coverage,
        jurisdictionId: requireJurisdictionId(jurisdictions, code),
      })),
    },
  } satisfies Prisma.BrokerCreateInput;
}

/** Serialize first installs and upgrades before taking the same row lock as the editor. */
export async function lockBrokerSeedSlot(tx: Prisma.TransactionClient, slug: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`broker-seed:${slug}`}, 0))`;
  await tx.$executeRaw`SELECT 1 FROM "Broker" WHERE slug = ${slug} FOR UPDATE`;
}

/**
 * Resolve a declared legal-rule key to a deterministic reviewed in-force
 * version row in-transaction (highest version first, supporting every listed
 * request type). Returns null when nothing binds — callers must stay
 * fail-closed rather than guess a link.
 */
async function resolveBindableVersion(
  tx: Prisma.TransactionClient,
  jurisdictionId: string,
  ruleKey: string,
  types: readonly RequestType[]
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
    new Date()
  );
}

/** Only a single matching channel with the original verification can inherit the review. */
export function reviewedSeedContact(
  entry: SeedEntry,
  candidates: readonly Pick<
    BrokerContactMethod,
    | "id"
    | "type"
    | "value"
    | "isVerified"
    | "verifiedAt"
    | "verifiedBy"
    | "verificationNote"
    | "sourceUrl"
  >[],
  now: Date
) {
  const expected = sourcedBrokerSeedData(entry).contactMethods.create;
  const [contact] = candidates;
  if (
    candidates.length !== 1 ||
    !contact ||
    !contact.isVerified ||
    !contact.verifiedAt ||
    contact.verifiedAt > now ||
    contact.type !== expected.type ||
    contact.value !== expected.value ||
    contact.verifiedAt.getTime() !== expected.verifiedAt?.getTime() ||
    contact.verifiedBy !== expected.verifiedBy ||
    contact.verificationNote !== expected.verificationNote ||
    contact.sourceUrl !== expected.sourceUrl
  )
    return null;
  return contact;
}

/**
 * D2: materialize one declared route row for a freshly created broker.
 * Create-only: an existing route for the same (broker, jurisdiction, type,
 * channel) is left untouched. The legal-rule binding declared via
 * legalRuleKey is resolved in-transaction; when nothing binds, creation
 * stays fail-closed (UNVERIFIED, null binding, null review evidence) — never
 * a REVIEWED route on an unbound STATUTORY claim, never a guessed link.
 */
async function createSeedRoute(
  tx: Prisma.TransactionClient,
  brokerId: string,
  entry: RealBrokerDraftSeed | ReviewedPostalBrokerSeed,
  jurisdictions: Awaited<ReturnType<typeof loadJurisdictionIds>>
): Promise<boolean> {
  const declaration = entry.routeSeed;
  const reviewed = entry.verifiedManualRoute;
  if (!declaration || !reviewed) return false;
  const jurisdictionId = requireJurisdictionId(
    jurisdictions,
    declaration.jurisdictionCode
  );
  const existing = await tx.brokerRequestRoute.findFirst({
    where: {
      brokerId,
      jurisdictionId,
      requestType: declaration.requestType,
      channel: declaration.channel,
    },
    select: { id: true },
  });
  if (existing) return false;
  // Channel-aware pickup: the route binds the contact whose channel matches
  // the declaration, never an arbitrary preferred contact. Without a matching
  // destination the declaration is left uncreated for the backfill to report.
  const candidates = await tx.brokerContactMethod.findMany({
    where: { brokerId, deletedAt: null, isActive: true },
  });
  const contact = reviewedSeedContact(
    entry,
    candidates.filter(
      (candidate) => requestChannelForContact(candidate.type) === declaration.channel
    ),
    new Date()
  );
  if (!contact) return false;
  // Resolve the declared binding in-transaction; a failed required binding
  // downgrades creation to UNVERIFIED with null binding and null review
  // evidence (fail-closed, deterministic identity preserved). B6: an absent
  // legalRuleKey on a STATUTORY claim is a binding failure, not a voluntary
  // case — the route stays UNVERIFIED with a null binding.
  const claimIsStatutory = reviewed.coverageType === "STATUTORY";
  let boundVersionId: string | null = null;
  let creationStatus = declaration.status;
  if (declaration.legalRuleKey) {
    const version = await resolveBindableVersion(
      tx,
      jurisdictionId,
      declaration.legalRuleKey,
      [declaration.requestType]
    );
    if (version) boundVersionId = version.id;
    else if (creationStatus !== "UNVERIFIED") creationStatus = "UNVERIFIED";
  } else if (claimIsStatutory && creationStatus !== "UNVERIFIED") {
    creationStatus = "UNVERIFIED";
  }
  const reviewedAt = creationStatus === "REVIEWED" ? new Date(reviewed.reviewedAt) : null;
  const reviewedBy = creationStatus === "REVIEWED" ? reviewed.reviewedBy : null;
  assertRouteCreationStatus(creationStatus, { reviewedAt, reviewedBy });
  await tx.brokerRequestRoute.create({
    data: {
      brokerId,
      jurisdictionId,
      requestType: declaration.requestType,
      channel: declaration.channel,
      status: creationStatus,
      contactMethodId: contact.id,
      legalRuleVersionId: boundVersionId,
      templateKey: declaration.templateKey,
      matchingRequirements: {
        identityDocument: false,
        accountRequired: entry.accountRequired,
        notarised: false,
        matchingDetail: declaration.matchingDetail ?? "none",
        notes: "",
      },
      sourceUrl: entry.sourceUrl,
      sourceTitle: entry.sourceTitle,
      evidenceNote: reviewed.verificationNote,
      reviewedAt,
      reviewedBy,
    },
  });
  return true;
}

/**
 * D2 foundation: one coverage-review declaration per coverage code for
 * entries whose broker-specific claim was human-reviewed
 * (coverageRequiresLegalReview === false). Kept separate from
 * sourcedBrokerSeedData on purpose: the legacy seed payload shape stays
 * byte-identical for catalogue fingerprint checks, and this helper is
 * consumed only after the legacy broker/coverage rows exist. The legal-rule
 * binding declared via legalRuleKey is resolved in-transaction by the seed
 * writer — never guessed here.
 */
export interface SourcedCoverageReviewDeclaration {
  code: string;
  requiresLegalReview: boolean;
  reviewedAt: Date;
  reviewedBy: string;
  sourceUrl: string;
}

export function sourcedBrokerCoverageReviewData(
  entry: RealBrokerDraftSeed | ReviewedPostalBrokerSeed
): SourcedCoverageReviewDeclaration[] {
  const verified = entry.verifiedManualRoute;
  if (!verified || verified.coverageRequiresLegalReview !== false) return [];
  return entry.coverageCodes.map((code) => ({
    code,
    requiresLegalReview: false,
    reviewedAt: new Date(verified.reviewedAt),
    reviewedBy: verified.reviewedBy,
    sourceUrl: entry.sourceUrl,
  }));
}

/**
 * D2 foundation: create the satellite review rows for a freshly created
 * broker, after its legacy coverage rows exist and in the same transaction.
 * Create-only: existing satellite rows are never overwritten here. The
 * declared binding is resolved in-transaction per coverage code; when it
 * fails, that code's satellite is left ABSENT (fail-closed) — a STATUTORY
 * review flag is never cleared on a null binding.
 */
async function createSourcedCoverageReviews(
  tx: Prisma.TransactionClient,
  broker: {
    id: string;
    jurisdictionCoverage: {
      id: string;
      jurisdictionId: string;
      coverageType: CoverageType;
      supportedRequestTypes: RequestType[];
    }[];
  },
  entry: RealBrokerDraftSeed | ReviewedPostalBrokerSeed,
  jurisdictions: Awaited<ReturnType<typeof loadJurisdictionIds>>
): Promise<number> {
  const verified = entry.verifiedManualRoute;
  if (!verified) return 0;
  let created = 0;
  for (const declaration of sourcedBrokerCoverageReviewData(entry)) {
    const jurisdictionId = requireJurisdictionId(jurisdictions, declaration.code);
    const coverage = broker.jurisdictionCoverage.find(
      (row) => row.jurisdictionId === jurisdictionId
    );
    if (!coverage) continue;
    // B5/B6: validate against the ACTUAL coverage row — its own coverageType
    // and every one of its supportedRequestTypes, not just the route type.
    // A STATUTORY coverage claim is never cleared without a valid reviewed
    // in-force binding supporting all of its request types; an absent
    // legalRuleKey on a STATUTORY claim is a binding failure, not a voluntary
    // case, so the satellite stays absent (fail-closed). Voluntary no-key
    // claims keep their cleared flag with a null binding.
    const coverageIsStatutory = coverage.coverageType === "STATUTORY";
    const resultingTypes = coverage.supportedRequestTypes;
    let boundVersionId: string | null = null;
    if (verified.legalRuleKey) {
      const version = await resolveBindableVersion(
        tx,
        jurisdictionId,
        verified.legalRuleKey,
        resultingTypes
      );
      if (!version) continue; // fail-closed: satellite stays absent
      boundVersionId = version.id;
    } else if (coverageIsStatutory) {
      continue; // fail-closed: no key on a STATUTORY claim, satellite absent
    }
    await tx.brokerJurisdictionCoverageReview.create({
      data: {
        coverageId: coverage.id,
        requiresLegalReview: declaration.requiresLegalReview,
        reviewedAt: declaration.reviewedAt,
        reviewedBy: declaration.reviewedBy,
        sourceUrl: declaration.sourceUrl,
        legalRuleVersionId: boundVersionId,
      },
    });
    created += 1;
  }
  return created;
}

/** Materialize the shipped source data with coverage identified by stable code. */
export function sourcedBrokerSeedData(
  entry: RealBrokerDraftSeed | ReviewedPostalBrokerSeed
) {
  const verified = entry.verifiedManualRoute;
  const postal = "postalAddress" in entry;
  const portalUrl = postal ? null : entry.portalUrl;
  const reviewedAt = verified ? new Date(verified.reviewedAt) : null;
  const verifiedSource = verified
    ? "Official page reviewed for the published manual route. No submission, login or response observation was performed."
    : "Primary page reviewed for a disabled draft. No submission, login, contact verification or response observation was performed.";
  return {
    slug: entry.slug,
    legalName: entry.legalName,
    tradingNames: entry.tradingNames,
    websiteUrl: entry.websiteUrl,
    category: entry.category,
    countriesServed: entry.countriesServed,
    sourceUrl: entry.sourceUrl,
    privacyRequestUrl: portalUrl,
    optOutUrl:
      entry.supportedRequestTypes.includes("SUPPRESSION") ||
      (verified && entry.supportedRequestTypes.includes("OPT_OUT"))
        ? portalUrl
        : null,
    webFormUrl: portalUrl,
    ...(postal ? { postalAddress: entry.postalAddress } : {}),
    isActive: Boolean(verified) && !postal,
    isDemoData: false,
    productionSendingEnabled: false,
    productionUnsafeFlag: false,
    verificationStatus: verified ? "REQUEST_METHOD_VERIFIED" : "SOURCE_FOUND",
    lastVerifiedAt: reviewedAt,
    manualReviewRequired: true,
    confidenceScore: verified ? 45 : 20,
    riskTier: "STANDARD",
    notes: entry.instructions,
    verificationRequirements: {
      identityDocument: false,
      accountRequired: entry.accountRequired,
      notarised: false,
      notes: verified?.verificationNote ?? entry.instructions,
    },
    knownResponseBehavior: {
      typicalResponseDays: null,
      autoResponder: false,
      commonRejectionReasons: [],
      notes:
        verified?.responseBehaviorNotes ??
        "No response behavior was observed. Published instructions are a source draft, not proof of acceptance or completion.",
    },
    contactMethods: {
      create: {
        type: postal ? "POSTAL" : (entry.contactType ?? ("PRIVACY_PORTAL_URL" as const)),
        value: postal ? entry.postalAddress : entry.portalUrl,
        label: postal
          ? "Published postal address for privacy requests"
          : entry.portalLabel,
        isPreferred: true,
        isVerified: Boolean(verified),
        verifiedAt: reviewedAt,
        verifiedBy: verified?.reviewedBy ?? null,
        isActive: true,
        priority: 10,
        sourceUrl: entry.sourceUrl,
        verificationNote:
          verified?.verificationNote ??
          "Source found; operator must verify the intended manual method and minimum fields.",
      },
    },
    jurisdictionCoverage: {
      create: entry.coverageCodes.map((code) => {
        const override = entry.coverageOverrides?.[code];
        return {
          code,
          coverageType: override?.coverageType ?? verified?.coverageType ?? "UNKNOWN",
          confidence:
            override?.coverageConfidence ?? verified?.coverageConfidence ?? "LOW",
          isActive: true,
          supportedRequestTypes: entry.supportedRequestTypes,
          notes:
            override?.coverageNotes ??
            verified?.coverageNotes ??
            "Preparation compatibility only. Statutory applicability and actual method acceptance remain unverified; no real sending is authorized.",
        };
      }),
    },
    seedSources: {
      create: [
        { sourceUrl: entry.sourceUrl, sourceTitle: entry.sourceTitle },
        ...(entry.additionalSources ?? []).map((source) => ({
          sourceUrl: source.url,
          sourceTitle: source.title,
        })),
      ].map((source) => ({
        ...source,
        sourceType: "OFFICIAL_PRIVACY_PAGE",
        isDemo: false,
        retrievedAt: reviewedAt ?? new Date(BROKER_SOURCE_REVIEWED_AT),
        notes: verifiedSource,
      })),
    },
  } satisfies Omit<Prisma.BrokerCreateInput, "jurisdictionCoverage"> & {
    jurisdictionCoverage: {
      create: (Omit<
        Prisma.BrokerJurisdictionCoverageCreateManyBrokerInput,
        "jurisdictionId"
      > & {
        code: string;
      })[];
    };
  };
}
