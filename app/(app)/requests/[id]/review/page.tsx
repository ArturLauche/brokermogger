import { germanyPostalRight } from "@/lib/brokers/requirements";
import Link from "next/link";
import { ChevronDownIcon } from "lucide-react";
import { messageUseBlocker } from "@/lib/db/repositories/requestApprovedMessage";
import { extractPlaceholders } from "@/lib/templates/variables";
import { Destination, MessageChanged } from "../delivery";

import { DefinitionList } from "@/components/common/definition-list";
import { ExternalLink } from "@/components/common/external-link";
import { LetterPreview } from "@/components/common/letter-preview";
import { MaskedValue } from "@/components/common/masked-value";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { SubmitButton } from "@/components/common/submit-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireActorOrRedirect } from "@/lib/auth";
import { loadPrivateRequest } from "@/app/_lib/private-request";
import { formatIsoDate } from "@/lib/format/datetime";
import { responseTargetLabel } from "@/lib/jurisdiction/deadlines";
import { can } from "@/lib/permissions/policy";
import { readApprovalEnvelope } from "@/lib/requests/envelope";
import { isAwaitingDraftReview } from "@/lib/requests/actionAvailability";
import { IDENTIFIER_TYPE_LABELS, REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { canTransition } from "@/lib/requests/stateMachine";
import { maskEmail, maskIdentifier } from "@/lib/security/masking";

import { returnToDraftAction } from "../../actions";
import { ReviewApprovalForm } from "./review-form";

export const metadata = { title: "Review this request" };
export const dynamic = "force-dynamic";

export default async function ReviewRequestPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const { id } = await params;
  const { error, saved } = await searchParams;
  const request = await loadPrivateRequest(actor, id);
  const snapshot = request.snapshots[0];
  const legalVersion = request.legalRuleVersion;
  const verification = legalVersion?.verificationRequirements;
  const verificationNote =
    verification &&
    typeof verification === "object" &&
    !Array.isArray(verification) &&
    typeof verification.dataMinimisationNote === "string"
      ? verification.dataMinimisationNote
      : null;
  const envelope = snapshot?.envelopeHash ? readApprovalEnvelope(snapshot) : null;
  const postalReply = envelope?.postalReply;
  const legacyPostal = germanyPostalRight(request.broker) && !postalReply;
  const replyTo = legacyPostal ? undefined : (postalReply?.value ?? envelope?.replyTo);
  const awaitingApproval =
    can(actor, "request:approve", { ownerUserId: request.userId }).allowed &&
    isAwaitingDraftReview(request.status);
  const canEdit =
    can(actor, "request:update", { ownerUserId: request.userId }).allowed &&
    canTransition(request.status, "DRAFT", "USER") &&
    !request.outboundEmails.length &&
    !request.currentSnapshotSubmitted;
  const blocker =
    awaitingApproval && snapshot?.envelopeHash
      ? await messageUseBlocker(actor, id, snapshot.id, "approval")
      : null;
  const canApprove = awaitingApproval && !blocker;
  const identifiers = Array.isArray(request.includedIdentifiers)
    ? request.includedIdentifiers.flatMap((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return [];
        const type =
          typeof item.type === "string" &&
          Object.hasOwn(IDENTIFIER_TYPE_LABELS, item.type)
            ? IDENTIFIER_TYPE_LABELS[item.type as keyof typeof IDENTIFIER_TYPE_LABELS]
            : "Identifier";
        return [{ type, masked: typeof item.masked === "string" ? item.masked : "" }];
      })
    : [];
  const template = request.templateVersion;
  const fields = template
    ? extractPlaceholders([template.subjectTemplate, template.bodyTemplate].join("\n"))
    : [];
  const profileFields = [
    fields.includes("profile.fullName") && "Full name",
    fields.includes("profile.country") && "Country",
    fields.includes("profile.region") && request.profile.region && "Region",
    fields.includes("profile.email") && !postalReply && "Contact email",
  ].filter(Boolean);
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Review this request"
        description={`${request.broker.legalName} · ${REQUEST_TYPE_LABELS[request.requestType]} · ${request.jurisdiction.name}`}
        actions={<StatusBadge kind="request" status={request.status} />}
      />
      {request.followUpCount > 0 ? (
        <p className="text-sm leading-6">
          Follow-up {request.followUpCount} for{" "}
          <Link href={`/requests/${id}`} className="underline underline-offset-2">
            the original request
          </Link>
          . This draft needs its own approval. It does not restart the response clock.
        </p>
      ) : null}
      {blocker ? <MessageChanged reason={blocker} /> : null}
      {saved === "1" ? (
        <Alert role="status" className="border-success/30 bg-success/8">
          <AlertTitle>
            Draft saved. Review the complete message before approving.
          </AlertTitle>
        </Alert>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>This request could not be approved</AlertTitle>
          <AlertDescription>
            {error === "CONFLICT"
              ? "The message or the request status changed while you were reviewing. Reload this page, check the message again, and then approve."
              : error === "CONSENT_REQUIRED" || error === "CONSENT_INVALID"
                ? "Consent for this profile is missing or no longer valid, so the message cannot be approved. Complete consent for the profile first, then come back to this review."
                : error === "LEGAL_RULE_UNAVAILABLE"
                  ? "The legal rule for this message changed or is no longer available. Go back to the draft and create a new version before reviewing again."
                  : "This message was not approved. Reload the page and check the current status and message before trying again. If it keeps failing, pass the error code below to the instance operator."}{" "}
            Error code: <code>{error}</code>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="grid min-w-0 items-start gap-6 @4xl:grid-cols-[minmax(0,1fr)_minmax(19rem,31%)] @5xl:gap-9">
        <div className="min-w-0 space-y-5">
          <section
            aria-labelledby="request-summary"
            className="space-y-4 rounded-lg border bg-card p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-1">
              <h2 id="request-summary" className="font-semibold tracking-tight">
                Message summary
              </h2>
              {snapshot ? (
                <p className="font-mono text-xs text-muted-foreground">
                  Version {snapshot.version}
                </p>
              ) : null}
            </div>
            <Destination
              channel={envelope?.channel ?? request.channel}
              address={envelope?.destination ?? request.destinationValue}
            />
            <DefinitionList
              layout="inline"
              items={[
                {
                  term: "Profile",
                  description: (
                    <span>
                      {request.profile.displayName} ·{" "}
                      <StatusBadge
                        kind="consent"
                        status={request.profile.consentStatus}
                      />
                    </span>
                  ),
                },
                {
                  term: "Template profile fields",
                  description:
                    profileFields.join(", ") || "Check the exact message below",
                },
                {
                  term: "Selected matching details",
                  description: identifiers.length ? (
                    <ul className="space-y-1">
                      {identifiers.map((item, index) => (
                        <li key={index} className="flex flex-wrap items-baseline gap-x-2">
                          <span>{item.type}</span>
                          <span className="font-mono text-sm text-muted-foreground">
                            {item.masked}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    "No matching details recorded"
                  ),
                },
                {
                  term:
                    postalReply || legacyPostal
                      ? "Letter reply contact"
                      : "Reply address",
                  description: replyTo ? (
                    <MaskedValue
                      maskedValue={
                        postalReply
                          ? maskIdentifier(postalReply.type, replyTo)
                          : maskEmail(replyTo)
                      }
                      value={replyTo}
                      label={postalReply ? "letter reply contact" : "reply address"}
                    />
                  ) : legacyPostal ? (
                    "Check the exact letter for reply instructions"
                  ) : (
                    "Not recorded on this message"
                  ),
                },
                {
                  term: responseTargetLabel(request.deadlineIsEstimate),
                  description: request.deadlineOn
                    ? formatIsoDate(request.deadlineOn)
                    : "Calculated after submission or confirmed receipt",
                },
              ]}
            />
          </section>
          <section aria-labelledby="message-text" className="space-y-2">
            <h2
              id="message-text"
              className="font-heading text-base font-semibold tracking-[-0.01em]"
            >
              Exact message
            </h2>
            {snapshot ? (
              <LetterPreview
                subject={snapshot.subject}
                body={snapshot.body}
                locale={snapshot.locale}
                label="Reveal the exact message (contains personal data)"
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                There is no saved message text for this draft yet. Go back to the draft
                and save a new version.
              </p>
            )}
          </section>
          <p className="text-sm leading-relaxed text-muted-foreground">
            The summary shows the template fields and your selections. Check the saved
            subject and body for edits or extra personal details.
          </p>
          <details className="group border-t">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm font-medium transition-colors hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
              <span>
                Legal basis, limits and checks
                {legalVersion ? (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    Rule v{legalVersion.version} ·{" "}
                    {formatIsoDate(legalVersion.lastReviewedAt)}
                  </span>
                ) : null}
              </span>
              <ChevronDownIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground group-open:rotate-180"
              />
            </summary>
            <div className="pb-4">
              <div className="max-w-prose space-y-3.5 text-sm leading-6 [overflow-wrap:anywhere]">
                <p>{request.legalBasisText}</p>
                {legalVersion ? (
                  <>
                    <p>
                      <strong>Applicability and limits.</strong> {legalVersion.riskNotes}
                    </p>
                    {verificationNote ? (
                      <p>
                        <strong>Identity verification.</strong> {verificationNote}
                      </p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">
                      <ExternalLink href={legalVersion.sourceUrl}>
                        {legalVersion.sourceTitle}
                      </ExternalLink>
                      {" · "}Version {legalVersion.version}, reviewed{" "}
                      {formatIsoDate(legalVersion.lastReviewedAt)}. Confidence:{" "}
                      {legalVersion.confidence.toLowerCase()}.
                      {legalVersion.requiresLegalReview
                        ? " Legal review is still required."
                        : ""}
                    </p>
                  </>
                ) : (
                  <p className="text-muted-foreground">
                    This older message is not linked to a current legal rule. Create a new
                    draft from the current catalogue before approving anything new.
                  </p>
                )}
              </div>
            </div>
          </details>
        </div>
        <div className="min-w-0 space-y-4 rounded-lg border bg-card p-4 sm:p-5">
          {canApprove &&
          request.manualReviewRequired &&
          request.manualReviewReasons.length ? (
            <Alert className="border-warning/35 bg-warning/5">
              <AlertTitle className="text-warning">Check before approval</AlertTitle>
              <AlertDescription>
                <p className="text-foreground/90">
                  Nothing has been sent. Review these points before continuing.
                </p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-foreground/90">
                  {request.manualReviewReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
          {canApprove && snapshot?.envelopeHash ? (
            <section aria-labelledby="approve-title" className="space-y-3">
              <h2
                id="approve-title"
                className="font-heading text-base font-semibold tracking-[-0.01em]"
              >
                Approve this message
              </h2>
              <ReviewApprovalForm
                key={snapshot.envelopeHash}
                requestId={request.id}
                envelopeHash={snapshot.envelopeHash}
                manual={request.channel !== "EMAIL"}
              />
            </section>
          ) : blocker ? null : (
            <p className="text-sm leading-6 text-muted-foreground">
              {canApprove
                ? "This message cannot be approved as it stands because some approval details are missing. Create a new draft and review that instead."
                : "This request is not waiting for your approval, so it cannot be approved from here. Open the request page to see its history and the next steps available."}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 border-t pt-3">
            {canEdit ? (
              <form action={returnToDraftAction}>
                <input type="hidden" name="requestId" value={request.id} />
                <SubmitButton variant="outline" pendingText="Opening draft…">
                  Back to draft
                </SubmitButton>
              </form>
            ) : null}
            <Link
              href={`/requests/${id}`}
              className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground md:min-h-9"
            >
              Return to request
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
