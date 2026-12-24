import {
  currentSendingIdentity,
  identifierDigest,
  profileIdentityDigest,
  readApprovalEnvelope,
} from "./envelope";
import {
  assertSamePostalReply,
  withPostalReplyPurpose,
  identifierValue,
  missingPostalReply,
  selectPostalDetails,
} from "./postalReply";
import { postalReplyChoice } from "./replyContactChoice";
import { allowsGermanyPostalRight, germanyPostalRight } from "@/lib/brokers/requirements";
import { extractPlaceholders } from "@/lib/templates/variables";
import { followUpKindSchema, type FollowUpKind } from "./followUpKind";
import {
  scheduleRequestFollowUp,
  commitFollowUpDraft,
  canPrepareFollowUp,
} from "@/lib/db/repositories/requestFollowUp";

import { recordAudit } from "@/lib/audit/service";
import { selectRequestDelivery } from "@/lib/brokers/sendable";
import { getSetting } from "@/lib/config/runtimeSettings";
import { AppError } from "@/lib/core/errors";
import {
  findPublishedTemplate,
  listPublishedLegalRules,
  listScheduledLegalRules,
} from "@/lib/db/repositories/catalog";
import { primaryRuleForType } from "@/lib/jurisdiction/resolve";
import { getOwnedProfile } from "@/lib/db/repositories/profiles";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import { prepareOwnedSendingIdentity } from "@/lib/db/repositories/inboundMailboxes";
import { countryDisplayName } from "@/lib/jurisdiction/types";
import type { ActorContext } from "@/lib/permissions/actor";
import type { JobLease } from "@/lib/jobs/types";
import { parseJobPayload } from "@/lib/jobs/payloads";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { readRequestIdentity, reviewedInputDigest } from "./identity";
import { renderTemplate } from "@/lib/templates/renderer";

import {
  deliveryVariables,
  recipientDigest,
  sendingIdentityVariables,
  formatIdentifierList,
  requestReference,
} from "./rendering";
export async function prepareFollowUp(
  actor: ActorContext,
  requestId: string,
  kind?: FollowUpKind,
  expectedSnapshotId?: string,
  expectedOutcomeId: string | null = null
) {
  const result = await scheduleRequestFollowUp(
    actor,
    requestId,
    await getSetting("followUpMaxAttempts"),
    kind,
    expectedSnapshotId,
    expectedOutcomeId
  );
  await recordAudit({
    actor,
    action: "request.follow_up_prepared",
    resourceType: "removal_request",
    resourceId: requestId,
  });
  return result;
}

export async function prepareFollowUpDraft(
  actor: ActorContext,
  requestId: string,
  followUpNumber: number,
  job: JobLease,
  kind: FollowUpKind = "FOLLOW_UP"
): Promise<{ message: string }> {
  parseJobPayload("PREPARE_FOLLOW_UP", {
    removalRequestId: requestId,
    followUpNumber,
    kind,
  });
  const maxFollowUps = await getSetting("followUpMaxAttempts");
  if (
    !(await canPrepareFollowUp(actor, requestId, followUpNumber, job, maxFollowUps, kind))
  )
    return {
      message:
        "The follow-up is no longer eligible or this worker no longer holds its lease.",
    };
  const request = await getOwnedRequest(actor, requestId);
  const snapshot = await renderFollowUpSnapshot(actor, request, followUpNumber, kind);
  const result = await commitFollowUpDraft(actor, {
    requestId: request.id,
    followUpNumber,
    job,
    maxFollowUps,
    previousSnapshotId: request.currentSnapshotId,
    snapshot,
    kind,
  });
  if (!result.created)
    return { message: "The follow-up changed before publication. No draft was added." };

  await recordAudit({
    actor,
    action: "request.follow_up_prepared",
    resourceType: "removal_request",
    resourceId: request.id,
    metadata: { followUpNumber },
  });

  return {
    message:
      "Follow up drafts are prepared for user approval. Escalation is never filed automatically.",
  };
}

/** The same renderer serves initial preparation and explicit regeneration. */
export async function renderFollowUpSnapshot(
  actor: ActorContext,
  request: Awaited<ReturnType<typeof getOwnedRequest>>,
  followUpNumber: number,
  kind: FollowUpKind = "FOLLOW_UP"
) {
  followUpKindSchema.parse(kind);
  const profile = await getOwnedProfile(actor, request.profileId);
  const { legalName, contactEmail } = readRequestIdentity(profile);

  const selectedIdentifiers = profile.identifiers.filter((identifier) =>
    request.includedIdentifierIds.includes(identifier.id)
  );
  const delivery = selectRequestDelivery(request.broker);
  const right = germanyPostalRight(request.broker);
  const previous = request.snapshots[0];
  const postalReply = previous?.envelopeHash
    ? readApprovalEnvelope(previous).postalReply
    : undefined;
  if (right || postalReply) {
    if (
      !right ||
      !allowsGermanyPostalRight(request.broker, right, {
        jurisdictionCode: request.jurisdiction.code,
        requestType: request.requestType,
        channel: delivery.channel,
      })
    )
      throw new AppError({
        code: "BROKER_NOT_SENDABLE",
        message:
          "This broker needs a verified Germany postal method for the selected request.",
      });
    if (!postalReply) missingPostalReply();
    const { reply } = selectPostalDetails(
      right,
      selectedIdentifiers,
      [postalReply.matchingIdentifierId],
      postalReplyChoice(postalReply)
    );
    assertSamePostalReply(postalReply, {
      ...postalReply,
      value: reply
        ? identifierValue(reply)
        : (await prepareOwnedSendingIdentity(actor, request.userId)).replyTo,
    });
  }
  const matchingDetails = selectedIdentifiers
    .filter(({ id }) => !postalReply || postalReply.matchingIdentifierId === id)
    .map((identifier) => ({
      type: identifier.type,
      value: identifierValue(identifier),
      label: right?.matchingDetail === "companyName" ? "Employer name" : undefined,
    }));
  // Deadline math stays on currently effective rules only (D1 ruling):
  // listPublishedLegalRules keeps its effective-only contract. Scheduled
  // rules are advisory context for the error below, never a selection basis.
  const [publishedRules, scheduledRules] = await Promise.all([
    listPublishedLegalRules(),
    listScheduledLegalRules(),
  ]);
  const rule = primaryRuleForType(
    {
      rules: publishedRules.filter(
        (row) => row.jurisdictionId === request.jurisdictionId
      ),
    },
    request.requestType,
    delivery.channel
  );
  if (!rule || !rule.supportedRequestTypes.includes(kind)) {
    const scheduledRule = scheduledRules.find(
      (row) =>
        row.jurisdictionId === request.jurisdictionId &&
        row.supportedRequestTypes.includes(kind)
    );
    throw new AppError({
      code: "LEGAL_RULE_UNAVAILABLE",
      message: scheduledRule
        ? `No current legal rule supports this reminder and channel. A scheduled rule (${scheduledRule.lawName}) takes effect on ${scheduledRule.effectiveFrom.toISOString().slice(0, 10)} and is not a basis yet. Review the current sources or record the outcome before preparing another message.`
        : "No current legal rule supports this reminder and channel. Review the current sources or record the outcome before preparing another message.",
      ...(scheduledRule
        ? {
            details: {
              scheduledEffectiveFrom: scheduledRule.effectiveFrom.toISOString(),
            },
          }
        : {}),
    });
  }
  const template = await findPublishedTemplate({
    requestType: kind,
    jurisdictionId: request.jurisdictionId,
    channel: delivery.channel,
  });
  if (
    !template ||
    (postalReply &&
      !extractPlaceholders(template.version.bodyTemplate).includes("reply.address"))
  ) {
    throw new AppError({
      code: "TEMPLATE_RENDER_FAILED",
      message: "No published follow-up template supports the selected reply contact.",
    });
  }

  const reference = request.externalReference ?? requestReference(request.id);
  const sendingIdentity = postalReply
    ? currentSendingIdentity()
    : await prepareOwnedSendingIdentity(actor, request.userId);
  const rendered = renderTemplate(
    template.version.subjectTemplate,
    postalReply
      ? withPostalReplyPurpose(template.version.bodyTemplate)
      : template.version.bodyTemplate,
    {
      "profile.fullName": legalName,
      "profile.email": postalReply?.value ?? contactEmail,
      "profile.region": profile.region ?? "",
      "profile.country": countryDisplayName(profile.countryCode),
      "request.type": REQUEST_TYPE_LABELS[request.requestType],
      "request.legalBasis": rule.legalBasisText,
      "request.deadlineDate": request.deadlineOn
        ? `${request.deadlineOn.toISOString().slice(0, 10)}${request.deadlineIsEstimate ? " (estimate)" : ""}`
        : "",
      "request.reference": reference,
      "broker.name": request.broker.tradingNames[0] ?? request.broker.legalName,
      "broker.legalName": request.broker.legalName,
      "identifiers.list": formatIdentifierList(matchingDetails),
      "consent.statement":
        profile.kind === "SELF"
          ? ""
          : `This follow up is submitted on behalf of the named individual with their documented consent (reference ${reference}).`,
      "reply.address": postalReply?.value ?? sendingIdentity.replyTo,
      today: new Date().toISOString().slice(0, 10),
    }
  );

  return {
    subject: rendered.subject,
    body: rendered.body,
    templateVersionId: template.version.id,
    legalRuleVersionId: rule.legalRuleVersionId,
    variables: {
      reviewedInputDigest: reviewedInputDigest(profile, selectedIdentifiers),
      ...deliveryVariables(delivery),
      recipientDigest: recipientDigest(request),
      ...sendingIdentityVariables(sendingIdentity),
      "request.reference": reference,
      "broker.name": request.broker.tradingNames[0] ?? request.broker.legalName,
      followUpNumber: String(followUpNumber),
      followUpKind: kind,
    },
    profileDigest: profileIdentityDigest(profile),
    identifierDigest: identifierDigest(selectedIdentifiers, postalReply),
    postalReply,
  };
}
