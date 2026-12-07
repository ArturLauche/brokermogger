import type {
  Broker,
  BrokerContactMethod,
  BrokerJurisdictionCoverage,
  BrokerSeedSource,
} from "@prisma/client";
import { AppError } from "@/lib/core/errors";
import { canonicalJson, sha256Hex } from "@/lib/security/crypto";
import { REAL_BROKER_DRAFTS, type RealBrokerDraftSeed } from "../seeds/data/real-brokers";
import { sourcedBrokerSeedData } from "../seeds/realBrokers";
import { LEGACY_LIVERAMP, LEGACY_LIVERAMP_REVIEW } from "./legacyLiveRamp";

export const LIVERAMP_UPGRADE = "liveramp-ca-opt-out-v1";

type WithoutRowMetadata<T> = Omit<T, "id" | "brokerId" | "createdAt" | "updatedAt">;

// Include all stored catalogue fields, including schema defaults the seed omitted.
function shippedConfiguration(entry: RealBrokerDraftSeed, sourceReview?: string) {
  const { contactMethods, jurisdictionCoverage, seedSources, ...broker } =
    sourcedBrokerSeedData(entry);
  return {
    broker: {
      subcategories: [],
      regionsServed: [],
      dataCategories: [],
      privacyEmail: null,
      postalAddress: null,
      apiSupported: false,
      apiNotes: null,
      createdById: null,
      updatedById: null,
      deletedAt: null,
      ...broker,
    } satisfies WithoutRowMetadata<Broker>,
    contact: {
      createdById: null,
      updatedById: null,
      deletedAt: null,
      ...contactMethods.create,
    } satisfies WithoutRowMetadata<BrokerContactMethod>,
    coverage: Object.fromEntries(
      jurisdictionCoverage.create.map(({ code, ...coverage }) => [
        code,
        coverage satisfies WithoutRowMetadata<
          Omit<BrokerJurisdictionCoverage, "jurisdictionId">
        >,
      ])
    ),
    provenance: seedSources.create.map((source) => ({
      ...source,
      retrievedAt: sourceReview ? new Date(sourceReview) : source.retrievedAt,
    })) satisfies WithoutRowMetadata<BrokerSeedSource>[],
  };
}

export const legacy = shippedConfiguration(LEGACY_LIVERAMP, LEGACY_LIVERAMP_REVIEW);

export function reviewedConfiguration() {
  const entry = REAL_BROKER_DRAFTS.find(({ slug }) => slug === LEGACY_LIVERAMP.slug);
  if (!entry?.verifiedManualRoute) {
    throw new AppError({
      code: "CONFIGURATION_INVALID",
      message: "The reviewed LiveRamp seed is unavailable.",
    });
  }
  const reviewed = shippedConfiguration(entry);
  // Freeze the two configurations for this version. A seed or schema change
  // needs an explicit re-review before it can broaden what this command applies.
  if (
    sha256Hex(canonicalJson({ legacy, reviewed })) !==
    "4d1f73fa35ca8608865ab8cf7a4e6fbf85a73846fc163c42c1ad3f9c04648c67"
  ) {
    throw new AppError({
      code: "CONFIGURATION_INVALID",
      message: "The shipped LiveRamp configuration differs from the reviewed transition.",
    });
  }
  return reviewed;
}

export function withoutRowMetadata<
  T extends { id: string; brokerId?: string; createdAt: Date; updatedAt: Date },
>({
  id: _id,
  brokerId: _brokerId,
  createdAt: _created,
  updatedAt: _updated,
  ...data
}: T) {
  return data;
}

export function changedFields<T extends object>(before: T, after: T) {
  return (Object.keys(after) as (keyof T & string)[])
    .filter((field) => canonicalJson(before[field]) !== canonicalJson(after[field]))
    .map((field) => ({ field, before: before[field], after: after[field] }));
}

export function changedValues<T extends object>(before: T, after: T): Partial<T> {
  return Object.fromEntries(
    changedFields(before, after).map(({ field, after }) => [field, after])
  ) as Partial<T>;
}
