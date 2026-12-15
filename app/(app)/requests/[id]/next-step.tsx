import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BackgroundRefresh } from "@/components/common/background-refresh";
import { SubmitButton } from "@/components/common/submit-button";
import type { getOwnedRequest } from "@/lib/db/repositories/requests";
import type { getRequestWork } from "@/lib/db/repositories/requestWork";
import {
  canOfferFollowUp,
  hasCurrentManualApproval,
  isAwaitingDraftReview,
} from "@/lib/requests/actionAvailability";
import type { FollowUpKind } from "@/lib/requests/followUpKind";
import { canTransition, WAITING_STATUSES } from "@/lib/requests/stateMachine";
import { requestNextStep, requestStatusGuidance } from "@/lib/requests/statusGuidance";
import { prepareFollowUpAction, returnToDraftAction } from "../actions";

type Request = Awaited<ReturnType<typeof getOwnedRequest>>;
type Work = Awaited<ReturnType<typeof getRequestWork>>;

function Prepare({
  request,
  lastOutcomeId,
  kind,
  retry = false,
  secondary = false,
}: {
  request: Request;
  lastOutcomeId: Work["lastOutcomeId"];
  kind?: FollowUpKind;
  retry?: boolean;
  secondary?: boolean;
}) {
  const final = kind === "FINAL_REMINDER";
  return (
    <form
      id={final ? "prepare-final-reminder" : "prepare-follow-up"}
      className="scroll-mt-20"
      action={prepareFollowUpAction}
    >
      <input type="hidden" name="requestId" value={request.id} />
      <input type="hidden" name="expectedOutcomeId" value={lastOutcomeId ?? ""} />
      <input type="hidden" name="snapshotId" value={request.currentSnapshotId ?? ""} />
      {kind ? <input type="hidden" name="kind" value={kind} /> : null}
      <SubmitButton
        variant={final || secondary ? "outline" : "default"}
        pendingText="Scheduling…"
      >
        {retry
          ? "Retry preparation"
          : final
            ? "Prepare final reminder"
            : "Prepare follow-up"}
      </SubmitButton>
    </form>
  );
}

function LocationNotice({ request }: { request: Request }) {
  return (
    <p className="max-w-prose text-sm leading-6">
      A new follow-up needs a profile location that matches the original request. You can
      still record replies and receipts. The original response target stays the same.{" "}
      <Link
        className="inline-block underline underline-offset-4"
        href={request.profile.kind === "SELF" ? "/onboarding" : "/household"}
      >
        Check profile location
      </Link>
    </p>
  );
}

function Preparation({
  request,
  work,
  formatStamp,
}: {
  request: Request;
  work: Work;
  formatStamp: (date: Date) => string;
}) {
  const job = work.followUp;
  const failed =
    !job ||
    job.invalidPayload ||
    ["FAILED", "CANCELLED", "COMPLETED"].includes(job.status);
  return (
    <>
      <h2 id="next-action" className="text-lg font-semibold tracking-tight">
        {failed
          ? "The follow-up could not be prepared"
          : job.kind === "FINAL_REMINDER"
            ? "Final reminder being prepared"
            : "Follow-up being prepared"}
      </h2>
      <p className="max-w-prose text-sm leading-6 text-muted-foreground">
        {failed
          ? job?.invalidPayload
            ? "The saved preparation is damaged. Choose a replacement to review."
            : "Preparation stopped. Retry it here or close the request if you no longer need it."
          : `The draft is queued for ${request.nextFollowUpAt ? formatStamp(request.nextFollowUpAt) : "preparation"}. Review it here when ready.`}{" "}
        The broker receives nothing during preparation.
      </p>
      {failed ? (
        <div className="flex flex-wrap gap-2">
          {job?.invalidPayload ? (
            <>
              <Prepare
                request={request}
                lastOutcomeId={work.lastOutcomeId}
                kind="FOLLOW_UP"
              />
              {work.hasSubmittedFollowUp ? (
                <Prepare
                  request={request}
                  lastOutcomeId={work.lastOutcomeId}
                  kind="FINAL_REMINDER"
                />
              ) : null}
            </>
          ) : (
            <Prepare request={request} lastOutcomeId={work.lastOutcomeId} retry />
          )}
        </div>
      ) : (
        <BackgroundRefresh
          working
          message="This page checks for updates while work is queued."
        />
      )}
    </>
  );
}

export function NextStep({
  request,
  work,
  followUpLimit,
  canManage,
  canReviewReply,
  manualCount,
  canRecordReceipt,
  formatStamp,
}: {
  request: Request;
  work: Work;
  followUpLimit: number;
  canManage: boolean;
  canReviewReply: boolean;
  manualCount: number;
  canRecordReceipt: boolean;
  formatStamp: (date: Date) => string;
}) {
  const status = request.status;
  const ended = status === "CLOSED" || status === "COMPLETED";
  if (!ended && work.pendingReply)
    return (
      <>
        <h2 id="next-action" className="text-lg font-semibold tracking-tight">
          Resolve a confirmed reply
        </h2>
        <p className="max-w-prose text-sm leading-6">
          You confirmed an outcome and left the request status unchanged. Follow-ups and
          reminders are paused. Apply the outcome or correct the classification to
          continue.
        </p>
        <Button asChild>
          <Link href={`/responses/${work.pendingReply.id}`}>Check confirmed reply</Link>
        </Button>
      </>
    );
  if (!ended && !work.hasConsent)
    return (
      <>
        <h2 id="next-action" className="text-lg font-semibold tracking-tight">
          Check profile consent
        </h2>
        <p className="max-w-prose text-sm leading-6">
          This profile no longer has current consent for requests. Follow-ups and
          reminders are paused.
        </p>
        <Button asChild variant="outline">
          <Link href={request.profile.kind === "SELF" ? "/onboarding" : "/household"}>
            Review profile
          </Link>
        </Button>
      </>
    );
  if (canManage && status === "FOLLOW_UP_SCHEDULED")
    return work.matchesJurisdiction ? (
      <Preparation request={request} work={work} formatStamp={formatStamp} />
    ) : (
      <>
        <h2 id="next-action" className="text-lg font-semibold tracking-tight">
          Follow-up paused
        </h2>
        <LocationNotice request={request} />
      </>
    );
  const uncertain = request.outboundEmails.length > 0;
  const manual =
    canManage &&
    hasCurrentManualApproval(
      request,
      request.snapshots[0],
      request.currentSnapshotSubmitted
    );
  const review = canManage && isAwaitingDraftReview(status);
  const edit =
    canManage &&
    request.snapshots[0] &&
    !uncertain &&
    !request.currentSnapshotSubmitted &&
    (status === "DRAFT" || canTransition(status, "DRAFT", "USER"));
  const eligible = canManage && canOfferFollowUp(request, followUpLimit, uncertain);
  const followUp = eligible && work.matchesJurisdiction;
  const held =
    (status === "APPROVED" &&
      (!work.send || ["FAILED", "CANCELLED", "COMPLETED"].includes(work.send.status))) ||
    (status === "NEEDS_USER_ACTION" && !request.approvedSnapshotId && !uncertain);
  const unreviewed =
    canReviewReply && WAITING_STATUSES.includes(status) && !uncertain
      ? request.responses.find((response) => !response.confirmedAt)
      : null;
  const heading = requestNextStep({
    status,
    followUpCount: request.followUpCount,
    uncertain,
    held,
    manual,
    review,
    followUp,
    awaitingReceipt: canRecordReceipt && request.deadlineBasis !== "RECORDED_RECEIPT",
  });

  return (
    <>
      <h2 id="next-action" className="text-lg font-semibold tracking-tight">
        {unreviewed ? "Review a recorded reply" : heading}
      </h2>
      <p className="max-w-prose text-sm leading-6 text-muted-foreground">
        {manual
          ? "You approved this message. Nothing has been submitted yet for this version. Follow the broker’s steps and record your submission."
          : held
            ? "Check the newest timeline entry. Correct the details, prepare a fresh draft and approve it again, or close this request."
            : requestStatusGuidance({
                status,
                replyToReview: !!unreviewed,
                isDemoBroker: request.broker.isDemoData,
                deadlineBasis: request.deadlineBasis,
                manualSubmissionCount: manualCount,
                sentAt: Boolean(request.sentAt),
                followUpCount: request.followUpCount,
              })}
      </p>
      {eligible && !work.matchesJurisdiction ? (
        <LocationNotice request={request} />
      ) : null}
      {followUp ? (
        <p className="max-w-prose text-sm leading-6">
          A follow-up starts as a separate draft for you to review and approve. The
          original response target stays the same.
        </p>
      ) : null}
      {unreviewed || manual || review || edit || followUp ? (
        <div className="flex flex-wrap gap-2">
          {unreviewed ? (
            <Button asChild>
              <Link href={`/responses/${unreviewed.id}`}>Check recorded reply</Link>
            </Button>
          ) : null}
          {manual ? (
            <Button asChild>
              <Link href={`/requests/${request.id}/submit`}>
                Submit manually <ArrowRightIcon aria-hidden="true" />
              </Link>
            </Button>
          ) : null}
          {review ? (
            <Button asChild>
              <Link href={`/requests/${request.id}/review`}>
                Review <ArrowRightIcon aria-hidden="true" />
              </Link>
            </Button>
          ) : null}
          {edit ? (
            status === "APPROVED" ? (
              <form action={returnToDraftAction}>
                <input name="requestId" type="hidden" value={request.id} />
                <SubmitButton variant="outline" pendingText="Withdrawing…">
                  Withdraw approval and edit
                </SubmitButton>
              </form>
            ) : (
              <Button asChild variant={status === "DRAFT" ? "default" : "outline"}>
                <Link href={`/requests/${request.id}/edit`}>Edit draft</Link>
              </Button>
            )
          ) : null}
          {followUp ? (
            <Prepare
              request={request}
              lastOutcomeId={work.lastOutcomeId}
              kind="FOLLOW_UP"
              secondary={!!unreviewed}
            />
          ) : null}
          {followUp && work.hasSubmittedFollowUp ? (
            <Prepare
              request={request}
              lastOutcomeId={work.lastOutcomeId}
              kind="FINAL_REMINDER"
            />
          ) : null}
        </div>
      ) : null}
      {status === "APPROVED" && !held ? (
        <BackgroundRefresh
          working
          message="This page checks for updates while work is queued."
        />
      ) : null}
      {canManage &&
      request.sentAt &&
      request.followUpCount >= followUpLimit &&
      canTransition(status, "FOLLOW_UP_SCHEDULED", "USER") ? (
        <p className="text-sm text-muted-foreground">
          This request has reached the instance’s limit of {followUpLimit} prepared
          follow-ups. This is an operational limit. Review the correspondence and
          escalation guidance, or close the request when appropriate.
        </p>
      ) : null}
    </>
  );
}
