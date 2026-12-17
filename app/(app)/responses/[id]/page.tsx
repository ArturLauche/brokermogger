import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActorOrRedirect } from "@/lib/auth";
import {
  getOwnedResponse,
  searchResponseRequestChoices,
} from "@/lib/db/repositories/responses";
import { isAppError } from "@/lib/core/errors";
import { getDateFormatter } from "@/app/_lib/datetime";
import { readListResult } from "@/app/_lib/list-result";
import { formatIsoDate } from "@/lib/format/datetime";
import { ListInputErrorPage } from "@/components/common/list-input-error";
import { PageHeader } from "@/components/common/page-header";
import { ConfirmSubmitButton } from "@/components/common/confirm-submit-button";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { RESPONSE_LABELS, RESPONSE_STATUS } from "@/lib/responses/labels";
import { ConfirmResponseForm, LinkResponseForm } from "../response-forms";
import { Finding } from "./finding";
import { deleteResponseAction } from "../actions";

export const metadata = { title: "Review correspondence" };
export const dynamic = "force-dynamic";

export default async function ResponsePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; q?: string; cursor?: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const { id } = await params;
  let response;
  try {
    response = await getOwnedResponse(actor, id);
  } catch (error) {
    if (
      isAppError(error) &&
      (error.code === "NOT_FOUND" ||
        error.code === "FORBIDDEN" ||
        error.code === "VALIDATION_FAILED")
    )
      notFound();
    throw error;
  }
  const query = await searchParams;
  const choicesResult = !response.removalRequestId
    ? await readListResult(
        searchResponseRequestChoices(actor, {
          q: query.q ?? "",
          cursor: query.cursor,
        })
      )
    : null;
  if (choicesResult && !choicesResult.ok)
    return (
      <ListInputErrorPage
        title="Review correspondence"
        path={`/responses/${encodeURIComponent(response.id)}`}
      />
    );
  const choices = choicesResult?.value ?? null;
  const { formatStamp } = await getDateFormatter();
  const request = response.removalRequest;
  const hasContent = Boolean(
    (response.content.body?.trim() && !response.content.previewOnly) ||
    response.evidenceFileId
  );
  const finding = (
    <Finding
      response={response}
      formatStamp={formatStamp}
      saved={query.saved === "finding"}
    />
  );
  return (
    <div className="@container flex min-w-0 flex-col gap-5">
      <PageHeader
        breadcrumb={
          <Link className="underline underline-offset-4" href="/responses">
            All correspondence
          </Link>
        }
        title="Review correspondence"
        description={
          response.broker?.legalName ?? "This reply has not been matched to a request."
        }
        actions={
          request ? (
            <Button asChild variant="outline">
              <Link href={`/requests/${request.id}`}>Open request</Link>
            </Button>
          ) : null
        }
      />
      {["recorded", "confirmed", "matched"].includes(query.saved ?? "") ? (
        <p
          role="status"
          className="rounded-md border border-success/30 bg-success/8 px-3.5 py-2.5 text-sm"
        >
          {query.saved === "recorded"
            ? "Reply saved. Review its content and confirm its meaning below."
            : query.saved === "matched"
              ? "Matched to the selected request. Review the classification below."
              : "Your review has been saved."}
        </p>
      ) : null}
      <dl className="grid min-w-0 gap-4 border-y py-4 text-sm [overflow-wrap:anywhere] @sm:grid-cols-2 @4xl:grid-cols-4">
        {request ? (
          <div className="space-y-1">
            <dt className="text-xs font-medium text-muted-foreground">Request</dt>
            <dd>
              {request.profile.displayName} · {REQUEST_TYPE_LABELS[request.requestType]}
              <span className="mt-1 block font-mono text-xs text-muted-foreground">
                {request.externalReference ?? request.id}
              </span>
            </dd>
          </div>
        ) : null}
        <div className="space-y-1">
          <dt className="text-xs font-medium text-muted-foreground">Received</dt>
          <dd className="text-sm text-foreground">
            {response.receivedOn
              ? `${formatIsoDate(response.receivedOn)} (date recorded by you)`
              : formatStamp(response.receivedAt)}
          </dd>
        </div>
        <div className="space-y-1">
          <dt className="text-xs font-medium text-muted-foreground">Classification</dt>
          <dd className="text-sm font-medium text-foreground">
            {response.confirmedAt
              ? RESPONSE_LABELS[response.classification]
              : "Awaiting your confirmation"}
          </dd>
        </div>
        {request ? (
          <div className="space-y-1">
            <dt className="text-xs font-medium text-muted-foreground">Request status</dt>
            <dd>
              <StatusBadge kind="request" status={request.status} />
            </dd>
          </div>
        ) : null}
      </dl>
      <div className="grid min-w-0 items-start gap-6 @3xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] @5xl:gap-9">
        <div className="min-w-0 space-y-5">
          <section aria-labelledby="reply-content" className="min-w-0 space-y-3">
            <h2
              id="reply-content"
              className="font-heading text-base font-semibold tracking-[-0.01em]"
            >
              Reply content
            </h2>
            <p className="text-xs leading-5 text-muted-foreground">
              Messages are displayed as text. HTML, remote images and tracking pixels do
              not run. Verify sender details and any instructions independently.
            </p>
            <details className="group rounded-lg border border-border bg-card">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium transition-colors hover:bg-muted/40 md:min-h-10 [&::-webkit-details-marker]:hidden">
                <span>Reveal reply (may contain personal data)</span>
                <span
                  aria-hidden="true"
                  className="text-xs text-muted-foreground transition-transform duration-150 group-open:rotate-180"
                >
                  ▾
                </span>
              </summary>
              <div className="space-y-4 border-t border-border bg-background/60 p-4 [overflow-wrap:anywhere]">
                <p className="text-sm break-words">
                  From: {response.content.fromAddress || "Not recorded"}
                </p>
                <h3 className="text-base font-semibold break-words">
                  {response.content.subject || "Subject not recorded"}
                </h3>
                {response.content.body ? (
                  <pre className="font-sans text-[15px] leading-6 [overflow-wrap:anywhere] whitespace-pre-wrap">
                    {response.content.body}
                  </pre>
                ) : (
                  <p className="text-sm">
                    The reply has no imported text. Review the attached evidence, or
                    record the full reply manually from its request.
                  </p>
                )}
              </div>
            </details>
            {response.evidenceFileId ? (
              <a
                className="flex min-h-11 w-fit items-center text-sm underline underline-offset-4"
                href={`/api/evidence/${response.evidenceFileId}/download`}
              >
                Download attached evidence
              </a>
            ) : null}
            {!hasContent && !response.content.previewOnly ? (
              <p role="status" className="text-sm text-muted-foreground">
                Content could not be imported or the message only contains attachments.
                Attachments are not downloaded automatically. Retrieve the original
                through the provider or your mailbox and record the relevant text or
                evidence.
              </p>
            ) : null}
            {request ? (
              <Link
                className="flex min-h-11 w-fit items-center text-sm underline underline-offset-4"
                href={`/requests/${request.id}/responses/new`}
              >
                Record additional reply text or evidence
              </Link>
            ) : null}
          </section>
          {response.content.previewOnly ? (
            <p role="status" className="text-sm">
              Only a short preview was kept from an older version. Open your original
              reply, then record its full text or attach evidence before applying an
              outcome.
            </p>
          ) : null}
          {choices ? (
            <section className="space-y-4 border-t pt-6" aria-labelledby="match-reply">
              <h2 id="match-reply" className="text-base font-semibold tracking-tight">
                Choose the matching request
              </h2>
              <p className="text-sm text-muted-foreground">
                The private address identifies your account. A missing, short or ambiguous
                request reference does not select a request automatically.
              </p>
              <form key={query.q ?? ""} className="flex flex-wrap items-end gap-2">
                <div className="min-w-0 flex-[1_1_13rem] space-y-2">
                  <Label htmlFor="q">Search your requests</Label>
                  <Input
                    id="q"
                    name="q"
                    maxLength={160}
                    defaultValue={query.q}
                    placeholder="Broker name or full request reference"
                  />
                </div>
                <Button variant="outline">Search</Button>
              </form>
              {response.confirmedAt && RESPONSE_STATUS[response.classification] ? (
                <p className="text-sm font-medium">
                  Assigning this confirmed reply pauses follow-ups and cancels pending
                  reminders and queued follow-ups for the selected request. Its status
                  stays the same.
                </p>
              ) : null}
              <LinkResponseForm
                key={`${query.q ?? ""}:${query.cursor ?? ""}`}
                initial={{
                  responseId: id,
                  expectedRevision: String(response.classificationRevision),
                  requestId: "",
                }}
                requests={choices.items.map((row) => ({
                  id: row.id,
                  label: `${row.broker.legalName} · ${row.profile.displayName} · ${REQUEST_TYPE_LABELS[row.requestType]} · ${row.externalReference ?? row.id}`,
                }))}
              />
              {choices.nextCursor ? (
                <Link
                  className="text-sm underline"
                  href={`/responses/${id}?${new URLSearchParams({ q: query.q ?? "", cursor: choices.nextCursor })}`}
                >
                  Next 25 requests
                </Link>
              ) : null}
              {query.cursor ? (
                <Link
                  className="ml-4 text-sm underline"
                  href={`/responses/${id}?${new URLSearchParams({ q: query.q ?? "" })}`}
                >
                  First page
                </Link>
              ) : null}
            </section>
          ) : null}
        </div>
        <div className="min-w-0 space-y-5 border-t pt-5 @3xl:border-t-0 @3xl:border-l @3xl:pt-0 @3xl:pl-6">
          {response.confirmedAt ? finding : null}
          <section aria-labelledby="confirm-reply" className="space-y-4">
            <h2 id="confirm-reply" className="text-base font-semibold tracking-tight">
              {response.confirmedAt
                ? "Correct your classification"
                : "Confirm the outcome"}
            </h2>
            {response.finding ? (
              <p className="text-sm leading-6 text-muted-foreground">
                {response.confirmedAt
                  ? "Classifying this reply and recording what the broker holds are separate decisions."
                  : "A clear answer can include a statement that the broker found no record. Confirm the reply first, then record what it says about your data separately."}
                {response.finding.history.length
                  ? " Changing the classification moves the current finding into history. Applying the same classification to the request keeps the finding."
                  : null}
              </p>
            ) : null}
            <ConfirmResponseForm
              key={response.classificationRevision}
              initial={{
                responseId: id,
                expectedRevision: String(response.classificationRevision),
                expectedRequestStatus: request?.status ?? "",
                classification: response.confirmedAt
                  ? response.classification
                  : response.suggestedClassification,
                effect: "keep",
              }}
              requestStatus={request?.status ?? null}
              submitted={Boolean(request?.sentAt)}
              hasContent={hasContent}
              reviewed={Boolean(response.confirmedAt)}
            />
          </section>
          {response.confirmedAt ? null : finding}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
        <p className="max-w-prose text-sm text-muted-foreground">
          Erasing the reply removes its private content
          {response.finding?.history.length ? " and related data findings" : ""}.
          Separately uploaded files remain in{" "}
          <Link
            className="underline underline-offset-4"
            href={request ? `/evidence?requestId=${request.id}` : "/evidence"}
          >
            Evidence
          </Link>
          .
        </p>
        <ConfirmSubmitButton
          action={deleteResponseAction}
          hidden={{ responseId: id }}
          label="Erase reply content"
          title="Erase this reply"
          description="The reply’s sender, subject, text and private provider data will be erased."
          consequences={[
            ...(response.finding?.history.length
              ? ["This also erases every finding and correction based on this reply."]
              : []),
            "Request status history and separately uploaded evidence remain. An opaque marker prevents provider retries from restoring this reply.",
          ]}
          destructive
        />
      </div>
    </div>
  );
}
