import { ConfirmSubmitButton } from "@/components/common/confirm-submit-button";
import { PageHeader } from "@/components/common/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getAdminJobs, getAdminOperationalMetrics } from "@/lib/admin/service";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireAdminPage } from "@/app/_lib/admin-page";
import { getDateFormatter } from "@/app/_lib/datetime";
import { JobStatus, JobType } from "@prisma/client";
import { ListFilters } from "@/components/common/list-filters";
import { ListNavigation } from "@/components/common/list-navigation";
import { ListResultSummary } from "@/components/common/list-result-summary";
import { readListResult } from "@/app/_lib/list-result";
import { ListInputErrorPage } from "@/components/common/list-input-error";

import { cancelJobAction, retryJobAction } from "../actions";

export const metadata = { title: "Admin jobs" };

export default async function AdminJobsPage({
  searchParams,
}: {
  searchParams: Promise<{
    search?: string;
    status?: string;
    type?: string;
    cursor?: string;
    error?: string;
  }>;
}) {
  const actor = await requireAdminPage("admin:job:read");
  const { formatStamp } = await getDateFormatter();
  const params = await searchParams;
  const result = await readListResult(
    Promise.all([getAdminJobs(actor, params), getAdminOperationalMetrics(actor)])
  );
  if (!result.ok) return <ListInputErrorPage title="Jobs" path="/admin/jobs" />;
  const [page, metrics] = result.value;

  return (
    <>
      <PageHeader
        title="Jobs"
        description="Background work, retry status and recoverable failures."
      />
      {params.error ? (
        <Alert variant="destructive">
          <AlertTitle>The job could not be changed</AlertTitle>
          <AlertDescription>
            Reload its current status. Retry is available only for failed or retryable
            work; completed and cancelled jobs cannot be revived.
          </AlertDescription>
        </Alert>
      ) : null}
      <section className="space-y-3" aria-labelledby="queue-health-heading">
        <h2
          id="queue-health-heading"
          className="font-heading text-[15px] font-semibold tracking-[-0.01em]"
        >
          Queue health
        </h2>
        <dl className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1 bg-card p-4">
            <dt className="text-xs font-medium text-muted-foreground">
              Worker heartbeats
            </dt>
            <dd className="font-heading text-lg font-semibold tracking-tight tabular-nums">
              {metrics.workersActive} recent
            </dd>
            <dd className="text-xs text-muted-foreground">
              {metrics.workerLastSeenAt
                ? `Last seen ${formatStamp(metrics.workerLastSeenAt)}`
                : "No process has reported yet"}
            </dd>
          </div>
          <div className="space-y-1 bg-card p-4">
            <dt className="text-xs font-medium text-muted-foreground">Work due now</dt>
            <dd className="font-heading text-lg font-semibold tracking-tight tabular-nums">
              {metrics.jobsDue} jobs
            </dd>
            <dd className="text-xs text-muted-foreground tabular-nums">
              Oldest waiting: {metrics.oldestDueAgeSeconds}s · {metrics.expiredJobLeases}{" "}
              expired leases
            </dd>
          </div>
          <div className="space-y-1 bg-card p-4">
            <dt className="text-xs font-medium text-muted-foreground">
              Uncertain delivery
            </dt>
            <dd
              className={
                metrics.ambiguousDeliveries > 0
                  ? "flex items-center gap-2 font-heading text-lg font-semibold tracking-tight text-warning tabular-nums"
                  : "font-heading text-lg font-semibold tracking-tight tabular-nums"
              }
            >
              <span>{metrics.ambiguousDeliveries} broker messages</span>
              {metrics.ambiguousDeliveries > 0 ? (
                <span className="rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-[11px] font-medium">
                  Needs review
                </span>
              ) : null}
            </dd>
            <dd className="text-xs text-muted-foreground tabular-nums">
              {metrics.ambiguousNotifications} notification emails · reconcile before
              retrying
            </dd>
          </div>
          <div className="space-y-1 bg-card p-4">
            <dt className="text-xs font-medium text-muted-foreground">
              Deletion cleanup
            </dt>
            <dd className="font-heading text-lg font-semibold tracking-tight tabular-nums">
              {metrics.deletionBacklog} accounts pending
            </dd>
            <dd className="text-xs text-muted-foreground tabular-nums">
              Oldest: {metrics.oldestDeletionAgeSeconds}s · {metrics.filesPendingPurge}{" "}
              file purges pending
            </dd>
          </div>
        </dl>
        <p className="text-xs text-muted-foreground">
          A recent heartbeat is at most 60 seconds old. External cron runs are monitored
          by their scheduler; they do not register a persistent worker process.
        </p>
      </section>
      <ListFilters
        path="/admin/jobs"
        prefix="job"
        searchLabel="Job or request reference"
        values={params}
        selects={[
          {
            name: "status",
            label: "Status",
            options: [
              { value: "all", label: "All statuses" },
              ...Object.values(JobStatus).map((value) => ({
                value,
                label: value.toLowerCase(),
              })),
            ],
          },
          {
            name: "type",
            label: "Type",
            options: [
              { value: "all", label: "All types" },
              ...Object.values(JobType).map((value) => ({
                value,
                label: value.toLowerCase().replaceAll("_", " "),
              })),
            ],
          },
        ]}
      />
      <ListResultSummary shown={page.items.length} total={page.total} noun="job" />
      {!page.items.length ? (
        <section className="space-y-1.5 rounded-lg border border-dashed border-border bg-card/60 p-6">
          <h2 className="font-heading text-[15px] font-semibold">No matching jobs</h2>
          <p className="text-sm text-muted-foreground">
            Change the filters to see other background work.
          </p>
        </section>
      ) : (
        <Table scrollLabel="Background jobs">
          <TableHeader>
            <TableRow>
              <TableHead>Type</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Run at</TableHead>
              <TableHead>Attempts</TableHead>
              <TableHead>Last error</TableHead>
              <TableHead>Request</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.map((job) => (
              <TableRow key={job.id}>
                <TableCell className="font-mono text-xs">{job.type}</TableCell>
                <TableCell>
                  <span className="inline-flex h-6 items-center rounded-md border border-border bg-muted/60 px-2 font-mono text-[11px] font-medium text-foreground">
                    {job.status}
                  </span>
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {formatStamp(job.runAt)}
                </TableCell>
                <TableCell className="font-mono text-xs tabular-nums">
                  {job.attemptCount}/{job.maxAttempts}
                </TableCell>
                <TableCell className="max-w-xs text-sm [overflow-wrap:anywhere] whitespace-normal">
                  {job.lastError ?? "—"}
                </TableCell>
                <TableCell className="font-mono text-xs">
                  {job.relatedRequestId ?? "—"}
                </TableCell>
                <TableCell>
                  <div className="flex gap-2">
                    {["FAILED", "RETRYABLE"].includes(job.status) ? (
                      <ConfirmSubmitButton
                        action={retryJobAction}
                        hidden={{ jobId: job.id }}
                        label="Retry"
                        title="Retry this job"
                        description="The job will retry after checking its previous outcome."
                      />
                    ) : null}
                    {["PENDING", "RETRYABLE", "RUNNING"].includes(job.status) ? (
                      <ConfirmSubmitButton
                        action={cancelJobAction}
                        hidden={{ jobId: job.id }}
                        label="Cancel"
                        title="Cancel this job"
                        description="This stops future attempts. An operation already handed to an external provider may still complete; an accepted email cannot be recalled."
                        destructive
                      />
                    ) : null}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <ListNavigation
        path="/admin/jobs"
        filters={{ search: params.search, status: params.status, type: params.type }}
        cursor={params.cursor}
        nextCursor={page.nextCursor}
        label="Job results"
      />
    </>
  );
}
