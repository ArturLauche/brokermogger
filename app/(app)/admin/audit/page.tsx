import { PageHeader } from "@/components/common/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  getAdminAudit,
  listBreakGlass,
  getAdminAuditVerification,
} from "@/lib/admin/service";
import { requireAdminPage } from "@/app/_lib/admin-page";
import { getDateFormatter } from "@/app/_lib/datetime";
import { ListFilters } from "@/components/common/list-filters";
import { ListNavigation } from "@/components/common/list-navigation";
import { ListResultSummary } from "@/components/common/list-result-summary";
import { SubmitButton } from "@/components/common/submit-button";
import { readListResult } from "@/app/_lib/list-result";
import { ListInputErrorPage } from "@/components/common/list-input-error";

import {
  grantBreakGlassAction,
  revokeBreakGlassAction,
  requestAuditCheckAction,
} from "../actions";

export const metadata = { title: "Admin audit" };

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    search?: string;
    outcome?: string;
    cursor?: string;
    check?: string;
  }>;
}) {
  const actor = await requireAdminPage("admin:audit:read");
  const { formatStamp } = await getDateFormatter();
  const params = await searchParams;
  const result = await readListResult(
    Promise.all([
      getAdminAudit(actor, params),
      getAdminAuditVerification(actor),
      listBreakGlass(actor),
    ])
  );
  if (!result.ok) return <ListInputErrorPage title="Audit" path="/admin/audit" />;
  const [page, chain, grants] = result.value;
  const { error } = params;

  return (
    <>
      <PageHeader
        title="Audit"
        description="Append-only hash chain. Metadata is scrubbed before storage."
      />
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>
            {error === "verification"
              ? "Verification could not be queued"
              : "The grant could not be changed"}
          </AlertTitle>
          <AlertDescription>
            {error === "verification"
              ? "Reload the queue status and try again."
              : "Check the target, justification and current grant status. Justification must be at least 20 characters."}
          </AlertDescription>
        </Alert>
      ) : null}
      {params.check === "requested" ? (
        <Alert role="status">
          <AlertTitle>Verification requested</AlertTitle>
          <AlertDescription>
            The worker checks a consistent view of retained rows. Refresh this page after
            it finishes.
          </AlertDescription>
        </Alert>
      ) : null}
      <Alert variant={chain.last?.isValid === false ? "destructive" : "default"}>
        <AlertTitle>Chain verification</AlertTitle>
        <AlertDescription>
          {chain.last ? (
            <>
              <p>
                {chain.last.isValid
                  ? `Checked ${chain.last.checkedCount} retained rows. No inconsistency found.`
                  : `First problem at sequence ${chain.last.problemSequence}: ${chain.last.problemKind}.`}
              </p>
              <p>
                Completed {formatStamp(chain.last.completedAt)}; snapshot began{" "}
                {formatStamp(chain.last.startedAt)}.{" "}
                {chain.last.lastSequence
                  ? `Snapshot ends at sequence ${chain.last.lastSequence}.`
                  : "The retained log was empty."}
              </p>
              {chain.last.anchorHash ? (
                <p>
                  The first retained row begins at an existing retention anchor. Deleted
                  history is not reverified.
                </p>
              ) : null}
            </>
          ) : (
            "No completed verification yet."
          )}
        </AlertDescription>
      </Alert>
      <div className="flex flex-wrap items-center gap-3">
        <form action={requestAuditCheckAction}>
          <SubmitButton
            pendingText="Queuing…"
            disabled={
              chain.job?.status === "RUNNING" ||
              (!!chain.job &&
                ["PENDING", "RETRYABLE"].includes(chain.job.status) &&
                chain.job.attemptCount < chain.job.maxAttempts &&
                chain.job.runAt <= new Date())
            }
          >
            Check now
          </SubmitButton>
        </form>
        <Button variant="outline" asChild>
          <a href="/admin/audit">Refresh status</a>
        </Button>
        <p className="text-sm text-muted-foreground" role="status">
          {chain.job?.status === "RUNNING"
            ? "Verification is running."
            : chain.job && ["PENDING", "RETRYABLE"].includes(chain.job.status)
              ? `Next check: ${formatStamp(chain.job.runAt)}.`
              : chain.job?.status === "FAILED"
                ? "The last attempt failed. Request a new check."
                : "Checks run in the background, including a daily scheduled pass."}
        </p>
      </div>

      <ListFilters
        path="/admin/audit"
        prefix="audit"
        searchLabel="Action or resource type"
        values={params}
        selects={[
          {
            name: "outcome",
            label: "Outcome",
            options: [
              { value: "all", label: "All outcomes" },
              { value: "SUCCESS", label: "Success" },
              { value: "DENIED", label: "Denied" },
              { value: "ERROR", label: "Error" },
            ],
          },
        ]}
      />
      <ListResultSummary
        shown={page.items.length}
        total={page.total}
        noun="event"
        order="Newest sequence first"
      />
      {!page.items.length ? (
        <section className="space-y-1.5 rounded-lg border border-dashed border-border bg-card/60 p-6">
          <h2 className="font-heading text-[15px] font-semibold">
            No matching audit entries
          </h2>
          <p className="text-sm text-muted-foreground">
            Change the filters to review other events.
          </p>
        </section>
      ) : null}

      <Table scrollLabel="Audit entries">
        <TableHeader>
          <TableRow>
            <TableHead>Time</TableHead>
            <TableHead>Action</TableHead>
            <TableHead>Resource</TableHead>
            <TableHead>Outcome</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {page.items.map((row) => (
            <TableRow key={row.id}>
              <TableCell className="font-mono text-xs text-muted-foreground">
                {formatStamp(row.createdAt)}
              </TableCell>
              <TableCell className="font-mono text-xs">{row.action}</TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">
                {row.resourceType}
                {row.resourceId ? ` ${row.resourceId.slice(0, 8)}` : ""}
              </TableCell>
              <TableCell>
                <span
                  className={
                    row.outcome === "SUCCESS"
                      ? "inline-flex h-6 items-center rounded-md border border-success/25 bg-success/10 px-2 font-mono text-[11px] font-medium text-success"
                      : row.outcome === "DENIED"
                        ? "inline-flex h-6 items-center rounded-md border border-warning/30 bg-warning/10 px-2 font-mono text-[11px] font-medium text-warning"
                        : "inline-flex h-6 items-center rounded-md border border-destructive/30 bg-destructive/10 px-2 font-mono text-[11px] font-medium text-destructive"
                  }
                >
                  {row.outcome}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <ListNavigation
        path="/admin/audit"
        filters={{ search: params.search, outcome: params.outcome }}
        cursor={params.cursor}
        nextCursor={page.nextCursor}
        label="Audit results"
      />

      <section className="flex max-w-[680px] flex-col gap-4 rounded-lg border border-border bg-card p-5">
        <div className="space-y-1">
          <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">
            Break-glass
          </h2>
          <p className="text-xs leading-5 text-muted-foreground">
            Decrypting identifiers and downloading evidence stay blocked even with a
            grant.
          </p>
        </div>
        <form action={grantBreakGlassAction} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="targetUserId">Target user id</Label>
            <Input id="targetUserId" name="targetUserId" required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="justification">Justification</Label>
            <Textarea
              id="justification"
              name="justification"
              required
              minLength={20}
              rows={3}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="durationHours">Duration (hours)</Label>
            <Input
              id="durationHours"
              name="durationHours"
              type="number"
              min={1}
              max={24}
              defaultValue={1}
            />
          </div>
          <Button type="submit" className="self-start">
            Grant access
          </Button>
        </form>
        {grants.map((grant) => (
          <form
            key={grant.id}
            action={revokeBreakGlassAction}
            className="flex flex-wrap items-center justify-between gap-3 text-sm [overflow-wrap:anywhere]"
          >
            <span>
              {grant.targetUserId} until{" "}
              {grant.grantExpiresAt ? formatStamp(grant.grantExpiresAt) : "—"}
            </span>
            <input type="hidden" name="grantId" value={grant.id} />
            <Button type="submit" variant="outline" size="sm">
              Revoke
            </Button>
          </form>
        ))}
      </section>
    </>
  );
}
