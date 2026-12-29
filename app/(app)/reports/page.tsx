import { randomUUID } from "node:crypto";
import Link from "next/link";
import { BackgroundRefresh } from "@/components/common/background-refresh";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { ListFilters } from "@/components/common/list-filters";
import {
  GeneratedFileStatus,
  generatedFileStatus,
} from "@/components/common/generated-file-status";
import { resolveActiveProfileForRequest } from "@/app/_lib/active-profile";
import { getDateFormatter } from "@/app/_lib/datetime";
import { requireActorOrRedirect } from "@/lib/auth";
import { dateInTimeZone, formatIsoDate } from "@/lib/format/datetime";
import { listReports } from "@/lib/reports/service";
import { ReportForm, ReportJobAction } from "./report-forms";
import { readListResult } from "@/app/_lib/list-result";
import { ListInputErrorPage } from "@/components/common/list-input-error";

export const metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{
    queued?: string;
    cursor?: string;
    filter?: string;
    profileId?: string;
  }>;
}) {
  const actor = await requireActorOrRedirect();
  const params = await searchParams;
  const filter = params.filter ?? "all";
  const result = await readListResult(
    Promise.all([
      resolveActiveProfileForRequest(actor),
      getDateFormatter(),
      listReports(actor, {
        filter,
        profileId: params.profileId || null,
        cursor: params.cursor,
      }),
    ])
  );
  if (!result.ok) return <ListInputErrorPage title="Reports" path="/reports" />;
  const [{ active, profiles }, { timeZone, formatStamp }, page] = result.value;
  const today = dateInTimeZone(new Date(), timeZone);
  const previous = new Date(`${today}T00:00:00Z`);
  previous.setUTCFullYear(previous.getUTCFullYear() - 1);
  const now = new Date();
  const reports = page.items.map((report) => ({
    report,
    state: generatedFileStatus(report, now),
  }));
  const picker = profiles.map(({ id, displayName }) => ({ id, displayName }));
  const href = (cursor?: string | null) =>
    `/reports?${new URLSearchParams({ filter, ...(params.profileId ? { profileId: params.profileId } : {}), ...(cursor ? { cursor } : {}) })}#report-history`;
  return (
    <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-5">
      <PageHeader
        title="Reports"
        description="Summarize your requests and recorded outcomes. A report cannot tell you who still holds your data."
        actions={
          <Button variant="outline" size="sm" asChild>
            <a href="#report-history">Your reports</a>
          </Button>
        }
      />
      <div className="grid min-w-0 items-start gap-6 border-t pt-5 @4xl:grid-cols-[minmax(18rem,1fr)_minmax(0,1.8fr)] @6xl:gap-9">
        <section className="min-w-0 space-y-4" aria-labelledby="generate-report">
          <h2 id="generate-report" className="text-base font-semibold">
            Generate a report
          </h2>
          <ReportForm
            key={params.queued ?? "new"}
            initial={{
              dateFrom: previous.toISOString().slice(0, 10),
              dateTo: today,
              profileId: active?.id ?? "",
              format: "JSON",
              submissionKey: randomUUID(),
            }}
            profiles={picker}
            timeZone={timeZone}
          />
        </section>
        <section
          id="report-history"
          aria-labelledby="report-history-title"
          className="@container min-w-0 scroll-mt-20 space-y-4 border-t pt-5 @4xl:border-t-0 @4xl:border-l @4xl:pt-0 @4xl:pl-6"
        >
          <h2 id="report-history-title" className="text-base font-semibold">
            Your reports
          </h2>
          {reports.some(
            ({ report, state }) => report.id === params.queued && state.working
          ) && (
            <p role="status" className="text-sm text-muted-foreground">
              Report queued. You can leave this page and check Notifications when it is
              ready.
            </p>
          )}
          <ListFilters
            path="/reports"
            prefix="report-history"
            values={{ filter, profileId: params.profileId ?? "" }}
            selects={[
              {
                name: "filter",
                label: "Status",
                options: [
                  { value: "all", label: "All reports" },
                  { value: "working", label: "In progress" },
                  { value: "ready", label: "Generated" },
                  { value: "failed", label: "Failed or cancelled" },
                ],
              },
              {
                name: "profileId",
                label: "Filter by profile",
                options: [
                  { value: "", label: "All profiles" },
                  ...picker.map((p) => ({ value: p.id, label: p.displayName })),
                ],
              },
            ]}
          />
          <BackgroundRefresh
            working={reports.some(({ state }) => state.working)}
            message="Progress refreshes every 10 seconds. You’ll get an update in Notifications when a report is ready."
          />
          {reports.length ? (
            <ul aria-label="Reports" className="divide-y border-y">
              {reports.map(({ report, state }) => {
                const dateRange = `${formatIsoDate(report.dateFrom)} to ${formatIsoDate(report.dateTo)}`;
                return (
                  <li
                    id={`report-${report.id}`}
                    key={report.id}
                    className="grid min-w-0 scroll-mt-20 gap-2 py-4 text-sm [overflow-wrap:anywhere] @lg:grid-cols-[minmax(0,1fr)_auto] @lg:gap-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <h3 className="font-semibold tabular-nums">{dateRange}</h3>
                      <p>
                        {report.profile?.displayName ?? "All profiles"} · {report.format}{" "}
                        · {report.timeZone}
                      </p>
                      <p className="text-[13px] text-muted-foreground">
                        Requested {formatStamp(report.createdAt)}
                      </p>
                      {report.status === "GENERATING" && state.working && (
                        <p>
                          {report.processedRequests} of {report.totalRequests} requests
                          read
                        </p>
                      )}
                      {state.available && (
                        <p>
                          {!report.sourceCutoffAt
                            ? "Historical report"
                            : report.processedRequests < report.totalRequests
                              ? `${report.processedRequests} of ${report.totalRequests} requests included. Choose a shorter date range to include the rest.`
                              : `${report.totalRequests} ${report.totalRequests === 1 ? "request" : "requests"}`}
                        </p>
                      )}
                      {state.working && report.job?.status === "RETRYABLE" && (
                        <p>Next attempt {formatStamp(report.job.runAt)}</p>
                      )}
                      {!state.available && !state.working && (
                        <p className="max-w-prose text-muted-foreground">
                          Generate again to use the records still available.
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 @lg:flex-col @lg:items-end">
                      <GeneratedFileStatus state={state} name={dateRange} />
                      {state.available ? (
                        <Button variant="outline" size="sm" asChild>
                          <a href={`/api/reports/${report.id}/download`}>
                            Download {report.format}
                          </a>
                        </Button>
                      ) : (
                        <ReportJobAction
                          id={report.id}
                          operation={state.working ? "cancel" : "retry"}
                        />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="space-y-2 border-y py-6">
              <h3 className="font-semibold">No reports in this view</h3>
              <p className="text-sm text-muted-foreground">
                Generate a report or reset the filters to find earlier reports.
              </p>
            </div>
          )}
          <nav className="flex gap-3" aria-label="Report pages">
            {params.cursor ? (
              <Button asChild variant="outline">
                <Link href={href()}>First page</Link>
              </Button>
            ) : null}
            {page.nextCursor ? (
              <Button asChild variant="outline">
                <Link href={href(page.nextCursor)}>Next 25 reports</Link>
              </Button>
            ) : null}
          </nav>
        </section>
      </div>
    </div>
  );
}
