import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireActorOrRedirect } from "@/lib/auth";
import { getDateFormatter } from "@/app/_lib/datetime";
import { readListResult } from "@/app/_lib/list-result";
import { listAccountExports } from "@/lib/db/repositories/accountExports";
import { ListInputErrorPage } from "@/components/common/list-input-error";
import { PageHeader } from "@/components/common/page-header";
import {
  GeneratedFileStatus,
  generatedFileStatus,
} from "@/components/common/generated-file-status";
import { BackgroundRefresh } from "@/components/common/background-refresh";
import { Button } from "@/components/ui/button";
import { ExportForm, DeleteExportForm } from "./export-forms";

export const metadata = { title: "Account exports" };
export const dynamic = "force-dynamic";
export default async function AccountExportsPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string; queued?: string; removed?: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const query = await searchParams;
  const [pageResult, { formatStamp }] = await Promise.all([
    readListResult(listAccountExports(actor, { cursor: query.cursor })),
    getDateFormatter(),
  ]);
  if (!pageResult.ok)
    return (
      <ListInputErrorPage title="Account exports" path="/settings/privacy/exports" />
    );
  const page = pageResult.value;
  const now = new Date();
  const copies = page.items.map((copy) => ({
    copy,
    state: generatedFileStatus(copy, now),
  }));
  return (
    <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-5">
      <PageHeader
        breadcrumb={
          <Link href="/settings/privacy" className="underline underline-offset-4">
            Back to privacy settings
          </Link>
        }
        title="Account exports"
        description="A private copy covers all profiles. Copies stay encrypted here and expire 24 hours after generation. Downloaded JSON files are unencrypted."
        actions={
          <Button variant="outline" size="sm" asChild>
            <a href="#export-copies">Your copies</a>
          </Button>
        }
      />
      {query.removed === "1" && (
        <p role="status" className="rounded-md border bg-muted/40 px-4 py-3 text-sm">
          Download access is disabled. Any stored copy is scheduled for cleanup.
        </p>
      )}
      <div className="grid min-w-0 items-start gap-6 border-t pt-5 @4xl:grid-cols-[minmax(19rem,1fr)_minmax(0,1.3fr)] @6xl:gap-9">
        <section aria-labelledby="new-export" className="min-w-0 space-y-4">
          <h2 id="new-export" className="text-base font-semibold">
            Create an export
          </h2>
          <ExportForm
            key={query.queued ?? query.removed ?? "new"}
            submissionKey={randomUUID()}
          />
          <p className="max-w-prose border-t pt-3 text-[13px] leading-5 text-muted-foreground">
            To share worker capacity fairly, only one export of each type runs at a time.
            Deleting source data invalidates existing copies. Backups follow the
            operator’s retention policy.
          </p>
        </section>
        <section
          aria-labelledby="export-copies"
          className="min-w-0 space-y-4 border-t pt-5 @4xl:border-t-0 @4xl:border-l @4xl:pt-0 @4xl:pl-6"
        >
          <h2 id="export-copies" className="scroll-mt-20 text-base font-semibold">
            Your copies
          </h2>
          {copies.some(
            ({ copy, state }) => copy.id === query.queued && state.working
          ) && (
            <p role="status" className="text-sm">
              Export queued. An export already in progress is reused. You can leave this
              page and check Notifications when it is ready.
            </p>
          )}
          <BackgroundRefresh
            working={copies.some(({ state }) => state.working)}
            message="Progress refreshes every 10 seconds while a copy is being generated."
          />
          {copies.length ? (
            <ul aria-label="Account exports" className="divide-y border-y">
              {copies.map(({ copy, state }) => {
                const name =
                  copy.mode === "SENSITIVE" ? "Sensitive export" : "Masked export";
                const requested = formatStamp(copy.createdAt);
                return (
                  <li
                    id={`export-${copy.id}`}
                    key={copy.id}
                    className="min-w-0 scroll-mt-20 space-y-2 py-4 text-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <h3 className="font-semibold">{name}</h3>
                        <p className="text-[13px] text-muted-foreground tabular-nums">
                          Requested {requested}
                        </p>
                      </div>
                      <GeneratedFileStatus state={state} name={name} />
                    </div>
                    {copy.status === "GENERATING" && state.working && (
                      <p>{copy.processedRecords} records read</p>
                    )}
                    {state.available && copy.expiresAt && (
                      <p>
                        Download before {formatStamp(copy.expiresAt)}. Store the file
                        somewhere private.
                      </p>
                    )}
                    {copy.job?.status === "RETRYABLE" && state.working && (
                      <p>Next attempt {formatStamp(copy.job.runAt)}</p>
                    )}
                    {!state.available && !state.working && (
                      <p className="text-muted-foreground">
                        {copy.error ?? "This copy is no longer available."} You can
                        request a new export.
                      </p>
                    )}
                    <div className="flex flex-wrap items-start gap-2">
                      {state.available && (
                        <Button variant="outline" size="sm" asChild>
                          <a href={`/api/account/exports/${copy.id}/download`}>
                            Download {copy.mode === "SENSITIVE" ? "sensitive" : "masked"}{" "}
                            JSON
                          </a>
                        </Button>
                      )}
                      <DeleteExportForm
                        id={copy.id}
                        working={state.working}
                        description={`${name} requested ${requested}`}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="space-y-2 border-y py-6">
              <h3 className="font-semibold">No exports yet</h3>
              <p className="text-sm text-muted-foreground">
                Choose the details you need to create a copy of the records still
                available.
              </p>
            </div>
          )}
          <nav aria-label="Export pages" className="flex gap-3">
            {query.cursor ? (
              <Button asChild variant="outline">
                <Link href="/settings/privacy/exports">First page</Link>
              </Button>
            ) : null}
            {page.nextCursor ? (
              <Button asChild variant="outline">
                <Link href={`/settings/privacy/exports?cursor=${page.nextCursor}`}>
                  Next 25 exports
                </Link>
              </Button>
            ) : null}
          </nav>
        </section>
      </div>
    </div>
  );
}
