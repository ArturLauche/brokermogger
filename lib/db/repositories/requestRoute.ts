import type { Prisma, RequestChannel, RequestType } from "@prisma/client";
import { assertBrokerRequestCompatible } from "@/lib/brokers/coverage";
import {
  germanyPostalRight,
  GERMANY_POSTAL_SUPPRESSION_TEMPLATE_KEY,
  germanyPostalSuppressionRoute,
  POSTAL_MATCHING_PROVENANCE,
} from "@/lib/brokers/requirements";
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
};

export function assertCurrentRecipient(
  request: Route & RequestDelivery,
  variables: Prisma.JsonValue,
  preparing = false
) {
  const { broker } = request;
  assertBrokerRequestCompatible(broker, request.jurisdictionId, request.requestType);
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
  const selection = {
    requestType,
    jurisdictionId,
    channel,
    locale: selectedVersion?.locale,
    germanyPostalSuppressionPilot:
      germanyPostalSuppressionRoute(broker, {
        jurisdictionCode: request.jurisdiction.code,
        requestType,
        channel,
      }) === "reviewed",
    germanyPostalRight: germanyPostalRight(broker),
  };
  const effective = await findPublishedTemplate(selection, tx);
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
