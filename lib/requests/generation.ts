import { randomUUID } from "node:crypto";

import type { RequestType } from "@prisma/client";

import { recordAudit } from "@/lib/audit/service";
import { evaluateBrokerSendable, selectRequestDelivery } from "@/lib/brokers/sendable";
import {
  allowsGermanyPostalRight,
  germanyPostalRight,
  isCompanyNameIdentifier,
  isGermanyPostalSuppressionPilot,
} from "@/lib/brokers/requirements";
import { getEffectiveFairUse, getSetting } from "@/lib/config/runtimeSettings";
import { assertCurrentProfileConsent } from "@/lib/consent/current";
import {
  currentSendingIdentity,
  identifierDigest,
  profileIdentityDigest,
} from "./envelope";
import {
  assertSamePostalReply,
  withPostalReplyPurpose,
  identifierValue,
  selectPostalDetails,
  type PostalReply,
} from "./postalReply";
import { AppError } from "@/lib/core/errors";
import { findAccountCreatedAt } from "@/lib/db/repositories/account";
import {
  findPublishedTemplate,
  getBrokersWithContacts,
  listActiveJurisdictions,
  listPublishedLegalRules,
} from "@/lib/db/repositories/catalog";
import { getOwnedProfile } from "@/lib/db/repositories/profiles";
import { prepareOwnedSendingIdentity } from "@/lib/db/repositories/inboundMailboxes";
import {
  createPreparedDrafts,
  type PreparedDraft,
} from "@/lib/db/repositories/requestGeneration";
import {
  countRequestsForBrokers,
  listRejectedBrokerIds,
} from "@/lib/db/repositories/requests";
import {
  primaryRuleForType,
  resolveJurisdiction,
  ruleSupportsRequestType,
} from "@/lib/jurisdiction/resolve";
import { countryDisplayName } from "@/lib/jurisdiction/types";
import type { ActorContext } from "@/lib/permissions/actor";
import { requirePermission } from "@/lib/permissions/policy";
import {
  BULK_CREATE_WITHOUT_AGE_LIMIT,
  assertBrokerSelectionSize,
  isAccountTooNewForBulk,
  normalizeBrokerIds,
} from "@/lib/requests/fairUse";
import { evaluateManualReview } from "@/lib/requests/manualReview";
import {
  assertBrokerRequestCompatible,
  confirmedRequestCoverage,
} from "@/lib/brokers/coverage";
import { decryptField } from "@/lib/security/crypto";
import { renderTemplate } from "@/lib/templates/renderer";
import { parseWithSchema } from "@/lib/validation/form";
import {
  accessRouteKey,
  requireAccessSuggestion,
  type AccessSelection,
} from "@/lib/db/repositories/accessSuggestions";
import { workflowSchema } from "./initial";

import {
  deliveryVariables,
  recipientDigest,
  sendingIdentityVariables,
  formatIdentifierList,
  requestReference,
} from "./rendering";

export interface GenerateInput {
  profileId: string;
  brokerIds: string[];
  requestType: RequestType;
  identifierIds: string[];
  replyContactId?: string;
}

export async function prepareRequestDrafts(
  actor: ActorContext,
  raw: unknown,
  existing?: {
    id: string;
    reference: string | null;
    postalReply?: PostalReply | undefined;
  }
) {
  requirePermission(actor, "request:create", { ownerUserId: actor.userId });
  const input = parseWithSchema(workflowSchema, raw);

  const brokerIds = normalizeBrokerIds(input.brokerIds);
  assertBrokerSelectionSize(brokerIds.length);

  if (brokerIds.length > BULK_CREATE_WITHOUT_AGE_LIMIT) {
    const minimumAgeHours = await getSetting("fairUseAccountAgeHoursForBulk");
    const createdAt = await findAccountCreatedAt(actor.userId);
    if (isAccountTooNewForBulk({ createdAt, minimumAgeHours })) {
      throw new AppError({
        code: "QUOTA_EXCEEDED",
        message: `New accounts can select at most ${BULK_CREATE_WITHOUT_AGE_LIMIT} brokers at once until the account is ${minimumAgeHours} hours old. This protects the instance. It is not a paid limit.`,
      });
    }
  }

  const profile = await getOwnedProfile(actor, input.profileId);
  assertCurrentProfileConsent(profile);

  // An access suggestion may have just observed a publication from another
  // process. Do not fall back to a directory cache while preparing its draft.
  const read = input.requestType === "ACCESS" ? "current" : "cached";
  const [jurisdictions, rules] = await Promise.all([
    listActiveJurisdictions(read),
    listPublishedLegalRules(read),
  ]);
  const resolved = resolveJurisdiction(
    {
      countryCode: profile.countryCode,
      region: profile.region,
      residencyConfirmed: profile.residencyConfirmed,
    },
    jurisdictions,
    rules
  );

  if (!ruleSupportsRequestType(resolved, input.requestType)) {
    throw new AppError({
      code: "VALIDATION_FAILED",
      message: "This request type is not available for the selected jurisdiction.",
      details: {
        requestType: input.requestType,
        jurisdiction: resolved.jurisdiction.code,
      },
    });
  }

  const selectedIdentifiers = profile.identifiers.filter((identifier) =>
    input.identifierIds.includes(identifier.id)
  );
  if (selectedIdentifiers.length !== new Set(input.identifierIds).size) {
    throw new AppError({
      code: "VALIDATION_FAILED",
      message: "Select identifiers belonging to this profile. At least one is required.",
    });
  }

  const legalName = profile.legalNameEnc
    ? decryptField(profile.legalNameEnc, {
        table: "UserProfile",
        column: "legalNameEnc",
        recordId: profile.id,
      })
    : profile.displayName;
  const contactEmail = profile.contactEmailEnc
    ? decryptField(profile.contactEmailEnc, {
        table: "UserProfile",
        column: "contactEmailEnc",
        recordId: profile.id,
      })
    : null;

  if (!contactEmail) {
    throw new AppError({
      code: "VALIDATION_FAILED",
      message: "This profile needs a contact email before a request can be generated.",
    });
  }

  const drafts: PreparedDraft[] = [];
  const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const fairUse = await getEffectiveFairUse(actor.userId);
  const brokers = await getBrokersWithContacts(brokerIds);
  const brokersById = new Map(brokers.map((broker) => [broker.id, broker]));
  const missingBroker = brokerIds.some((brokerId) => !brokersById.has(brokerId));
  if (missingBroker) {
    throw new AppError({
      code: "NOT_FOUND",
      message: "A selected broker does not exist.",
    });
  }

  const routes = brokerIds.map((brokerId) => {
    const broker = brokersById.get(brokerId)!;
    const coverage = assertBrokerRequestCompatible(
      broker,
      resolved.jurisdiction.id,
      input.requestType
    );
    const delivery = selectRequestDelivery(broker);
    const route = {
      jurisdictionCode: resolved.jurisdiction.code,
      requestType: input.requestType,
      channel: delivery.channel,
    };
    const postalRight = germanyPostalRight(broker);
    if (postalRight && !allowsGermanyPostalRight(broker, postalRight, route))
      throw new AppError({
        code: "BROKER_NOT_SENDABLE",
        message:
          "This broker needs a verified Germany postal method for the selected request.",
      });
    return {
      broker,
      coverage,
      delivery,
      germanyPostalSuppressionPilot: isGermanyPostalSuppressionPilot(broker, route),
      postalRight,
    };
  });
  const postalRight = routes.find((route) => route.postalRight)?.postalRight;
  if (postalRight && routes.length !== 1)
    throw new AppError({
      code: "VALIDATION_FAILED",
      message: "Prepare this postal request for one broker at a time.",
      details: { fieldErrors: { brokerIds: "Select the postal broker by itself." } },
    });

  const postalSelection = postalRight
    ? selectPostalDetails(
        postalRight,
        profile.identifiers,
        input.identifierIds,
        input.replyContactId
      )
    : null;
  let postalReply: PostalReply | undefined;
  if (postalSelection) {
    const { matching, reply } = postalSelection;
    postalReply = {
      matchingIdentifierId: matching.id,
      replyIdentifierId: reply?.id ?? null,
      type: reply?.type === "POSTAL_ADDRESS" ? "POSTAL_ADDRESS" : "EMAIL",
      value: reply
        ? identifierValue(reply)
        : (await prepareOwnedSendingIdentity(actor, profile.ownerUserId)).replyTo,
    };
    if (existing?.postalReply) assertSamePostalReply(existing.postalReply, postalReply);
  }
  const disclosedIdentifiers =
    postalSelection?.reply && postalSelection.reply.id !== postalSelection.matching.id
      ? [...selectedIdentifiers, postalSelection.reply]
      : selectedIdentifiers;
  const matchingDetails = selectedIdentifiers.map((identifier) => ({
    type: identifier.type,
    value: identifierValue(identifier),
    label:
      postalRight && isCompanyNameIdentifier(identifier) ? "Employer name" : undefined,
  }));
  if (
    !selectedIdentifiers.some(({ type }) => type === "POSTAL_ADDRESS") &&
    routes.some(({ germanyPostalSuppressionPilot }) => germanyPostalSuppressionPilot)
  ) {
    throw new AppError({
      code: "VALIDATION_FAILED",
      message: "Select a current postal address to prepare this request.",
      details: {
        fieldErrors: {
          identifierIds:
            "This postal route uses a current address for matching. If you have not saved one, add it in Vault under Addresses, then return and select it.",
        },
      },
    });
  }
  const volumeByBroker = await countRequestsForBrokers(actor.userId, brokerIds, monthAgo);
  const rejectedBrokerIds = await listRejectedBrokerIds(
    actor.userId,
    brokerIds,
    input.requestType
  );
  const templates = new Map<string, ReturnType<typeof findPublishedTemplate>>();
  const sendingIdentity = postalReply
    ? currentSendingIdentity()
    : await prepareOwnedSendingIdentity(actor, profile.ownerUserId);

  for (const {
    broker,
    coverage,
    delivery,
    germanyPostalSuppressionPilot,
    postalRight,
  } of routes) {
    const sendable = evaluateBrokerSendable({
      id: broker.id,
      slug: broker.slug,
      isActive: broker.isActive,
      isDemoData: broker.isDemoData,
      productionSendingEnabled: broker.productionSendingEnabled,
      productionUnsafeFlag: broker.productionUnsafeFlag,
      deletedAt: broker.deletedAt,
      lastVerifiedAt: broker.lastVerifiedAt,
      sourceUrl: broker.sourceUrl,
      verificationStatus: broker.verificationStatus,
      contactMethods: broker.contactMethods,
      hasJurisdictionCoverage: confirmedRequestCoverage(coverage, input.requestType),
    });

    const selectedContact = broker.contactMethods.find(
      (method) =>
        !method.deletedAt &&
        method.isActive &&
        method.type === delivery.destinationType &&
        method.value.trim() === (delivery.destinationValue ?? "").trim()
    );
    const selectedContactVerified = Boolean(selectedContact?.isVerified);
    const rule = primaryRuleForType(resolved, input.requestType, delivery.channel);
    if (!rule)
      throw new AppError({
        code: "VALIDATION_FAILED",
        message:
          "No published legal rule covers this request type through the selected broker's channel. Choose a compatible method or ask the operator to review its instructions.",
      });
    const templateKey =
      postalRight?.templateKey ?? `${delivery.channel}:${germanyPostalSuppressionPilot}`;
    let selection = templates.get(templateKey);
    if (!selection) {
      selection = findPublishedTemplate({
        requestType: input.requestType,
        jurisdictionId: resolved.jurisdiction.id,
        channel: delivery.channel,
        germanyPostalSuppressionPilot,
        germanyPostalRight: postalRight,
      });
      templates.set(templateKey, selection);
    }
    const template = await selection;
    if (!template)
      throw new AppError({
        code: "TEMPLATE_RENDER_FAILED",
        message:
          "No published template is available for this request type and delivery channel. Ask the instance operator to publish a suitable letter.",
      });
    const verification = rule.verificationRequirements as {
      governmentIdExpected?: boolean;
    };
    const brokerRequiresId =
      Boolean(verification.governmentIdExpected) ||
      Boolean(
        (broker.verificationRequirements as { identityDocument?: boolean } | null)
          ?.identityDocument
      );

    const unusualVolume =
      (volumeByBroker.get(broker.id) ?? 0) >= fairUse.requestsPerBrokerPer30Days;

    const review = evaluateManualReview({
      brokerManualReviewRequired: broker.manualReviewRequired,
      coverageUnconfirmed: !confirmedRequestCoverage(coverage, input.requestType),
      confidence: rule.confidence,
      requiresLegalReview: rule.requiresLegalReview,
      brokerRequiresId,
      profileIsOtherPerson: profile.kind !== "SELF",
      consentStatus: profile.consentStatus,
      includesSensitiveIdentifiers: disclosedIdentifiers.some(
        (item) => item.sensitivity === "SENSITIVE"
      ),
      hasVerifiedContactMethod: selectedContactVerified,
      brokerPreviouslyRejected: rejectedBrokerIds.has(broker.id),
      hasCustomText: false,
      targetsRestrictedSource: broker.riskTier === "RESTRICTED",
      riskTier: broker.riskTier,
      destinationUnverified: !selectedContactVerified,
      unusualVolume,
    });

    const requestId = existing?.id ?? randomUUID();
    const reference = existing?.reference ?? requestReference(requestId);
    const consentStatement =
      profile.kind === "SELF"
        ? ""
        : `This request is submitted on behalf of the named individual with their documented consent (reference ${reference}).`;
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
        "request.type": input.requestType.toLowerCase().replaceAll("_", " "),
        "request.legalBasis": rule.legalBasisText,
        "request.deadlineDate": "",
        "request.reference": reference,
        "broker.name": broker.tradingNames[0] ?? broker.legalName,
        "broker.legalName": broker.legalName,
        "identifiers.list": formatIdentifierList(matchingDetails),
        "consent.statement": consentStatement,
        "reply.address": postalReply?.value ?? sendingIdentity.replyTo,
        today: new Date().toISOString().slice(0, 10),
      }
    );

    drafts.push({
      id: requestId,
      profileId: profile.id,
      brokerId: broker.id,
      jurisdictionId: resolved.jurisdiction.id,
      requestType: input.requestType,
      ...delivery,
      legalRuleVersionId: rule.legalRuleVersionId,
      templateVersionId: template.version.id,
      legalBasisText: rule.legalBasisText,
      deadlineDays: rule.deadlineDays,
      manualReviewRequired: review.required,
      manualReviewReasons: review.reasons,
      includedIdentifierIds: disclosedIdentifiers.map((item) => item.id),
      includedIdentifiers: selectedIdentifiers.map((item) => ({
        type: item.type,
        masked: item.maskedPreview,
      })),
      externalReference: reference,
      sendableReasons: sendable.reasons,
      snapshot: {
        subject: rendered.subject,
        body: rendered.body,
        templateVersionId: template.version.id,
        legalRuleVersionId: rule.legalRuleVersionId,
        variables: {
          ...deliveryVariables(delivery),
          recipientDigest: recipientDigest({
            broker,
            jurisdictionId: resolved.jurisdiction.id,
            requestType: input.requestType,
          }),
          ...sendingIdentityVariables(sendingIdentity),
          "request.reference": reference,
          "broker.name": broker.tradingNames[0] ?? broker.legalName,
        },
        profileDigest: profileIdentityDigest(profile),
        identifierDigest: identifierDigest(disclosedIdentifiers, postalReply),
        postalReply,
      },
    });
  }

  return { drafts, fairUse };
}

export async function generateRequests(
  actor: ActorContext,
  input: unknown,
  access?: AccessSelection
) {
  if (access) {
    const chosen = parseWithSchema(workflowSchema, input);
    if (
      chosen.requestType !== "ACCESS" ||
      chosen.brokerIds.length !== 1 ||
      chosen.brokerIds[0] !== access.brokerId
    )
      throw new AppError({
        code: "VALIDATION_FAILED",
        message: "Choose one access route before preparing your draft.",
      });
    await requireAccessSuggestion(actor, chosen.profileId, access);
  }
  const { drafts, fairUse } = await prepareRequestDrafts(actor, input);
  if (access) {
    const draft = drafts[0]!;
    const { recipientDigest: recipient, deliveryDigest: delivery } =
      draft.snapshot.variables;
    if (
      !recipient ||
      !delivery ||
      access.route !==
        accessRouteKey(
          draft.profileId,
          draft.jurisdictionId,
          draft.brokerId,
          recipient,
          delivery
        )
    )
      throw new AppError({
        code: "CONFLICT",
        message: "The reviewed recipient changed. Find available brokers again.",
      });
  }
  const requestIds = await createPreparedDrafts(actor, drafts, fairUse);
  for (const id of requestIds) {
    await recordAudit({
      actor,
      action: "request.created",
      resourceType: "removal_request",
      resourceId: id,
    });
    await recordAudit({
      actor,
      action: "request.rendered",
      resourceType: "removal_request",
      resourceId: id,
    });
  }
  return { requestIds };
}
