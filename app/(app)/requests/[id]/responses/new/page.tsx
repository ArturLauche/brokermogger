import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireActorOrRedirect } from "@/lib/auth";
import { loadPrivateRequest } from "@/app/_lib/private-request";
import { getDateFormatter } from "@/app/_lib/datetime";
import { dateInTimeZone } from "@/lib/format/datetime";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader } from "@/components/common/page-header";
import { RecordResponseForm } from "@/app/(app)/responses/response-forms";

export const metadata = { title: "Record a broker reply" };
export const dynamic = "force-dynamic";

export default async function RecordReplyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const [{ id }, { timeZone }] = await Promise.all([params, getDateFormatter()]);
  const request = await loadPrivateRequest(actor, id);
  const today = dateInTimeZone(new Date(), timeZone);
  return (
    <div className="@container flex max-w-6xl min-w-0 flex-col gap-5">
      <PageHeader
        title="Record a broker reply"
        description={request.broker.legalName}
        breadcrumb={
          <Link
            href={`/requests/${request.id}`}
            className="w-fit text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
          >
            Back to request
          </Link>
        }
      />
      <div className="grid min-w-0 items-start gap-5 border-t pt-5 @3xl:grid-cols-[minmax(0,1fr)_minmax(15rem,0.52fr)] @3xl:gap-8">
        <aside className="min-w-0 space-y-3 border-b pb-4 text-sm leading-5 [overflow-wrap:anywhere] @3xl:col-start-2 @3xl:row-start-1 @3xl:border-b-0 @3xl:border-l @3xl:pl-6">
          <h2 className="text-base font-semibold">Linked request</h2>
          <div className="space-y-1">
            <p>
              {request.profile.displayName} · {REQUEST_TYPE_LABELS[request.requestType]}
            </p>
            <p className="font-mono text-xs text-muted-foreground">
              {request.externalReference ?? request.id}
            </p>
            <StatusBadge kind="request" status={request.status} />
          </div>
          <p className="text-muted-foreground">
            You can attach a file instead of pasting the message.{" "}
            <Link
              className="font-medium text-foreground underline underline-offset-4"
              href={`/evidence?requestId=${request.id}#upload-evidence`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Upload a PDF or screenshot
              <span className="sr-only"> (opens in a new tab)</span>
            </Link>{" "}
            in a new tab and choose it here.
          </p>
        </aside>
        <RecordResponseForm
          initial={{
            requestId: request.id,
            submissionKey: randomUUID(),
            receivedOn: today,
            fromAddress: "",
            subject: "",
            body: "",
            channel: request.channel,
            evidenceFileId: "",
          }}
          today={today}
          timeZone={timeZone}
        />
      </div>
    </div>
  );
}
