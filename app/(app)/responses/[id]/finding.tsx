import type { getOwnedResponse } from "@/lib/db/repositories/responses";
import { formatIsoDate } from "@/lib/format/datetime";
import { FINDING_LABELS, findingIsCurrent } from "@/lib/responses/findings";
import { FindingForm } from "../finding-form";

export function Finding({
  response,
  formatStamp,
  saved,
}: {
  response: Awaited<ReturnType<typeof getOwnedResponse>>;
  formatStamp: (value: Date) => string;
  saved: boolean;
}) {
  if (!response.finding || !response.removalRequestId) return null;
  const { blocker, history } = response.finding;
  const latest = history[0];
  const current = latest && findingIsCurrent(response, latest) ? latest : null;
  const outcome = current?.outcome ?? "UNCONFIRMED";
  const sourceDate = response.receivedOn
    ? formatIsoDate(response.receivedOn)
    : formatStamp(response.receivedAt);
  const form = (
    <FindingForm
      key={`${response.classificationRevision}:${latest?.revision ?? 0}`}
      initial={{
        requestId: response.removalRequestId,
        responseId: response.id,
        expectedReviewRevision: String(response.classificationRevision),
        expectedFindingRevision: String(latest?.revision ?? 0),
        outcome: "",
        confirmationAccepted: "",
      }}
      current={outcome}
    />
  );
  return (
    <section
      aria-labelledby="access-finding-title"
      id="access-finding"
      className="min-w-0 scroll-mt-20 space-y-4 border-t pt-5 text-sm first:border-t-0 first:border-b first:pt-0 first:pb-5"
      tabIndex={-1}
    >
      <div className="space-y-1">
        <h2 id="access-finding-title" className="text-base font-semibold tracking-tight">
          Data finding
        </h2>
        <p className="text-muted-foreground">
          Optional. This entry never changes the request status or sends a message.
        </p>
      </div>
      {saved && current ? (
        <p role="status" className="font-medium">
          Finding saved for this reply.
        </p>
      ) : null}
      <div className="space-y-1 border-l-2 border-foreground/30 pl-3">
        <p className="font-medium">{FINDING_LABELS[outcome]}</p>
        <p className="text-muted-foreground">
          {response.broker?.legalName} · Reply received {sourceDate}
        </p>
        {current ? (
          <p className="text-muted-foreground">
            Recorded by you on {formatStamp(current.createdAt)}
          </p>
        ) : latest ? (
          <p>The reply review changed. The previous finding is historical.</p>
        ) : null}
      </div>
      {blocker ? (
        <p className="text-muted-foreground">{blocker}</p>
      ) : outcome !== "UNCONFIRMED" ? (
        <details className="space-y-3">
          <summary className="cursor-pointer py-2 font-medium">
            Correct this finding
          </summary>
          <p>Saving a correction keeps your earlier entry in this reply’s history.</p>
          {form}
        </details>
      ) : (
        form
      )}
      {history.length > 0 ? (
        <details>
          <summary className="cursor-pointer py-2 font-medium">Finding history</summary>
          <ol className="divide-y">
            {history.map((entry) => (
              <li key={entry.id} className="py-2">
                <p>{FINDING_LABELS[entry.outcome]}</p>
                <p className="text-xs text-muted-foreground">
                  Entry {entry.revision} · Review {entry.reviewRevision} · Recorded by you
                  on {formatStamp(entry.createdAt)}
                </p>
              </li>
            ))}
          </ol>
          {history.length === 10 ? (
            <p>
              Showing the latest ten entries. Your full copy is available from privacy
              settings.
            </p>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}
