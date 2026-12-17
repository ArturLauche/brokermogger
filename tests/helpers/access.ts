import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";

/** Synthetic catalogue row for disposable databases only. No sending capability. */
export function accessBroker(jurisdictionId: string, lastVerifiedAt = new Date()) {
  const slug = `access-${randomUUID()}`;
  return {
    slug,
    legalName: `Example Data Office ${slug.slice(-8)}`,
    category: "MARKETING_LIST_PROVIDER",
    dataCategories: ["CONTACT", "EMPLOYMENT"],
    isDemoData: false,
    productionUnsafeFlag: false,
    productionSendingEnabled: false,
    isActive: true,
    verificationStatus: "REQUEST_METHOD_VERIFIED",
    sourceUrl: "https://example.org/about",
    lastVerifiedAt,
    contactMethods: {
      create: {
        type: "WEB_FORM",
        value: `https://example.org/portal/${slug}`,
        isVerified: true,
        isPreferred: true,
        verifiedAt: lastVerifiedAt,
        verificationNote: "Synthetic method for local tests only.",
        sourceUrl: "https://example.org/access",
      },
    },
    jurisdictionCoverage: {
      create: {
        jurisdictionId,
        coverageType: "STATUTORY",
        supportedRequestTypes: ["ACCESS"],
      },
    },
  } satisfies Prisma.BrokerCreateInput;
}
