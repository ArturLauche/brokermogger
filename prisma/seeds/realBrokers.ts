import type { Prisma, PrismaClient } from "@prisma/client";
import {
  REAL_BROKER_DRAFTS,
  BROKER_SOURCE_REVIEWED_AT,
  type RealBrokerDraftSeed,
  type ReviewedPostalBrokerSeed,
} from "./data/real-brokers";
import { loadJurisdictionIds, requireJurisdictionId } from "./jurisdictions";
import { emptyResult, type SeedStepResult } from "./types";

/** Create sourced entries once. All subsequent decisions belong to the operator. */
export async function seedRealBrokerDrafts(
  prisma: PrismaClient
): Promise<SeedStepResult> {
  const result = emptyResult("Sourced broker entries");
  const jurisdictions = await loadJurisdictionIds(prisma);
  for (const entry of REAL_BROKER_DRAFTS) {
    const created = await prisma.$transaction(async (tx) => {
      await lockBrokerSeedSlot(tx, entry.slug);
      if (
        await tx.broker.findUnique({ where: { slug: entry.slug }, select: { id: true } })
      )
        return false;
      await tx.broker.create({
        data: resolveSourcedBrokerCoverage(sourcedBrokerSeedData(entry), jurisdictions),
      });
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
