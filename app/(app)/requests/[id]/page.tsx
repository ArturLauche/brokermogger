import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { BellIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ConfirmSubmitButton } from "@/components/common/confirm-submit-button";
import { DefinitionList } from "@/components/common/definition-list";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { manualSubmissionRecordedText } from "@/lib/requests/statusGuidance";
import { Timeline } from "@/components/common/timeline";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { LetterPreview } from "@/components/common/letter-preview";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requireActorOrRedirect } from "@/lib/auth";
import { isAppError } from "@/lib/core/errors";
import { listRequestFindings } from "@/lib/db/repositories/accessFindings";
import { FINDING_LABELS } from "@/lib/responses/findings";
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
import { isRecheckReminderApplicable } from "@/lib/requests/reminders";
import { addCalendarDays } from "@/lib/format/calendar";
import { NextStep } from "./next-step";
import { PersonalReminder } from "./personal-reminder";
import { canTransition } from "@/lib/requests/stateMachine";
import { ReceiptForm, ReconciliationForm, VerificationForm } from "./manual-forms";
import { readRequestWithWork } from "@/lib/db/repositories/requestWork";
import { SubmitButton } from "@/components/common/submit-button";
import { REQUEST_CHANNEL_LABELS } from "@/lib/requests/labels";
import { RESPONSE_LABELS } from "@/lib/responses/labels";
import { canPrepareEscalation } from "@/lib/requests/escalationEligibility";
import { getSetting } from "@/lib/config/runtimeSettings";

import {
  closeRequestAction,
  markCompletedAction,
  prepareEscalationAction,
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
              description: REQUEST_TYPE_LABELS[access.request.requestType],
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
  const {
    work,
    detail: { request, historyResult },
  } = await readRequestWithWork(actor, id, async () => {
    const request = await getOwnedRequest(actor, id);

    const historyResult = await readListResult(
      Promise.all([
        listRequestEvents(actor, request.id, { cursor: historyCursor }),
        listRequestSubmissions(actor, request.id, { cursor: submissionCursor }),
        request.requestType === "ACCESS" && request._count.responses
          ? listRequestFindings(actor, request.id)
          : [],
      ])
    );
    return { request, historyResult };
  }).catch(accessError);
  if (!historyResult.ok)
    return (
      <ListInputErrorPage
        title={request.broker.legalName}
        path={`/requests/${request.id}`}
      />
    );
  const [history, submissions, findings] = historyResult.value;

  const canManage = can(actor, "request:update", { ownerUserId: request.userId }).allowed;
  const receipt =
    canManage && request.sentAt
      ? await getRequestReceiptContext(actor, request.id)
      : null;
  const followUpLimit = await getSetting("followUpMaxAttempts");
  const snapshot = request.snapshots[0];
  const today = dateInTimeZone(new Date(), timeZone);
  const reminder = work.reminder;
  const showReminder =
    canManage &&
    work.hasConsent &&
    !work.pendingReply &&
    request.sentAt &&
    request.currentSnapshotId &&
    isRecheckReminderApplicable(request.status);
  const canClose = canManage && canTransition(request.status, "CLOSED", "USER");
  const canComplete =
    canManage &&
    Boolean(request.sentAt) &&
    canTransition(request.status, "COMPLETED", "USER");
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        breadcrumb={
          <Link href="/requests" className="hover:underline">
            All requests
          </Link>
        }
        title={request.broker.legalName}
        description={`${REQUEST_TYPE_LABELS[request.requestType]} · ${request.jurisdiction.name}`}
        actions={<StatusBadge kind="request" status={request.status} />}
      />
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>That action could not be completed</AlertTitle>
          <AlertDescription>
            {error === "CONFLICT"
              ? "The request changed in the meantime (for example, a new status or message). Reload this page, check the current status, and try again."
              : error === "CONSENT_REQUIRED" || error === "CONSENT_INVALID"
                ? "Consent for this profile is missing or no longer valid. Complete consent for the profile first, then try again."
                : error === "LEGAL_RULE_UNAVAILABLE"
                  ? !work.matchesJurisdiction
                    ? "The current profile location no longer matches this request. Check the location before preparing a follow-up."
                    : "The legal rule for this request is no longer available. Create a fresh draft from the current catalogue before continuing."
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
      <div className="grid min-w-0 items-start gap-5 @4xl:grid-cols-[minmax(0,1.35fr)_minmax(18rem,1fr)] @5xl:gap-8">
        <div className="min-w-0 space-y-5">
          <section
            aria-labelledby="next-action"
            className="space-y-3 rounded-lg border bg-card p-4 sm:p-5"
          >
            <NextStep
              request={request}
              work={work}
              followUpLimit={followUpLimit}
              canManage={canManage}
              canReviewReply={
                can(actor, "response:confirm", { ownerUserId: request.userId }).allowed
              }
              manualCount={submissions.total}
              canRecordReceipt={!!receipt}
              formatStamp={formatStamp}
            />
            {showReminder ? (
              <div className="border-t pt-2">
                <a
                  href="#personal-reminder"
                  className="inline-flex min-h-11 items-center gap-2 text-sm font-medium underline underline-offset-4 md:min-h-8"
                >
                  <BellIcon aria-hidden="true" className="size-4 shrink-0" />
                  {reminder?.active
                    ? `Manage my reminder for ${reminder.day}`
                    : reminder?.status === "FAILED"
                      ? "Review failed reminder"
                      : "Remind me once"}
                </a>
              </div>
            ) : null}
          </section>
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
                  Sending is still in progress. Wait for it to finish before recording
                  what the provider did.
                </p>
              ) : (
                <ReconciliationForm requestId={request.id} outboundEmailId={attempt.id} />
              )}
            </section>
          ))}
          {canManage && request.status === "BROKER_REQUESTED_VERIFICATION" ? (
            <section
              className="space-y-4 border-y py-5"
              aria-labelledby="verification-step"
            >
              <h2 id="verification-step" className="text-lg font-semibold">
                The broker requested verification
              </h2>
              <VerificationForm requestId={request.id} />
            </section>
          ) : null}
          <section aria-label="Request details" className="min-w-0">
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
          </section>
        </div>
        <aside
          aria-label={
            request.requestType === "ACCESS" && !request.broker.isDemoData
              ? "Data findings, dates and reminders"
              : "Dates and reminders"
          }
          className="min-w-0 space-y-5 border-t pt-4 @4xl:border-t-0 @4xl:border-l @4xl:pt-1 @4xl:pl-5 @5xl:pl-8"
        >
          {request.requestType === "ACCESS" && !request.broker.isDemoData ? (
            <section
              aria-labelledby="access-results"
              className="space-y-2 border-b pb-4 text-sm"
            >
              <h2 className="font-semibold" id="access-results">
                Data findings
              </h2>
              {findings.length ? (
                <>
                  <ul className="divide-y">
                    {findings.map(({ responseId, receivedAt, receivedOn, finding }) => (
                      <li key={responseId} className="space-y-1 py-2">
                        <p className="font-medium">
                          {FINDING_LABELS[finding?.outcome ?? "UNCONFIRMED"]}
                        </p>
                        <Link
                          className="underline underline-offset-4"
                          href={`/responses/${responseId}#access-finding`}
                        >
                          Reply received{" "}
                          {receivedOn
                            ? formatIsoDate(receivedOn)
                            : formatStamp(receivedAt)}
                        </Link>
                        <p className="text-muted-foreground">
                          {finding
                            ? `Recorded by you on ${formatStamp(finding.createdAt)}`
                            : "Review changed. Check this reply again."}
                        </p>
                      </li>
                    ))}
                  </ul>
                  {findings.length === 3 ? (
                    <Link className="text-sm underline" href="/responses">
                      Latest three sources shown. Browse all replies
                    </Link>
                  ) : null}
                </>
              ) : (
                <>
                  <p>{FINDING_LABELS.UNCONFIRMED}</p>
                  <p className="text-muted-foreground">
                    Only a broker’s explicit reply can confirm what it holds. Record the
                    answer when reviewing that reply.
                  </p>
                  {request.responses[0] ? (
                    <Link
                      className="inline-block py-1 underline"
                      href={`/responses/${request.responses[0].id}`}
                    >
                      Review the latest reply
                    </Link>
                  ) : null}
                </>
              )}
            </section>
          ) : null}
          <section aria-labelledby="response-clock" className="space-y-2">
            <h2 id="response-clock" className="font-semibold tracking-tight">
              {responseTargetLabel(request.deadlineIsEstimate)}
            </h2>
            <p
              className={
                request.deadlineOn ? "text-lg font-medium tabular-nums" : "text-sm"
              }
            >
              {request.deadlineOn
                ? formatIsoDate(request.deadlineOn)
                : request.sentAt
                  ? "No fixed date recorded"
                  : "After you submit the request or record that the broker received it"}
            </p>
            {request.deadlineBasis === "RECORDED_RECEIPT" && request.deadlineAnchorOn ? (
              <p className="text-sm">
                Original receipt recorded on {formatIsoDate(request.deadlineAnchorOn)}.
              </p>
            ) : null}
            {request.deadlineNote ? (
              <p className="max-w-prose border-t border-border/80 pt-3 text-xs leading-5 text-muted-foreground">
                {request.deadlineNote}
              </p>
            ) : null}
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
                      request.deadlineBasis === "RECORDED_RECEIPT" &&
                      request.deadlineAnchorOn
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
          </section>
          {showReminder && request.currentSnapshotId ? (
            <div className="border-t pt-4">
              <PersonalReminder
                key={`${request.status}:${work.lastOutcomeId ?? ""}:${reminder?.version ?? "off"}`}
                initial={{
                  requestId: request.id,
                  snapshotId: request.currentSnapshotId,
                  expectedStatus: request.status,
                  expectedOutcomeId: work.lastOutcomeId ?? "",
                  expectedVersion: reminder?.version ?? "",
                  remindOn: reminder?.active ? reminder.day : "",
                }}
                timeZone={timeZone}
                earliest={addCalendarDays(today, 1)}
                scheduledZone={reminder?.timeZone ?? null}
                saved={saved}
                failed={reminder?.status === "FAILED"}
              />
            </div>
          ) : null}
        </aside>
      </div>
      <div
        role="group"
        aria-label="Request actions"
        className="flex flex-wrap gap-2 border-y py-3"
      >
        <Button asChild variant="outline">
          <Link href={`/brokers/${request.brokerId}`}>Broker instructions</Link>
        </Button>
        {canManage ? (
          <Button asChild variant="outline">
            <Link href={`/evidence?requestId=${request.id}`}>Upload evidence</Link>
          </Button>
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
              "Closing cancels queued sends, follow-ups and reminders. A send already in progress may still be delivered. Accepted email cannot be recalled.",
            ]}
            destructive
          />
        ) : null}
      </div>
      <Tabs defaultValue={submissionCursor ? "evidence" : "timeline"}>
        <TabsList
          aria-label="Request details"
          className="grid w-full grid-cols-2 gap-1 sm:inline-flex sm:w-fit [&_[role=tab]]:px-2.5 [&_[role=tab]]:whitespace-normal sm:[&_[role=tab]]:flex-none"
        >
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="snapshot">Message text</TabsTrigger>
          <TabsTrigger value="evidence">Evidence</TabsTrigger>
          <TabsTrigger value="responses">Broker responses</TabsTrigger>
        </TabsList>
        <TabsContent value="timeline">
          <section aria-labelledby="timeline-heading" className="space-y-4 border-t pt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="timeline-heading" className="font-heading text-base font-semibold">
                Timeline
              </h2>
              <ListResultSummary
                shown={history.items.length}
                total={history.total}
                noun="event"
              />
            </div>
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
            <LetterPreview
              subject={snapshot.subject}
              body={snapshot.body}
              locale={snapshot.locale}
            />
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
