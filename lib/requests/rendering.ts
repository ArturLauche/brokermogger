import type { RequestType } from "@prisma/client";
import {
  confirmedRequestCoverage,
  requestCoverage,
  type RequestCoverage,
} from "@/lib/brokers/coverage";
import { sha256Hex } from "@/lib/security/crypto";
import {
  contactVerificationComplete,
  type ReadinessContact,
} from "@/lib/brokers/readiness";
import {
  preferredContact,
  selectRequestDelivery,
  type RequestDelivery,
} from "@/lib/brokers/sendable";
import { AppError } from "@/lib/core/errors";
import { IDENTIFIER_TYPE_LABELS } from "./labels";

/** Only the digest is persisted outside the encrypted message envelope. */
export function sendingIdentityVariables(identity: {
  fromAddress: string;
  replyTo: string;
}) {
  return {
    sendingIdentityDigest: sha256Hex(
      JSON.stringify({
        fromAddress: identity.fromAddress,
        replyTo: identity.replyTo,
      })
    ),
  };
}

export function assertRenderedSendingIdentity(
  variables: Record<string, string>,
  identity: { fromAddress: string; replyTo: string }
) {
  if (
    variables.sendingIdentityDigest !==
    sendingIdentityVariables(identity).sendingIdentityDigest
  )
    throw new AppError({
      code: "CONFLICT",
      message:
        "The instance sending or reply address changed. Regenerate the message before reviewing it again.",
    });
}

/** Bind the reviewed recipient and selected method without hashing unrelated
 * catalogue edits, additional methods or re-verification timestamps. */
export function recipientDigest({
  broker,
  jurisdictionId,
  requestType,
}: {
  jurisdictionId: string;
  requestType: RequestType;
  broker: {
    legalName: string;
    tradingNames: readonly string[];
    sourceUrl: string | null;
    isDemoData: boolean;
    verificationStatus: string;
    productionUnsafeFlag: boolean;
    contactMethods: readonly ReadinessContact[];
    jurisdictionCoverage: readonly RequestCoverage[];
    lastVerifiedAt: Date | null;
    productionSendingEnabled: boolean;
  };
}) {
  const method = preferredContact(broker);
  return sha256Hex(
    JSON.stringify([
      broker.legalName,
      broker.tradingNames[0] ?? broker.legalName,
      broker.sourceUrl,
      broker.isDemoData,
      broker.verificationStatus,
      broker.productionUnsafeFlag,
      Boolean(broker.lastVerifiedAt && broker.lastVerifiedAt <= new Date()),
      method?.type === "EMAIL" && broker.productionSendingEnabled,
      confirmedRequestCoverage(
        requestCoverage(broker.jurisdictionCoverage, jurisdictionId),
        requestType
      ),
      method?.id,
      method?.isVerified,
      method?.sourceUrl,
      method && contactVerificationComplete(method),
    ])
  );
}

/** Bind freshly rendered channel instructions to the destination used at commit. */
export function deliveryVariables(delivery: RequestDelivery) {
  return {
    deliveryDigest: sha256Hex(
      JSON.stringify({
        channel: delivery.channel,
        destinationType: delivery.destinationType,
        destinationValue: delivery.destinationValue,
      })
    ),
  };
}

/** A stale-list fence, not authority to generate. The current policy must
 * still accept the displayed broker, scope, right and delivery channel. */
export function routeRevision(
  broker: Parameters<typeof recipientDigest>[0]["broker"] & { id: string },
  jurisdictionId: string,
  requestType: RequestType
) {
  const recipient = recipientDigest({ broker, jurisdictionId, requestType });
  const delivery = deliveryVariables(selectRequestDelivery(broker)).deliveryDigest;
  return sha256Hex(
    JSON.stringify([broker.id, jurisdictionId, requestType, recipient, delivery])
  );
}

export function assertRenderedDelivery(
  variables: Record<string, string>,
  delivery: RequestDelivery
) {
  if (variables.deliveryDigest !== deliveryVariables(delivery).deliveryDigest)
    throw new AppError({
      code: "CONFLICT",
      message:
        "The broker destination changed while this letter was being prepared. Regenerate it using the current contact method.",
    });
}

export function requestReference(requestId: string): string {
  return `BM-${sha256Hex(requestId).slice(0, 32).toUpperCase()}`;
}

export function formatIdentifierList(
  items: {
    type: keyof typeof IDENTIFIER_TYPE_LABELS;
    value: string;
    label?: string | undefined;
  }[]
): string {
  return items
    .map(
      (item) =>
        `- ${item.label ?? IDENTIFIER_TYPE_LABELS[item.type] ?? item.type}: ${item.value}`
    )
    .join("\n");
}
