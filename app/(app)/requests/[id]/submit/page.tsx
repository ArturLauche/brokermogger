import Link from "next/link";
import { ArrowLeftIcon, DownloadIcon, PaperclipIcon } from "lucide-react";
import { messageUseBlocker } from "@/lib/db/repositories/requestApprovedMessage";
import { printablePostalText } from "@/lib/requests/postalPdf";
import { Destination, MessageChanged } from "../delivery";
import { LetterPreview } from "@/components/common/letter-preview";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { requireActorOrRedirect } from "@/lib/auth";
import { loadPrivateRequest } from "@/app/_lib/private-request";
import { dateInTimeZone } from "@/lib/format/datetime";
import { hasCurrentManualApproval } from "@/lib/requests/actionAvailability";
import { getDateFormatter } from "@/app/_lib/datetime";
import { ManualSubmissionForm } from "../manual-forms";

export const metadata = { title: "Submit an approved request" };
export const dynamic = "force-dynamic";

export default async function ManualSubmissionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const { id } = await params;
  const request = await loadPrivateRequest(actor, id);
  const { timeZone } = await getDateFormatter();
  const snapshot = request.snapshots[0];
  const ready =
    snapshot &&
    hasCurrentManualApproval(request, snapshot, request.currentSnapshotSubmitted);
  const blocker = ready
    ? await messageUseBlocker(actor, id, snapshot.id, "download")
    : null;
  const recordBlocker =
    ready && blocker ? await messageUseBlocker(actor, id, snapshot.id, "record") : null;
  const approvedDownload = ready
    ? `/api/requests/${id}/download?snapshot=${encodeURIComponent(snapshot.id)}`
    : "";
  const postal = ready && !blocker && request.channel === "POSTAL";
  const canPrint =
    postal &&
    printablePostalText(request.destinationValue, snapshot.subject, snapshot.body);
  const today = dateInTimeZone(new Date(), timeZone);
  const confirmationLabel =
    request.channel === "DROP"
      ? "I followed these approved instructions and personally submitted the platform request for this broker. These dates are accurate."
      : request.channel === "WEB_FORM"
        ? "I completed the broker’s form using the approved details myself, and these dates are accurate."
        : "I submitted this exact approved message myself, and these dates are accurate.";
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        breadcrumb={
          <Link
            href={`/requests/${id}`}
            className="inline-flex items-center gap-1.5 hover:underline"
          >
            <ArrowLeftIcon aria-hidden="true" className="size-3.5" />
            Return to request
          </Link>
        }
        title={
          !ready || recordBlocker
            ? "Submission unavailable"
            : blocker
              ? "Record a past submission"
              : request.channel === "DROP"
                ? "Complete your approved DROP steps"
                : "Submit your approved request"
        }
        description={request.broker.legalName}
      />
      {!ready || recordBlocker ? (
        <div className="space-y-3">
          {recordBlocker ? (
            <>
              <MessageChanged reason={recordBlocker} />
              <p>You cannot record a submission for this version.</p>
            </>
          ) : (
            <p>
              You cannot record a submission yet. This request first needs your approval
              of the exact message for manual submission. Return to the request page to
              review it.
            </p>
          )}
          <Button asChild variant="outline">
            <Link href={`/requests/${id}`}>Return to request</Link>
          </Button>
        </div>
      ) : (
        <div className="grid min-w-0 items-start gap-6 @4xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] @5xl:gap-9">
          {blocker ? (
            <div className="min-w-0 space-y-3">
              <MessageChanged reason={blocker} />
              <p className="text-sm leading-6">
                If you already submitted this exact version, record the dates here. This
                step does not contact the broker.
              </p>
              <Link href={`/requests/${id}/review`} className="text-sm underline">
                Inspect the saved version
              </Link>
            </div>
          ) : (
            <section
              aria-labelledby="submission-steps"
              className="min-w-0 space-y-4 rounded-lg border bg-card p-4 sm:p-5"
            >
              <h2
                id="submission-steps"
                className="text-base font-semibold tracking-tight"
              >
                Submit it yourself
              </h2>
              <Destination
                channel={request.channel}
                address={request.destinationValue}
                approved
              />
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 marker:font-mono marker:text-muted-foreground">
                <li>
                  Check the approved text. To change it, return to the request and create
                  a new draft.
                </li>
                <li>
                  {request.channel === "DROP"
                    ? "Open the official California DROP platform. Verify residency and complete its required fields there. Review the broker scope before submitting or checking an existing request. No platform login, tracking ID or additional identity field is stored here."
                    : request.channel === "POSTAL"
                      ? "Print the approved message and post it to the address shown. Keep a copy and any postal receipt."
                      : "Complete the official form yourself using the approved details. It may not accept the full approved message verbatim. Keep your copy. Logins and CAPTCHAs stay with you."}
                </li>
                <li>
                  {request.channel === "DROP"
                    ? "Keep your DROP ID privately outside this instance. Redact it and other unnecessary personal details from any uploaded confirmation. Record the submission date and each broker's actual outcome."
                    : "Record when you submitted it. Add a receipt date only if confirmed."}
                </li>
              </ol>
              <Link
                className="inline-block py-2 text-sm underline"
                href={`/brokers/${request.brokerId}`}
              >
                Review broker-specific sources and instructions
              </Link>
              <p className="text-sm text-muted-foreground">
                Approval alone has not submitted anything. Share only the required
                details. Leave out identity documents by default.
              </p>
              {request.channel === "DROP" ? (
                <p className="text-sm leading-6">
                  Checking an existing status is not a new submission.{" "}
                  <Link href={`/requests/${id}/responses/new`} className="underline">
                    Record the platform outcome as a response
                  </Link>{" "}
                  instead of recording another submission date.
                </p>
              ) : null}
              {postal && !canPrint && (
                <p className="text-sm text-muted-foreground">
                  A PDF isn’t available for this letter. Download the approved text and
                  print it in a compatible font.
                </p>
              )}
              <div className="flex flex-wrap gap-3">
                {canPrint && (
                  <Button asChild>
                    <a href={`${approvedDownload}&format=pdf`}>
                      <DownloadIcon aria-hidden="true" />
                      Download A4 PDF
                    </a>
                  </Button>
                )}
                <Button asChild variant="outline">
                  <a href={approvedDownload}>
                    <DownloadIcon aria-hidden="true" />
                    Download approved text
                  </a>
                </Button>
                <Button asChild variant="outline">
                  <Link href={`/evidence?requestId=${id}`}>
                    <PaperclipIcon aria-hidden="true" />
                    Upload a receipt
                  </Link>
                </Button>
              </div>
              <LetterPreview
                subject={snapshot.subject}
                body={snapshot.body}
                locale={snapshot.locale}
                label="View approved message (contains personal data)"
              />
            </section>
          )}
          <section
            aria-labelledby="record-submission"
            className="@container min-w-0 space-y-4 border-t pt-5 @4xl:border-t-0 @4xl:pt-1"
          >
            <h2 id="record-submission" className="text-base font-semibold tracking-tight">
              Record submission
            </h2>
            {request.channel === "POSTAL" && (
              <p className="text-sm leading-6 text-muted-foreground">
                Only after mailing: enter the day you actually posted the letter. Printing
                or downloading doesn’t send it or start a deadline.
              </p>
            )}
            <ManualSubmissionForm
              initial={{
                requestId: id,
                snapshotId: snapshot.id,
                submittedOn: blocker || request.channel === "POSTAL" ? "" : today,
                receivedOn: "",
                evidenceFileId: "",
              }}
              today={today}
              approvedOn={dateInTimeZone(request.approvedAt!, timeZone)}
              timeZone={timeZone}
              confirmationLabel={confirmationLabel}
            />
          </section>
        </div>
      )}
    </div>
  );
}
