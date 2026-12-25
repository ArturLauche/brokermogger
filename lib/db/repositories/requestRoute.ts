import type { Prisma, RequestChannel, RequestType } from "@prisma/client";
import { assertBrokerRequestCompatible } from "@/lib/brokers/coverage";
import {
  germanyPostalRight,
  GERMANY_POSTAL_RIGHTS,
  GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY,
  germanyPostalSuppressionRoute,
  POSTAL_MATCHING_PROVENANCE,
} from "@/lib/brokers/requirements";
import {
  contactVerificationComplete,
  type ReadinessContact,
} from "@/lib/brokers/readiness";
import {
  routeAllowsPreparation,
  selectRouteDelivery,
  type BrokerRouteRecord,
} from "@/lib/brokers/routes";
import { selectRequestDelivery, type RequestDelivery } from "@/lib/brokers/sendable";
import { AppError } from "@/lib/core/errors";
import type { PrismaTransaction } from "@/lib/db/client";
import { recipientDigest } from "@/lib/requests/rendering";
import {
  hasOperatorPublication,
  templateScopeKey,
  templateScopes,
} from "@/lib/templates/scopes";
import { findPublishedTemplate } from "./catalog";
import { BROKER_READINESS_SELECT } from "./brokerReadiness";

export const messageBrokerInclude = {
  contactMethods: true,
  jurisdictionCoverage: true,
  seedSources: POSTAL_MATCHING_PROVENANCE,
} satisfies Prisma.BrokerInclude;

export const messageBrokerSelect = {
  ...BROKER_READINESS_SELECT,
  legalName: true,
  tradingNames: true,
  jurisdictionCoverage: {
    where: { isActive: true },
    select: {
      jurisdictionId: true,
      isActive: true,
      coverageType: true,
      supportedRequestTypes: true,
    },
  },
  seedSources: POSTAL_MATCHING_PROVENANCE,
} satisfies Prisma.BrokerSelect;
export type MessageBroker = Prisma.BrokerGetPayload<{
  select: typeof messageBrokerSelect;
}>;

type Route = {
  broker: MessageBroker;
  jurisdiction: { code: string };
  jurisdictionId: string;
  requestType: RequestType;
  channel: RequestChannel;
  /**
   * D2: set when the request was prepared under a BrokerRequestRoute row.
   * Callers that do not pass a route keep the legacy URL-provenance path
   * unchanged (ruling 4 legacy fallback); rollout waves load the route row
   * and pass it here together with brokerRequestRouteId.
   */
  brokerRequestRouteId?: string | null;
  brokerRequestRoute?:
    (BrokerRouteRecord & { contactMethod: ReadinessContact | null }) | null;
};

/** D2: a route-bound request is checked against its route, not the broker-level heuristics. */
function assertRouteBoundRecipient(
  request: Route & RequestDelivery & { brokerRequestRouteId: string }
) {
  const route = request.brokerRequestRoute;
  if (
    !route ||
    route.brokerId !== request.broker.id ||
    route.jurisdictionId !== request.jurisdictionId ||
    route.requestType !== request.requestType ||
    route.channel !== request.channel
  )
    throw new AppError({
      code: "BROKER_NOT_SENDABLE",
      message:
        "The route this request was prepared under no longer matches the broker, jurisdiction or request type. Regenerate the draft.",
    });
  if (!routeAllowsPreparation(route.status))
    throw new AppError({
      code: "BROKER_NOT_SENDABLE",
      message:
        "The route this request was prepared under is not reviewed for preparation. Regenerate the draft after a maintainer reviews it.",
    });
  if (!route.contactMethod || !contactVerificationComplete(route.contactMethod))
    throw new AppError({
      code: "BROKER_NOT_SENDABLE",
      message:
        "The route's contact method is no longer completely verified. Regenerate the draft using a current contact.",
    });
  const delivery = selectRouteDelivery(route);
  if (
    !delivery ||
    delivery.channel !== request.channel ||
    delivery.destinationType !== request.destinationType ||
    delivery.destinationValue !== request.destinationValue
  )
    throw new AppError({
      code: "BROKER_NOT_SENDABLE",
      message:
        "The broker destination is missing or has changed. Regenerate the draft using a current contact.",
    });
}

export function assertCurrentRecipient(
  request: Route & RequestDelivery,
  variables: Prisma.JsonValue,
  preparing = false
) {
  const { broker } = request;
  assertBrokerRequestCompatible(broker, request.jurisdictionId, request.requestType);
  if (request.brokerRequestRouteId) {
    assertRouteBoundRecipient(
      request as Route & RequestDelivery & { brokerRequestRouteId: string }
    );
  } else {
    if (
      germanyPostalSuppressionRoute(broker, {
        jurisdictionCode: request.jurisdiction.code,
        requestType: request.requestType,
        channel: request.channel,
      }) === "unverified"
    )
      throw new AppError({
        code: "BROKER_NOT_SENDABLE",
        message:
          "This Germany postal suppression method needs verification before it can be used.",
      });
    const selected = selectRequestDelivery(broker);
    if (
      (!preparing && !selected.destinationValue) ||
      selected.channel !== request.channel ||
      selected.destinationType !== request.destinationType ||
      selected.destinationValue !== request.destinationValue
    )
      throw new AppError({
        code: "BROKER_NOT_SENDABLE",
        message:
          "The broker destination is missing or has changed. Regenerate the draft using a current contact.",
      });
  }

  // Older generated letters recorded the displayed name. Older custom edits
  // can lack both proofs and cannot authorize a new use of this destination.
  if (variables && typeof variables === "object" && !Array.isArray(variables)) {
    const current = variables.recipientDigest;
    if (
      current === undefined
        ? variables["broker.name"] === (broker.tradingNames[0] ?? broker.legalName)
        : current === recipientDigest(request)
    )
      return;
  }
  throw new AppError({
    code: "CONFLICT",
    message:
      "The recipient or its verification changed. Regenerate and review the new draft.",
  });
}

/** Re-evaluate the *effective* publication, including any more specific override.
 * Hold the same scopes as import/publication, even those with no template yet. */
export async function assertCurrentTemplateInTx(
  tx: PrismaTransaction,
  request: Route,
  input: {
    templateVersionId: string | null;
    followUpNumber: number;
    followUpKind: string | undefined;
    approvedManual?: boolean;
  }
) {
  const { channel, jurisdictionId, broker } = request;
  const requestType =
    input.followUpNumber === 0
      ? request.requestType
      : input.followUpKind === "FINAL_REMINDER"
        ? "FINAL_REMINDER"
        : "FOLLOW_UP";
  const scopes = templateScopes(jurisdictionId, channel).map((scope) =>
    templateScopeKey(requestType, scope.channel, scope.jurisdictionId)
  );
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(scope, 0))
    FROM unnest(${scopes}::text[]) WITH ORDINALITY AS keys(scope, position) ORDER BY position`;
  const selectedVersion = input.templateVersionId
    ? await tx.requestTemplateVersion.findUnique({
        where: { id: input.templateVersionId },
        select: { locale: true },
      })
    : null;
  // D2: a route-bound request derives the pilot/right inputs from its route
  // row; legacy requests keep the URL-provenance derivation.
  const routeTemplateKey = request.brokerRequestRoute?.templateKey ?? null;
  const selection = {
    requestType,
    jurisdictionId,
    channel,
    locale: selectedVersion?.locale,
    germanyPostalSuppressionPilot: routeTemplateKey
      ? routeTemplateKey === GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY
      : germanyPostalSuppressionRoute(broker, {
          jurisdictionCode: request.jurisdiction.code,
          requestType,
          channel,
        }) === "reviewed",
    germanyPostalRight: routeTemplateKey
      ? Object.values(GERMANY_POSTAL_RIGHTS).find(
          (right) => right.templateKey === routeTemplateKey
        )
      : germanyPostalRight(broker),
  };
  const effective = await findPublishedTemplate(selection, tx);
  // D2: a route-bound request must resolve to the route's stable template key.
  // (catalog.ts gains a routeTemplateKey input in the central merge; the
  // equality post-check here enforces the same contract meanwhile.)
  if (routeTemplateKey && effective && effective.template.key !== routeTemplateKey)
    throw new AppError({
      code: "CONFLICT",
      message:
        "The effective letter template changed. Regenerate and review a new draft.",
    });
  if (effective && effective.version.id === input.templateVersionId) return;

  // Installing the optional pilot on an older instance does not revoke a sealed
  // stock letter. Both publications must still be the unmodified shipped versions.
  if (
    input.approvedManual &&
    selection.germanyPostalSuppressionPilot &&
    effective?.template.key === GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY &&
    !hasOperatorPublication(effective.template) &&
    !effective.version.createdById
  ) {
    const stock = await findPublishedTemplate(
      { ...selection, germanyPostalSuppressionPilot: false },
      tx
    );
    if (
      stock?.template.key === "generic.suppression" &&
      stock.version.id === input.templateVersionId
    )
      return;
  }
  throw new AppError({
    code: "CONFLICT",
    message: "The effective letter template changed. Regenerate and review a new draft.",
  });
}
