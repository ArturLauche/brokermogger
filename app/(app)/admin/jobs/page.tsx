import { ConfirmSubmitButton } from "@/components/common/confirm-submit-button";
import { BackgroundRefresh } from "@/components/common/background-refresh";
import { StatusLabel, type StatusTone } from "@/components/common/status-badge";
import {
  reviewedJobFields,
  RETRYABLE_STATUSES,
  CANCELLABLE_STATUSES,
} from "@/lib/admin/jobCommands";
import { can } from "@/lib/permissions/policy";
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

const tones: Record<JobStatus, StatusTone> = {
  PENDING: "neutral",
  RUNNING: "progress",
  COMPLETED: "success",
  RETRYABLE: "warning",
  FAILED: "danger",
  CANCELLED: "neutral",
};

function typeLabel(value: JobType) {
  return value.charAt(0) + value.slice(1).toLowerCase().replaceAll("_", " ");
}

export default async function AdminJobsPage({
  searchParams,
}: {
  searchParams: Promise<{
    search?: string;
    status?: string;
    type?: string;
    cursor?: string;
    error?: string;
    changed?: string;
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
  const manage = can(actor, "admin:job:manage").allowed;
  const uncertain = metrics.ambiguousDeliveries > 0 || metrics.ambiguousNotifications > 0;

  return (
    <>
      <PageHeader
        title="Jobs"
        description="Monitor the worker queue and review individual attempts. Payloads and account details stay private."
        actions={<BackgroundRefresh working={false} message="" />}
      />
      {params.error ? (
        <Alert variant="destructive">
          <AlertTitle>The job could not be changed</AlertTitle>
          <AlertDescription>
            Review the current attempt before trying again. A reschedule, new attempt or
            status change invalidates an earlier review.
          </AlertDescription>
        </Alert>
      ) : null}
      {params.changed === "retry" || params.changed === "cancel" ? (
        <p role="status" className="text-sm font-medium">
          {params.changed === "retry"
            ? "Retry requested. The worker will check the previous outcome."
            : "Job cancelled. An operation already accepted by a provider can still complete."}
        </p>
      ) : null}
      <section className="space-y-3" aria-labelledby="queue-health-heading">
        <h2
          id="queue-health-heading"
          className="font-heading text-[15px] font-semibold tracking-[-0.01em]"
        >
          Queue health
        </h2>
        <dl className="grid gap-4 border-y py-4 min-[360px]:grid-cols-2 xl:grid-cols-4">
          <div className="min-w-0 space-y-1">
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
          <div className="min-w-0 space-y-1">
            <dt className="text-xs font-medium text-muted-foreground">Work due now</dt>
            <dd className="font-heading text-lg font-semibold tracking-tight tabular-nums">
              {metrics.jobsDue} {metrics.jobsDue === 1 ? "job" : "jobs"}
            </dd>
            <dd className="text-xs text-muted-foreground tabular-nums">
              Oldest waiting: {metrics.oldestDueAgeSeconds}s · {metrics.expiredJobLeases}{" "}
              expired leases
            </dd>
          </div>
          <div className="min-w-0 space-y-1">
            <dt className="text-xs font-medium text-muted-foreground">
              Uncertain delivery
            </dt>
            <dd
              className={
                uncertain
                  ? "flex flex-wrap items-center gap-2 font-heading text-lg font-semibold tracking-tight text-warning tabular-nums"
                  : "font-heading text-lg font-semibold tracking-tight tabular-nums"
              }
            >
              <span>{metrics.ambiguousDeliveries} broker messages</span>
              {uncertain ? (
                <span className="rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-[11px] font-medium">
                  Needs review
                </span>
              ) : null}
            </dd>
            <dd className="text-xs text-muted-foreground tabular-nums">
              {metrics.ambiguousNotifications} notification emails
            </dd>
          </div>
          <div className="min-w-0 space-y-1">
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
        {uncertain ? (
          <p className="text-sm font-medium text-warning">
            Reconcile uncertain deliveries with the provider before retrying. An accepted
            message cannot be recalled.
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          A recent heartbeat is at most 60 seconds old. External cron runs are monitored
          by their scheduler; they do not register a persistent worker process.
        </p>
      </section>
      <h2 className="font-heading text-base font-semibold">Background jobs</h2>
      <ListFilters
        path="/admin/jobs"
        prefix="job"
        searchLabel="Job ID or request ID"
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
                label: typeLabel(value),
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
        <Table reflow scrollLabel="Background jobs">
          <TableHeader>
            <TableRow>
              <TableHead>Job and request</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Run at</TableHead>
              <TableHead>Last error</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.map((job) => {
              const title = typeLabel(job.type);
              const retry = manage && RETRYABLE_STATUSES.includes(job.status);
              const cancel = manage && CANCELLABLE_STATUSES.includes(job.status);
              const review = reviewedJobFields(job);
              const detail = title + " · " + formatStamp(job.runAt) + " · " + job.id;
              return (
                <TableRow key={job.id}>
                  <TableCell className="[overflow-wrap:anywhere] whitespace-normal">
                    <p className="font-medium">{title}</p>
                    <p className="font-mono text-xs text-muted-foreground">{job.id}</p>
                    {job.relatedRequestId ? (
                      <p className="text-xs text-muted-foreground">
                        Request <span className="font-mono">{job.relatedRequestId}</span>
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell mobileLabel="Status">
                    <StatusLabel
                      label={job.status.toLowerCase()}
                      tone={tones[job.status]}
                    />
                    <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                      Attempts {job.attemptCount}/{job.maxAttempts}
                    </p>
                  </TableCell>
                  <TableCell
                    mobileLabel="Run at"
                    className="text-sm whitespace-normal text-muted-foreground tabular-nums"
                  >
                    {formatStamp(job.runAt)}
                  </TableCell>
                  <TableCell
                    mobileLabel="Last error"
                    className="max-w-xs text-sm [overflow-wrap:anywhere] whitespace-normal"
                  >
                    {job.lastError ?? "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      {retry ? (
                        <ConfirmSubmitButton
                          action={retryJobAction}
                          hidden={review}
                          triggerLabel={"Retry " + title + " " + job.id}
                          label="Retry"
                          title="Retry this job?"
                          description={detail}
                          consequences={[
                            "Reset the attempt count and make this job due now.",
                            "Reconcile any uncertain delivery before retrying.",
                          ]}
                        />
                      ) : null}
                      {cancel ? (
                        <ConfirmSubmitButton
                          action={cancelJobAction}
                          hidden={review}
                          triggerLabel={"Cancel job " + title + " " + job.id}
                          label="Cancel job"
                          title="Cancel this job?"
                          description={detail}
                          consequences={[
                            "This stops future attempts. A provider operation already in progress may still complete. An accepted email cannot be recalled.",
                          ]}
                          destructive
                        />
                      ) : null}
                      {!cancel && !retry ? (
                        <span className="text-xs text-muted-foreground">No action</span>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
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
