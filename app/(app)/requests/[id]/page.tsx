import Link from "next/link";
import { notFound } from "next/navigation";

import { ConfirmSubmitButton } from "@/components/common/confirm-submit-button";
import { DefinitionList } from "@/components/common/definition-list";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import {
  manualSubmissionRecordedText,
  requestStatusGuidance,
} from "@/lib/requests/statusGuidance";
import { Timeline } from "@/components/common/timeline";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { LetterPreview } from "@/components/common/letter-preview";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requireActorOrRedirect } from "@/lib/auth";
import { isAppError } from "@/lib/core/errors";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import {
  getRequestAccessSummary,
  listRequestEvents,
  listRequestSubmissions,
} from "@/lib/db/repositories/requestHistory";
import { ListNavigation } from "@/components/common/list-navigation";
import { ListResultSummary } from "@/components/common/list-result-summary";
import { readListResult } from "@/app/_lib/list-result";
import { ListInputErrorPage } from "@/components/common/list-input-error";
import { dateInTimeZone, formatIsoDate } from "@/lib/format/datetime";
import { responseTargetLabel } from "@/lib/jurisdiction/deadlines";
import { getRequestReceiptContext } from "@/lib/db/repositories/requestReceipt";
import { getDateFormatter } from "@/app/_lib/datetime";
import { can } from "@/lib/permissions/policy";
import {
  canOfferFollowUp,
  hasCurrentManualApproval,
  isAwaitingDraftReview,
} from "@/lib/requests/actionAvailability";
import { canTransition } from "@/lib/requests/stateMachine";
import { ReceiptForm, ReconciliationForm, VerificationForm } from "./manual-forms";
import { getRequestWork } from "@/lib/db/repositories/requestWork";
import { BackgroundRefresh } from "@/components/common/background-refresh";
import { SubmitButton } from "@/components/common/submit-button";
import { REQUEST_CHANNEL_LABELS } from "@/lib/requests/labels";
import { RESPONSE_LABELS } from "@/lib/responses/labels";
import { canPrepareEscalation } from "@/lib/requests/escalationEligibility";
import { getSetting } from "@/lib/config/runtimeSettings";

import {
  closeRequestAction,
  markCompletedAction,
  prepareFollowUpAction,
  prepareEscalationAction,
  returnToDraftAction,
} from "../actions";

export const dynamic = "force-dynamic";

/** Plain titles for timeline entries; the stored detail text stays underneath. */
const EVENT_TITLES: Record<string, string> = {
  CREATED: "Request created",
  STATUS_CHANGE: "Status changed",
  APPROVAL: "Message approved by you",
  MANUAL_REVIEW: "Safety check",
  EMAIL_QUEUED: "Email queued for sending",
  // Dispatch events are stored for real, sandbox and mock providers alike,
  // so the heading only says a dispatch was recorded; the detail text and
  // timeline evidence below say which provider was involved.
  EMAIL_SENT: "Email dispatch recorded",
  EMAIL_DELIVERED: "Delivery reported",
  EMAIL_FAILED: "Delivery problem reported",
  RESPONSE_RECEIVED: "Reply recorded",
  EVIDENCE_ADDED: "Evidence added",
  NOTE: "Note added",
  CORRECTION: "Correction recorded",
  SYSTEM: "System update",
};

function eventTitle(type: string): string {
  return (
    EVENT_TITLES[type] ??
    type
      .toLowerCase()
      .replaceAll("_", " ")
      .replace(/^./, (first) => first.toUpperCase())
  );
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: `Request ${(await params).id.slice(0, 8)}` };
}

export default async function RequestDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    error?: string;
    saved?: string;
    historyCursor?: string;
    submissionCursor?: string;
  }>;
}) {
  const actor = await requireActorOrRedirect();
  const { formatStamp, timeZone } = await getDateFormatter();
  const { id } = await params;
  const { error, saved, historyCursor, submissionCursor } = await searchParams;

  const accessError = (caught: unknown): never => {
    if (
      isAppError(caught) &&
      ["NOT_FOUND", "FORBIDDEN", "VALIDATION_FAILED"].includes(caught.code)
    )
      notFound();
    throw caught;
  };
  const access = await getRequestAccessSummary(actor, id).catch(accessError);
  if (access.emergencyRead)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title={access.request.broker.legalName}
          description="Audited emergency support view"
          actions={<StatusBadge kind="request" status={access.request.status} />}
        />
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
          This view contains operational state and public catalogue information. Personal
          fields, messages, correspondence, file downloads and account actions require the
          account holder.
        </p>
        <DefinitionList
          items={[
            { term: "Request", description: access.request.id },
            {
              term: "Type",
              description: access.request.requestType.toLowerCase().replaceAll("_", " "),
            },
            { term: "Jurisdiction", description: access.request.jurisdiction.name },
            {
              term: "Channel",
              description: access.request.channel.toLowerCase().replaceAll("_", " "),
            },
            { term: "Created", description: formatStamp(access.request.createdAt) },
            {
              term: "Last updated",
              description: formatStamp(access.request.updatedAt),
            },
          ]}
        />
      </div>
    );
  const request = await getOwnedRequest(actor, id).catch(accessError);

  const historyResult = await readListResult(
    Promise.all([
      listRequestEvents(actor, request.id, { cursor: historyCursor }),
      listRequestSubmissions(actor, request.id, { cursor: submissionCursor }),
    ])
  );
  if (!historyResult.ok)
    return (
      <ListInputErrorPage
        title={request.broker.legalName}
        path={`/requests/${request.id}`}
      />
    );
  const [history, submissions] = historyResult.value;

  const canManage = can(actor, "request:update", { ownerUserId: request.userId }).allowed;
  const receipt =
    canManage && request.sentAt
      ? await getRequestReceiptContext(actor, request.id)
      : null;
  const work = await getRequestWork(actor, request.id);
  const followUpLimit = await getSetting("followUpMaxAttempts");
  const followUpFailed =
    canManage &&
    request.status === "FOLLOW_UP_SCHEDULED" &&
    (!work.followUp ||
      work.followUp.invalidPayload ||
      ["FAILED", "CANCELLED", "COMPLETED"].includes(work.followUp.status));
  const sendFailed =
    canManage &&
    request.status === "APPROVED" &&
    (!work.send || ["FAILED", "CANCELLED", "COMPLETED"].includes(work.send.status));
  const snapshot = request.snapshots[0];
  const canReview = canManage && isAwaitingDraftReview(request.status);
  const canClose = canManage && canTransition(request.status, "CLOSED", "USER");
  const canComplete =
    canManage &&
    Boolean(request.sentAt) &&
    canTransition(request.status, "COMPLETED", "USER");
  const canFollowUp =
    canManage &&
    canOfferFollowUp(request, followUpLimit, request.outboundEmails.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={request.broker.legalName}
        description={`${request.requestType.toLowerCase().replaceAll("_", " ")} · ${request.jurisdiction.name}`}
        actions={<StatusBadge kind="request" status={request.status} />}
      />
      <p className="max-w-prose text-sm leading-6 text-muted-foreground">
        {requestStatusGuidance({
          status: request.status,
          isDemoBroker: request.broker.isDemoData,
          deadlineBasis: request.deadlineBasis,
          manualSubmissionCount: submissions.total,
          hasConfirmedResponse: request.responses.some(
            (response) => response.confirmedAt !== null
          ),
          sentAt: Boolean(request.sentAt),
          followUpCount: request.followUpCount,
        })}
      </p>
      {(request.status === "APPROVED" && !sendFailed) ||
      (request.status === "FOLLOW_UP_SCHEDULED" && !followUpFailed) ? (
        <BackgroundRefresh
          working
          message="This page checks for updates while work is queued."
        />
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>That action could not be completed</AlertTitle>
          <AlertDescription>
            {error === "CONFLICT"
              ? "The request changed in the meantime (for example, a new status or message). Reload this page, check the current status, and try again."
              : error === "CONSENT_REQUIRED" || error === "CONSENT_INVALID"
                ? "Consent for this profile is missing or no longer valid. Complete consent for the profile first, then try again."
                : error === "LEGAL_RULE_UNAVAILABLE"
                  ? "The legal rule for this request is no longer available. Create a fresh draft from the current catalogue before continuing."
                  : "Reload this page and check the request history before trying again — do not assume that nothing happened. If it keeps failing, pass the error code below to the instance operator."}{" "}
            Error code: <code>{error}</code>
          </AlertDescription>
        </Alert>
      ) : null}
      {["submission", "reconciliation", "verification", "receipt"].includes(
        saved ?? ""
      ) ? (
        <p role="status" className="text-sm">
          {saved === "submission"
            ? manualSubmissionRecordedText(request.broker.isDemoData)
            : saved === "reconciliation"
              ? "Delivery outcome recorded."
              : saved === "verification"
                ? "Verification decision recorded."
                : "Receipt date recorded."}{" "}
          <span className="text-muted-foreground">
            See the timeline below for the full entry.
          </span>
        </p>
      ) : null}
      {canManage && request.status === "FOLLOW_UP_SCHEDULED" ? (
        <section className="space-y-3 border-y py-5" aria-labelledby="follow-up-state">
          <h2 id="follow-up-state" className="text-lg font-semibold">
            {followUpFailed
              ? "The follow-up could not be prepared"
              : work.followUp?.kind === "FINAL_REMINDER"
                ? "Final reminder being prepared"
                : "Follow-up being prepared"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {followUpFailed
              ? work.followUp?.invalidPayload
                ? "The saved follow-up is damaged and cannot be used. Prepare a new one to replace it — you will need to review and approve the new draft before it is sent."
                : "Preparing the follow-up did not finish. Try again, or close the request if you no longer need it."
              : `A follow-up draft will be prepared ${request.nextFollowUpAt ? formatStamp(request.nextFollowUpAt) : "shortly"}. You will need to review and approve it before it is sent.`}
          </p>
          {followUpFailed && work.followUp?.invalidPayload ? (
            <div className="flex flex-wrap gap-3">
              <form action={prepareFollowUpAction}>
                <input type="hidden" name="requestId" value={request.id} />
                <input type="hidden" name="kind" value="FOLLOW_UP" />
                <SubmitButton pendingText="Scheduling…">Prepare follow-up</SubmitButton>
              </form>
              {work.hasSubmittedFollowUp ? (
                <form action={prepareFollowUpAction}>
                  <input type="hidden" name="requestId" value={request.id} />
                  <input type="hidden" name="kind" value="FINAL_REMINDER" />
                  <SubmitButton variant="outline" pendingText="Scheduling…">
                    Prepare final reminder
                  </SubmitButton>
                </form>
              ) : null}
            </div>
          ) : followUpFailed ? (
            <form action={prepareFollowUpAction}>
              <input type="hidden" name="requestId" value={request.id} />
              <SubmitButton pendingText="Scheduling…">Retry preparation</SubmitButton>
            </form>
          ) : null}
        </section>
      ) : null}
      {sendFailed ||
      (request.status === "NEEDS_USER_ACTION" &&
        !request.approvedSnapshotId &&
        !request.outboundEmails.length) ? (
        <section className="space-y-3 border-y py-5" aria-labelledby="send-held">
          <h2 id="send-held" className="text-lg font-semibold">
            Sending stopped
          </h2>
          <p className="text-sm text-muted-foreground">
            Check the newest timeline entry below for the reason. Fix your profile or the
            broker details if needed, then create a fresh draft and approve it again. Or
            close this request.
          </p>
        </section>
      ) : null}
      {canManage &&
      hasCurrentManualApproval(request, snapshot, request.currentSnapshotSubmitted) ? (
        <section className="space-y-3 border-y py-5" aria-labelledby="manual-next-step">
          <h2 id="manual-next-step" className="text-lg font-semibold">
            Ready for you to submit
          </h2>
          <p className="text-sm text-muted-foreground">
            You approved this message. Nothing has been submitted yet. Follow the broker’s
            steps and record your submission.
          </p>
          <Button asChild>
            <Link href={`/requests/${request.id}/submit`}>Submit manually</Link>
          </Button>
        </section>
      ) : null}
      {request.outboundEmails.map((attempt) => (
        <section
          key={attempt.id}
          className="space-y-4 border-y py-5"
          aria-labelledby={`uncertain-${attempt.id}`}
        >
          <h2 id={`uncertain-${attempt.id}`} className="text-lg font-semibold">
            We do not know yet whether this email was accepted
          </h2>
          <p className="text-sm">
            Sending started{" "}
            {attempt.dispatchStartedAt
              ? formatStamp(attempt.dispatchStartedAt)
              : "at an unknown time"}
            .{" "}
            {attempt.dispatchState === "RECONCILIATION_REQUIRED"
              ? "Automatic sending is paused until the outcome is clear."
              : "The provider has not confirmed acceptance. A retry that is already queued would reuse the same approved message."}
          </p>
          {work.send?.status === "RUNNING" &&
          work.send.lockExpiresAt &&
          work.send.lockExpiresAt > new Date() ? (
            <p className="text-sm text-muted-foreground">
              Sending is still in progress. Wait for it to finish before recording what
              the provider did.
            </p>
          ) : (
            <ReconciliationForm requestId={request.id} outboundEmailId={attempt.id} />
          )}
        </section>
      ))}
      {canManage && request.status === "BROKER_REQUESTED_VERIFICATION" ? (
        <section className="space-y-4 border-y py-5" aria-labelledby="verification-step">
          <h2 id="verification-step" className="text-lg font-semibold">
            The broker requested verification
          </h2>
          <VerificationForm requestId={request.id} />
        </section>
      ) : null}
      <section className="space-y-4 rounded-lg border border-border bg-card p-5">
        <DefinitionList
          layout="inline"
          items={[
            { term: "Profile", description: request.profile.displayName },
            {
              term: "How this is sent",
              description: REQUEST_CHANNEL_LABELS[request.channel],
            },
            {
              term: "Destination",
              description: request.destinationValue ?? "Not recorded",
            },
            {
              term: responseTargetLabel(request.deadlineIsEstimate),
              description: request.deadlineOn
                ? formatIsoDate(request.deadlineOn)
                : request.sentAt
                  ? "No fixed date recorded"
                  : "After you submit the request or record that the broker received it",
            },
            { term: "Legal basis", description: request.legalBasisText },
            {
              term: "Reference",
              description: request.externalReference ? (
                <code className="font-mono text-xs">{request.externalReference}</code>
              ) : (
                "—"
              ),
            },
          ]}
        />
        {request.deadlineNote ? (
          <p className="max-w-prose border-t border-border/80 pt-3 text-xs leading-5 text-muted-foreground">
            {request.deadlineNote}
          </p>
        ) : null}
      </section>
      {receipt ? (
        <details>
          <summary className="w-fit cursor-pointer py-2 text-sm font-medium">
            {request.deadlineBasis === "RECORDED_RECEIPT"
              ? "Correct original receipt date"
              : "Record original receipt date"}
          </summary>
          <ReceiptForm
            key={`${request.deadlineBasis ?? ""}:${request.deadlineAnchorOn?.toISOString() ?? ""}`}
            initial={{
              requestId: request.id,
              receivedOn:
                request.deadlineBasis === "RECORDED_RECEIPT" && request.deadlineAnchorOn
                  ? formatIsoDate(request.deadlineAnchorOn)
                  : "",
              previousAnchorOn: request.deadlineAnchorOn
                ? formatIsoDate(request.deadlineAnchorOn)
                : "",
              previousBasis: request.deadlineBasis ?? "",
              confirmationAccepted: "",
            }}
            submittedOn={receipt.submittedOn}
            today={dateInTimeZone(new Date(), timeZone)}
            timeZone={timeZone}
          />
        </details>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link href={`/brokers/${request.brokerId}`}>Broker instructions</Link>
        </Button>
        {canManage &&
        snapshot &&
        !request.outboundEmails.length &&
        !request.currentSnapshotSubmitted &&
        (request.status === "DRAFT" || canTransition(request.status, "DRAFT", "USER")) ? (
          request.status === "APPROVED" ? (
            <form action={returnToDraftAction}>
              <input name="requestId" type="hidden" value={request.id} />
              <Button variant="outline">Withdraw approval and edit</Button>
            </form>
          ) : (
            <Button asChild variant="outline">
              <Link href={`/requests/${request.id}/edit`}>Edit draft</Link>
            </Button>
          )
        ) : null}
        {canReview ? (
          <Button asChild>
            <Link href={`/requests/${request.id}/review`}>Review</Link>
          </Button>
        ) : null}
        {canFollowUp ? (
          <form
            id="prepare-follow-up"
            className="scroll-mt-20"
            action={prepareFollowUpAction}
          >
            <input type="hidden" name="requestId" value={request.id} />
            <SubmitButton variant="outline" pendingText="Scheduling…">
              Prepare follow-up
            </SubmitButton>
          </form>
        ) : null}
        {canFollowUp && work.hasSubmittedFollowUp ? (
          <form action={prepareFollowUpAction}>
            <input type="hidden" name="requestId" value={request.id} />
            <input type="hidden" name="kind" value="FINAL_REMINDER" />
            <SubmitButton variant="outline" pendingText="Scheduling…">
              Prepare final reminder
            </SubmitButton>
          </form>
        ) : null}
        {canComplete ? (
          <ConfirmSubmitButton
            action={markCompletedAction}
            hidden={{ requestId: request.id }}
            label="Mark completed"
            title="Confirm reported completion"
            description="Use this when you verified completion outside the recorded correspondence."
            consequences={[
              "This records your confirmation and cancels queued sends and follow-ups. It does not guarantee removal or recall an accepted email.",
            ]}
          />
        ) : null}
        {canManage && canPrepareEscalation(request) ? (
          request.status === "ESCALATION_RECOMMENDED" ? (
            <Button asChild variant="outline">
              <Link href={`/requests/${request.id}/escalation`}>
                Review escalation summary
              </Link>
            </Button>
          ) : (
            <form action={prepareEscalationAction}>
              <input type="hidden" name="requestId" value={request.id} />
              <SubmitButton variant="outline" pendingText="Preparing…">
                Prepare escalation summary
              </SubmitButton>
            </form>
          )
        ) : null}
        {canClose ? (
          <ConfirmSubmitButton
            action={closeRequestAction}
            hidden={{ requestId: request.id }}
            label="Close"
            title="Close this request"
            description="Closed requests stay in the account until the retention period ends. You can still read the history."
            consequences={[
              "Queued sends and follow-ups will be cancelled. A send already started may still be delivered; accepted email cannot be recalled.",
            ]}
            destructive
          />
        ) : null}
        {canManage ? (
          <Button asChild variant="outline">
            <Link href={`/evidence?requestId=${request.id}`}>Upload evidence</Link>
          </Button>
        ) : null}
      </div>
      {canManage &&
      request.sentAt &&
      request.followUpCount >= followUpLimit &&
      canTransition(request.status, "FOLLOW_UP_SCHEDULED", "USER") ? (
        <p className="text-sm text-muted-foreground">
          This request has reached the instance’s limit of {followUpLimit} prepared
          reminders. This is an operational limit. Review the correspondence and
          escalation guidance, or close the request when appropriate.
        </p>
      ) : null}
      <Tabs defaultValue={submissionCursor ? "evidence" : "timeline"}>
        <TabsList aria-label="Request details">
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="snapshot">Message text</TabsTrigger>
          <TabsTrigger value="evidence">Evidence</TabsTrigger>
          <TabsTrigger value="responses">Broker responses</TabsTrigger>
        </TabsList>
        <TabsContent value="timeline">
          <section aria-labelledby="timeline-heading" className="space-y-4 border-t pt-6">
            <h2 id="timeline-heading" className="text-lg font-semibold">
              Timeline
            </h2>
            <ListResultSummary
              shown={history.items.length}
              total={history.total}
              noun="event"
            />
            <Timeline
              label="Request history"
              events={history.items.map((event) => ({
                id: event.id,
                title: eventTitle(event.type),
                timestamp: formatStamp(event.createdAt),
                dateTime: event.createdAt.toISOString(),
                actor:
                  event.actorType === "USER"
                    ? "You"
                    : event.actorType === "ADMIN"
                      ? "Instance operator"
                      : event.actorType === "BROKER"
                        ? "Broker"
                        : "System",
                detail: event.message,
              }))}
            />
            <ListNavigation
              path={`/requests/${request.id}`}
              filters={{ submissionCursor }}
              cursor={historyCursor}
              cursorName="historyCursor"
              nextCursor={history.nextCursor}
              label="Request history"
            />
          </section>
        </TabsContent>
        <TabsContent value="snapshot">
          {snapshot ? (
            <LetterPreview subject={snapshot.subject} body={snapshot.body} />
          ) : (
            <p className="py-4 text-sm text-muted-foreground">
              No message text saved yet. A saved version appears here once you prepare or
              edit a draft.
            </p>
          )}
        </TabsContent>
        <TabsContent value="evidence">
          {submissions.total ? (
            <section className="mb-6 space-y-3">
              <h2 className="text-lg font-semibold">Manual submissions</h2>
              <ul className="space-y-2 text-sm">
                {submissions.items.map((submission) => (
                  <li key={submission.id}>
                    Submitted {formatIsoDate(submission.submittedOn)}
                    {submission.receivedOn
                      ? ` · Receipt ${formatIsoDate(submission.receivedOn)}`
                      : " · Receipt date unknown"}
                    {submission.evidenceFileId ? (
                      <>
                        {" "}
                        ·{" "}
                        <a
                          className="underline"
                          href={`/api/evidence/${submission.evidenceFileId}/download`}
                        >
                          View receipt
                        </a>
                      </>
                    ) : null}
                    {submission.unavailableEvidence
                      ? " · Receipt file expired or removed"
                      : null}
                  </li>
                ))}
              </ul>
              <ListResultSummary
                shown={submissions.items.length}
                total={submissions.total}
                noun="submission"
              />
              <ListNavigation
                path={`/requests/${request.id}`}
                filters={{ historyCursor }}
                cursor={submissionCursor}
                cursorName="submissionCursor"
                nextCursor={submissions.nextCursor}
                label="Manual submissions"
              />
              <p className="text-sm text-muted-foreground">
                Dates recorded by the account holder.
              </p>
            </section>
          ) : null}
          <p className="text-sm text-muted-foreground">
            Files for this request are listed under{" "}
            <Link className="underline" href={`/evidence?requestId=${request.id}`}>
              Evidence
            </Link>
            .
          </p>
        </TabsContent>
        <TabsContent value="responses">
          <section className="space-y-4" aria-labelledby="request-replies">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="request-replies" className="text-lg font-semibold">
                Broker replies
              </h2>
              {canManage ? (
                <Button asChild>
                  <Link href={`/requests/${request.id}/responses/new`}>
                    Record a reply
                  </Link>
                </Button>
              ) : null}
            </div>
            {request.responses.length ? (
              <ul className="divide-y">
                {request.responses.map((response) => (
                  <li
                    key={response.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div>
                      <p className="text-sm">
                        {response.confirmedAt
                          ? RESPONSE_LABELS[response.classification]
                          : "Awaiting your review"}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {response.receivedOn
                          ? formatIsoDate(response.receivedOn)
                          : formatStamp(response.receivedAt)}
                      </p>
                    </div>
                    <Link
                      className="text-sm underline"
                      href={`/responses/${response.id}`}
                    >
                      Review reply
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                No replies recorded. Paste a broker response or attach evidence, then
                confirm its meaning. Received email also needs your confirmation before
                changing this request.
              </p>
            )}
            {request.responsesTruncated ? (
              <p className="text-sm">
                Showing the latest {request.responses.length} of{" "}
                {request._count.responses} replies.{" "}
                <Link href="/responses" className="underline">
                  Browse all correspondence
                </Link>
                .
              </p>
            ) : null}
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}
