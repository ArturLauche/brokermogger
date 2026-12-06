import Link from "next/link";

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
import { canTransition } from "@/lib/requests/stateMachine";
import { maskEmail } from "@/lib/security/masking";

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
  const canApprove =
    can(actor, "request:approve", { ownerUserId: request.userId }).allowed &&
    isAwaitingDraftReview(request.status);
  const canEdit =
    can(actor, "request:update", { ownerUserId: request.userId }).allowed &&
    canTransition(request.status, "DRAFT", "USER") &&
    !request.outboundEmails.length &&
    !request.currentSnapshotSubmitted;
  const identifiers = Array.isArray(request.includedIdentifiers)
    ? (request.includedIdentifiers as { type?: string; masked?: string }[])
        .map((item) => item.masked ?? item.type ?? "")
        .filter(Boolean)
        .join(", ")
    : "—";

  return (
    <div className="flex w-full max-w-4xl min-w-0 flex-col gap-6">
      <PageHeader
        title="Review this request"
        description={
          canApprove
            ? "Check the destination, matching details, and exact message before approving."
            : "View the recorded message and its current status. Any new message needs a fresh draft and approval."
        }
        actions={<StatusBadge kind="request" status={request.status} />}
      />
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
              ? "The message or request state changed. Reload before approving."
              : error === "CONSENT_REQUIRED" || error === "CONSENT_INVALID"
                ? "Consent is no longer valid for this profile."
                : error === "LEGAL_RULE_UNAVAILABLE"
                  ? "The legal rule changed or is no longer available. Return to the draft and regenerate it before reviewing again."
                  : "Check the request and try again."}{" "}
            Error code: <code>{error}</code>
          </AlertDescription>
        </Alert>
      ) : null}
      {canApprove &&
      request.manualReviewRequired &&
      request.manualReviewReasons.length ? (
        <Alert className="border-warning/35 bg-warning/5">
          <AlertTitle className="text-warning">Manual review required</AlertTitle>
          <AlertDescription>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-foreground/90">
              {request.manualReviewReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
            <p className="mt-2 text-muted-foreground">
              Check these points before confirming the message.
            </p>
          </AlertDescription>
        </Alert>
      ) : null}
      <section
        aria-labelledby="request-summary"
        className="space-y-4 rounded-lg border border-border bg-card p-5"
      >
        <h2
          id="request-summary"
          className="font-heading text-base font-semibold tracking-[-0.01em]"
        >
          Message summary
        </h2>
        <DefinitionList
          layout="inline"
          items={[
            { term: "Profile", description: request.profile.displayName },
            { term: "Broker", description: request.broker.legalName },
            { term: "Jurisdiction", description: request.jurisdiction.name },
            {
              term: "Request type",
              description: request.requestType.toLowerCase().replaceAll("_", " "),
            },
            { term: "Data included", description: identifiers || "—" },
            {
              term: "Destination",
              description:
                envelope?.destination ??
                request.destinationValue ??
                "No verified destination",
            },
            {
              term: "Channel",
              description: (envelope?.channel ?? request.channel)
                .toLowerCase()
                .replaceAll("_", " "),
            },
            {
              term: "Reply address",
              description: envelope?.replyTo ? (
                <MaskedValue
                  maskedValue={maskEmail(envelope.replyTo)}
                  value={envelope.replyTo}
                  label="reply address"
                />
              ) : (
                "Requires a new snapshot"
              ),
            },
            {
              term: responseTargetLabel(request.deadlineIsEstimate),
              description: request.deadlineOn
                ? formatIsoDate(request.deadlineOn)
                : "Set after submission or receipt is recorded",
            },
          ]}
        />
        <details
          open={canApprove}
          className="group rounded-md border border-border bg-background/60"
        >
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-sm font-medium transition-colors hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
            <span>Legal basis and review requirements</span>
            <span
              aria-hidden="true"
              className="text-xs text-muted-foreground transition-transform duration-150 group-open:rotate-180"
            >
              ▾
            </span>
          </summary>
          <div className="border-t border-border px-4 py-4">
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
                  This historical message has no linked legal version. Regenerate a draft
                  using the current catalogue before approving a new message.
                </p>
              )}
            </div>
          </div>
        </details>
      </section>
      <section aria-labelledby="message-text" className="space-y-3">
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
            label="Reveal the exact message (contains personal data)"
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            No message has been rendered yet.
          </p>
        )}
      </section>
      {canApprove && snapshot?.envelopeHash ? (
        <section
          aria-labelledby="approve-title"
          className="space-y-4 rounded-lg border border-foreground/20 bg-card p-5"
        >
          <h2
            id="approve-title"
            className="font-heading text-base font-semibold tracking-[-0.01em]"
          >
            Approve this message
          </h2>
          <ReviewApprovalForm
            requestId={request.id}
            envelopeHash={snapshot.envelopeHash}
            manual={request.channel !== "EMAIL"}
          />
        </section>
      ) : (
        <p className="rounded-lg border border-border bg-card p-4 text-sm leading-6 text-muted-foreground">
          {canApprove
            ? "This message has no complete approval envelope. Regenerate a draft before approving."
            : "This request is not awaiting approval. Open its history to see submissions, replies, and available next actions."}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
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
  );
}
