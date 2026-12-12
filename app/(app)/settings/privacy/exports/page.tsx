import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireActorOrRedirect } from "@/lib/auth";
import { getDateFormatter } from "@/app/_lib/datetime";
import { readListResult } from "@/app/_lib/list-result";
import { listAccountExports } from "@/lib/db/repositories/accountExports";
import { ListInputErrorPage } from "@/components/common/list-input-error";
import { PageHeader } from "@/components/common/page-header";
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
  const isWorking = (row: (typeof page.items)[number]) =>
    row.status !== "READY" &&
    Boolean(row.job && ["PENDING", "RUNNING", "RETRYABLE"].includes(row.job.status));
  return (
    <div className="flex max-w-4xl min-w-0 flex-col gap-6">
      <Link
        href="/settings/privacy"
        className="w-fit text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
      >
        Back to privacy settings
      </Link>
      <PageHeader
        title="Account exports"
        description="Make a private copy of your records across all profiles. Generated copies are encrypted on this instance and available for 24 hours after they are ready."
      />
      {query.queued ? (
        <p
          role="status"
          className="rounded-md border border-success/30 bg-success/8 px-3.5 py-2.5 text-sm"
        >
          Export queued. An existing export of the same type is reused while it is still
          in progress.
        </p>
      ) : null}
      {query.removed ? (
        <p
          role="status"
          className="rounded-md border border-border bg-card px-3.5 py-2.5 text-sm"
        >
          Download access is disabled. Any stored copy is scheduled for cleanup.
        </p>
      ) : null}
      <section
        aria-labelledby="new-export"
        className="space-y-4 rounded-lg border border-border bg-card p-5 md:p-6"
      >
        <h2
          id="new-export"
          className="font-heading text-base font-semibold tracking-[-0.01em]"
        >
          Create an export
        </h2>
        <p className="text-sm leading-6 text-muted-foreground">
          Masked copies include dates and links between access findings and replies. Only
          a sensitive copy includes the recorded answers and corrections.
        </p>
        <ExportForm
          key={query.queued ?? query.removed ?? "new"}
          submissionKey={randomUUID()}
        />
        <p className="max-w-2xl text-xs leading-5 text-muted-foreground">
          One export of each type can be generated at a time to share worker capacity
          fairly. You can leave this page; a notification appears when it is ready.
          Deleting source data also invalidates existing exports. Offline backups follow
          the instance operator’s retention policy.
        </p>
      </section>
      <section aria-labelledby="export-copies" className="space-y-4">
        <h2
          id="export-copies"
          className="font-heading text-base font-semibold tracking-[-0.01em]"
        >
          Your copies
        </h2>
        <BackgroundRefresh
          working={page.items.some(isWorking)}
          message="Status refreshes every 10 seconds while a copy is being generated."
        />
        {page.items.length ? (
          <ul
            aria-label="Account exports"
            className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card"
          >
            {page.items.map((row) => {
              const working = isWorking(row);
              const available =
                row.status === "READY" &&
                row.expiresAt &&
                row.expiresAt > new Date() &&
                row.evidenceFile?.storageState === "READY" &&
                !row.evidenceFile.deletedAt;
              const status = available
                ? "Ready"
                : row.status === "READY"
                  ? "Expired or removed"
                  : working
                    ? row.job?.status === "RETRYABLE"
                      ? "Retry scheduled"
                      : row.status === "GENERATING"
                        ? "Generating"
                        : "Queued"
                    : "Could not finish";
              return (
                <li key={row.id} id={`export-${row.id}`} className="space-y-3 px-5 py-4">
                  <div className="flex flex-wrap justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="font-heading text-[15px] font-semibold">
                        {row.mode === "SENSITIVE" ? "Sensitive export" : "Masked export"}
                      </h3>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Requested {formatStamp(row.createdAt)}
                      </p>
                    </div>
                    <p
                      role="status"
                      className="inline-flex h-6 items-center rounded-md border border-border bg-muted/60 px-2 text-xs font-medium"
                    >
                      {status}
                    </p>
                  </div>
                  {row.status === "GENERATING" && working ? (
                    <p className="text-sm">{row.processedRecords} records read</p>
                  ) : null}
                  {available ? (
                    <p className="text-sm">
                      Download before {formatStamp(row.expiresAt!)}. Downloaded JSON is
                      unencrypted.
                    </p>
                  ) : null}
                  {row.job?.status === "RETRYABLE" && working ? (
                    <p className="text-sm">Next attempt: {formatStamp(row.job.runAt)}</p>
                  ) : null}
                  {!available && !working ? (
                    <p className="text-sm text-muted-foreground">
                      {row.error ?? "This copy is no longer available."} You can create a
                      new export above.
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-3">
                    {available ? (
                      <Button variant="outline" asChild>
                        <a href={`/api/account/exports/${row.id}/download`}>
                          Download {row.mode === "SENSITIVE" ? "sensitive" : "masked"}{" "}
                          JSON
                        </a>
                      </Button>
                    ) : null}
                    <DeleteExportForm id={row.id} working={working} />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="space-y-1.5 rounded-lg border border-dashed border-border bg-card/60 p-6">
            <h3 className="font-heading text-[15px] font-semibold">No exports yet</h3>
            <p className="text-sm text-muted-foreground">
              Choose what to include above. Copies contain only records still available
              under the instance’s retention settings.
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
  );
}
