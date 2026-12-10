import { randomUUID } from "node:crypto";

import type { RequestType } from "@prisma/client";

import { recordAudit } from "@/lib/audit/service";
import { evaluateBrokerSendable, selectRequestDelivery } from "@/lib/brokers/sendable";
import {
  COMPANY_NAME_IDENTIFIER_LABEL,
  germanyPostalRight,
  isCompanyNameIdentifier,
  isGermanyPostalSuppressionPilot,
} from "@/lib/brokers/requirements";
import { getEffectiveFairUse, getSetting } from "@/lib/config/runtimeSettings";
import { assertCurrentProfileConsent } from "@/lib/consent/current";
import { profileIdentityDigest } from "./envelope";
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
import { decryptField, sha256Hex } from "@/lib/security/crypto";
import { renderTemplate } from "@/lib/templates/renderer";
import { parseWithSchema } from "@/lib/validation/form";
import { workflowSchema } from "./initial";

import {
  deliveryVariables,
  sendingIdentityVariables,
  formatIdentifierList,
  requestReference,
} from "./rendering";

export interface GenerateInput {
  profileId: string;
  brokerIds: string[];
  requestType: RequestType;
  identifierIds: string[];
}

export async function prepareRequestDrafts(
  actor: ActorContext,
  raw: unknown,
  existing?: { id: string; reference: string | null }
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

  const jurisdictions = await listActiveJurisdictions();
  const rules = await listPublishedLegalRules();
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

  const decryptedIdentifiers = selectedIdentifiers.map((identifier) => ({
    id: identifier.id,
    type: identifier.type,
    companyName: isCompanyNameIdentifier(identifier),
    value: decryptField(identifier.valueEnc, {
      table: "ProfileIdentifier",
      column: "valueEnc",
      recordId: identifier.id,
    }),
    masked: identifier.maskedPreview,
    sensitivity: identifier.sensitivity,
  }));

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
    return {
      broker,
      coverage,
      delivery,
      germanyPostalSuppressionPilot: isGermanyPostalSuppressionPilot(broker, route),
      postalRight: germanyPostalRight(broker, route),
    };
  });
  const postalAddress = decryptedIdentifiers.find(
    ({ type }) => type === "POSTAL_ADDRESS"
  );
  const replyEmail = decryptedIdentifiers.find(({ type }) => type === "EMAIL");
  if (
    !postalAddress &&
    routes.some(
      ({ germanyPostalSuppressionPilot, postalRight }) =>
        germanyPostalSuppressionPilot || postalRight?.matchingDetail === "postalAddress"
    )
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
  if (routes.some(({ postalRight }) => postalRight?.matchingDetail === "companyName")) {
    if (!selectedIdentifiers.some(isCompanyNameIdentifier))
      throw new AppError({
        code: "VALIDATION_FAILED",
        message: "Select a company name to prepare this request.",
        details: {
          fieldErrors: {
            identifierIds: `Save the company where you work in the Vault as an Other identifier with the label "${COMPANY_NAME_IDENTIFIER_LABEL}", then select it here.`,
          },
        },
      });
    if (!postalAddress && !replyEmail)
      throw new AppError({
        code: "VALIDATION_FAILED",
        message: "Select an email or current postal address for the reply.",
        details: {
          fieldErrors: {
            identifierIds: "The broker needs a way to arrange a secure reply.",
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
  const sendingIdentity = await prepareOwnedSendingIdentity(actor, profile.ownerUserId);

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
      includesSensitiveIdentifiers: decryptedIdentifiers.some(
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
    const postalReply =
      postalRight?.matchingDetail === "companyName"
        ? (replyEmail ?? postalAddress)
        : postalRight && postalAddress;

    const rendered = renderTemplate(
      template.version.subjectTemplate,
      template.version.bodyTemplate,
      {
        "profile.fullName": legalName,
        "profile.email": contactEmail,
        "profile.region": profile.region ?? "",
        "profile.country": countryDisplayName(profile.countryCode),
        "request.type": input.requestType.toLowerCase().replaceAll("_", " "),
        "request.legalBasis": rule.legalBasisText,
        "request.deadlineDate": "",
        "request.reference": reference,
        "broker.name": broker.tradingNames[0] ?? broker.legalName,
        "broker.legalName": broker.legalName,
        "identifiers.list": formatIdentifierList(
          decryptedIdentifiers.map(({ type, value, companyName }) => ({
            type,
            value,
            label:
              companyName && postalRight?.matchingDetail === "companyName"
                ? COMPANY_NAME_IDENTIFIER_LABEL
                : undefined,
          }))
        ),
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
      includedIdentifierIds: decryptedIdentifiers.map((item) => item.id),
      includedIdentifiers: decryptedIdentifiers.map((item) => ({
        type: item.type,
        masked: item.masked,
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
          ...sendingIdentityVariables(sendingIdentity),
          "request.reference": reference,
          "broker.name": broker.tradingNames[0] ?? broker.legalName,
        },
        profileDigest: profileIdentityDigest(profile),
        identifierDigest: sha256Hex(
          selectedIdentifiers
            .map((item) => `${item.id}:${item.valueBi}`)
            .sort()
            .join("|")
        ),
      },
    });
  }

  return { drafts, fairUse };
}

export async function generateRequests(actor: ActorContext, input: unknown) {
  const { drafts, fairUse } = await prepareRequestDrafts(actor, input);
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
