import type { RequestType } from "@prisma/client";
import { brokerChoice } from "@/lib/brokers/choices";
import {
  confirmedRequestCoverage,
  requestCoverage,
  requiresReviewedCoverage,
} from "@/lib/brokers/coverage";
import { contactVerificationComplete } from "@/lib/brokers/readiness";
import {
  GERMANY_POSTAL_RIGHTS,
  GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY,
  POSTAL_MATCHING_PROVENANCE,
} from "@/lib/brokers/requirements";
import { preferredContact } from "@/lib/brokers/sendable";
import { prisma } from "@/lib/db/client";
import { primaryRuleForType } from "@/lib/jurisdiction/resolve";
import type { JurisdictionRecord, ResolvedJurisdiction } from "@/lib/jurisdiction/types";
import type { ActorContext } from "@/lib/permissions/actor";
import { requirePermission } from "@/lib/permissions/policy";
import { GERMANY_BROKER_PILOT } from "@/prisma/seeds/data/germany-brokers";
import { GERMANY_POSTAL_RIGHTS_BROKERS } from "@/prisma/seeds/data/germany-postal-rights";
import { BROKER_READINESS_SELECT } from "./brokerReadiness";
import {
  findPublishedTemplate,
  getInitialBrokerContext,
  selectBrokerChoiceContext,
  type InitialBrokerContext,
} from "./catalog";

// Read the released public definitions, including routes absent from this instance.
// Never seed data, change an operator choice or construct a user's profile here.
const definitions = [...GERMANY_POSTAL_RIGHTS_BROKERS, ...GERMANY_BROKER_PILOT];

/** A context whose resolution provably picked the German jurisdiction. */
type GermanyContext = InitialBrokerContext & {
  resolved: ResolvedJurisdiction & { jurisdiction: JurisdictionRecord };
};

async function germanyContext(): Promise<GermanyContext | null> {
  // The resolver returns domain states instead of throwing (D1 contract), so
  // this branches on the picked jurisdiction rather than catching an error.
  const initial = await getInitialBrokerContext(
    {
      countryCode: "DE",
      region: null,
      residencyConfirmed: true,
    },
    "current"
  );
  const jurisdiction = initial.resolved.jurisdiction;
  return jurisdiction?.code === "DE"
    ? { ...initial, resolved: { ...initial.resolved, jurisdiction } }
    : null;
}

async function publication(
  initial: Awaited<ReturnType<typeof germanyContext>>,
  requestType: RequestType
) {
  if (!initial) return null;
  const [context, letter] = await Promise.all([
    initial.types.some((type) => type === requestType)
      ? selectBrokerChoiceContext(initial, requestType)
      : null,
    findPublishedTemplate({
      requestType,
      channel: "POSTAL",
      jurisdictionId: initial.resolved.jurisdiction.id,
      germanyPostalSuppressionPilot: requestType === "SUPPRESSION",
      germanyPostalRight: Object.values(GERMANY_POSTAL_RIGHTS).find(
        (route) => route.requestType === requestType
      ),
    }),
  ]);
  const rule = primaryRuleForType(initial.resolved, requestType, "POSTAL");
  return {
    context,
    previewRule: rule,
    rule: rule
      ? {
          id: rule.legalRuleId,
          versionId: rule.legalRuleVersionId,
          version: rule.version,
          sourceTitle: rule.sourceTitle,
          sourceUrl: rule.sourceUrl,
          requiresLegalReview: rule.requiresLegalReview,
          lastReviewedAt: rule.lastReviewedAt,
          confidence: rule.confidence,
        }
      : null,
    template: letter
      ? {
          id: letter.template.id,
          key: letter.template.key,
          versionId: letter.version.id,
          locale: letter.version.locale,
          version: letter.version.version,
        }
      : null,
  };
}

function requireInventoryAccess(actor: ActorContext) {
  requirePermission(actor, "admin:broker:read");
  requirePermission(actor, "admin:template:read");
  requirePermission(actor, "admin:legalRule:read");
}

// The saved channel of an effective postal fallback may be EMAIL. Only use
// postal examples while this exact version is selected for the reviewed route.
export async function getGermanyPostalPreview(
  actor: ActorContext,
  slug: string,
  templateId: string,
  versionId: string
) {
  requireInventoryAccess(actor);
  const seed = definitions.find((item) => item.slug === slug);
  if (!seed) return null;
  const requestType = seed.supportedRequestTypes[0]!;
  const initial = await germanyContext();
  if (!initial) return null;
  const current = await publication(initial, requestType);
  if (current?.template?.id !== templateId || current.template.versionId !== versionId)
    return null;
  const right = Object.values(GERMANY_POSTAL_RIGHTS).find(
    (route) => route.requestType === requestType
  );
  return {
    rule: current.previewRule,
    example: {
      key: right?.templateKey ?? GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY,
      jurisdiction: initial.resolved.jurisdiction,
      requestType,
      legalBasisText: current.previewRule?.legalBasisText ?? null,
    },
  };
}

/** One operator view of the same routes that a confirmed German profile could
 * select. A matching slug alone says nothing about a local record's provenance. */
export async function catalogueReadiness(actor: ActorContext) {
  requireInventoryAccess(actor);
  const [activeLocations, activeReal, routes] = await Promise.all([
    prisma.jurisdiction.count({ where: { isActive: true } }),
    prisma.broker.count({
      where: { isActive: true, isDemoData: false, deletedAt: null },
    }),
    listGermanyReadiness(actor),
  ]);
  return {
    activeLocations,
    activeReal,
    germanyAvailable: routes.filter((row) => row.status === "Available").length,
    germanyMissing: routes.filter((row) => row.status === "Not installed").length,
    germanyTotal: routes.length,
    germanTextReview: routes.some(
      (row) => row.template && row.template.locale.split("-")[0] !== "de"
    ),
  };
}

export async function listGermanyReadiness(actor: ActorContext) {
  requireInventoryAccess(actor);
  const [initial, rows] = await Promise.all([
    germanyContext(),
    prisma.broker.findMany({
      where: {
        OR: [
          { slug: { in: definitions.map(({ slug }) => slug) } },
          { seedSources: { some: POSTAL_MATCHING_PROVENANCE.where } },
        ],
      },
      select: {
        ...BROKER_READINESS_SELECT,
        legalName: true,
        seedSources: POSTAL_MATCHING_PROVENANCE,
      },
    }),
  ]);
  const types = [...new Set(definitions.map((seed) => seed.supportedRequestTypes[0]!))];
  const publications = new Map(
    await Promise.all(
      types.map(async (type) => [type, await publication(initial, type)] as const)
    )
  );
  const now = new Date();
  return definitions.map((seed) => {
    const requestType = seed.supportedRequestTypes[0]!;
    const matches = rows.filter((row) =>
      row.seedSources.some((source) => source.sourceUrl === seed.sourceUrl)
    );
    const broker = matches.length === 1 ? matches[0] : undefined;
    const occupied = rows.some((row) => row.slug === seed.slug);
    const current = publications.get(requestType);
    const context = current?.context;
    const method = broker ? preferredContact(broker) : null;
    const choice =
      broker && context ? brokerChoice(broker, context, "recommended", now) : null;
    function decision(): {
      status:
        | "Check record"
        | "Not installed"
        | "Archived"
        | "Blocked"
        | "Inactive"
        | "Available";
      reason: string;
    } {
      if (!broker)
        return occupied || matches.length > 1
          ? {
              status: "Check record",
              reason:
                "The catalogue key is occupied or the source matches multiple records. Inspect the records before import.",
            }
          : {
              status: "Not installed",
              reason: "Preview the reviewed import before applying it.",
            };
      if (broker.deletedAt)
        return {
          status: "Archived",
          reason: "The operator archived this broker. Import does not restore it.",
        };
      if (!initial)
        return {
          status: "Blocked",
          reason: "The Germany jurisdiction is missing or inactive.",
        };
      if (!current?.rule)
        return { status: "Blocked", reason: "No current rule covers this type by post." };
      if (!current.template)
        return {
          status: "Blocked",
          reason: "No compatible letter is published for this method.",
        };
      if (!broker.isActive)
        return {
          status: "Inactive",
          reason: "Review the local record before choosing whether to activate it.",
        };
      if (
        !method ||
        method.type !== "POSTAL" ||
        !contactVerificationComplete(method, now)
      )
        return {
          status: "Blocked",
          reason:
            "The preferred contact needs a verified postal address and public source.",
        };
      if (
        !confirmedRequestCoverage(
          requestCoverage(broker.jurisdictionCoverage, initial.resolved.jurisdiction.id),
          requestType
        )
      )
        return {
          status: "Blocked",
          reason: "Confirm this request type in the Germany coverage record.",
        };
      if (!requiresReviewedCoverage(broker))
        return {
          status: "Blocked",
          reason:
            "Verify the request method. A verified contact alone does not establish a postal route.",
        };
      if (choice?.route !== "manual")
        return {
          status: "Blocked",
          reason:
            "The entry fails the current source, safety or route checks. Review the broker record.",
        };
      return {
        status: "Available",
        reason: choice.sourceReviewDue
          ? "Source review is due. Recheck the public instructions."
          : "An eligible user can prepare a letter and post it personally.",
      };
    }
    const result = decision();
    return {
      slug: seed.slug,
      name: seed.legalName,
      requestType,
      sourceUrl: seed.sourceUrl,
      sourceTitle: seed.sourceTitle,
      reviewedAt: new Date(seed.verifiedManualRoute.reviewedAt),
      instructions: seed.instructions,
      matching:
        requestType === "ACCESS"
          ? "Full name and employer or company name"
          : "Full name and current postal address",
      reply:
        requestType === "ACCESS"
          ? "Select an email address, postal address or configured private receiving address."
          : requestType === "DELETION"
            ? "Choose a postal reply address separately."
            : "The pilot letter gives the mailing address for post and the configured reply address for email.",
      pack: requestType === "SUPPRESSION" ? "germany" : "germany-postal-rights",
      template: current?.template ?? null,
      rule: current?.rule ?? null,
      broker: broker
        ? {
            id: broker.deletedAt ? null : broker.id,
            name: broker.legalName,
            active: broker.isActive && !broker.deletedAt,
            verifiedAt: broker.lastVerifiedAt,
            changedAddress:
              method?.type === "POSTAL" &&
              method.value.trim() !== seed.postalAddress.trim(),
          }
        : null,
      ...result,
    };
  });
}
