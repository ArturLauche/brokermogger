import { PageHeader } from "@/components/common/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EditorForm } from "@/components/admin/editor-form";
import { StatusLabel } from "@/components/common/status-badge";
import { ConfirmSubmitButton } from "@/components/common/confirm-submit-button";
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
    grant?: string;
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
        description="Inspect retained events in sequence. Check the hash chain or review temporary access to an account."
        actions={
          <Button variant="outline" asChild>
            <a href="#access">Emergency access · {grants.length} active</a>
          </Button>
        }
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
      <section
        aria-labelledby="audit-check"
        className="grid items-start gap-4 border-y py-4 lg:grid-cols-[minmax(0,1fr)_18rem]"
      >
        <div className="space-y-2">
          <h2 id="audit-check" className="font-heading text-base font-semibold">
            Chain verification
          </h2>
          <div
            role={chain.last?.isValid === false ? "alert" : undefined}
            className={
              chain.last?.isValid === false
                ? "space-y-1 text-sm text-destructive"
                : "space-y-1 text-sm text-muted-foreground"
            }
          >
            {chain.last ? (
              <>
                <p>
                  {chain.last.isValid
                    ? `Checked ${chain.last.checkedCount} retained rows. No inconsistency found.`
                    : `First problem at sequence ${chain.last.problemSequence}: ${chain.last.problemKind}.`}
                </p>
                <p>
                  Completed {formatStamp(chain.last.completedAt)}. Snapshot began{" "}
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
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
      </section>
      <h2 className="font-heading text-base font-semibold" id="events">
        Audit events
      </h2>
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
      ) : (
        <Table scrollLabel="Audit entries" reflow>
          <TableHeader>
            <TableRow>
              <TableHead>Sequence and time</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Resource</TableHead>
              <TableHead>Outcome</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="whitespace-normal">
                  <span className="font-mono text-xs">#{row.sequence.toString()}</span>
                  <span className="block text-xs text-muted-foreground">
                    {formatStamp(row.createdAt)}
                  </span>
                </TableCell>
                <TableCell
                  mobileLabel="Action"
                  className="font-mono text-xs [overflow-wrap:anywhere] whitespace-normal"
                >
                  {row.action}
                </TableCell>
                <TableCell
                  mobileLabel="Resource"
                  className="font-mono text-xs [overflow-wrap:anywhere] whitespace-normal text-muted-foreground"
                >
                  {row.resourceType}
                  {row.resourceId ? ` · ${row.resourceId.slice(0, 8)}` : ""}
                </TableCell>
                <TableCell mobileLabel="Outcome">
                  <StatusLabel
                    label={row.outcome.toLowerCase()}
                    tone={
                      row.outcome === "SUCCESS"
                        ? "success"
                        : row.outcome === "DENIED"
                          ? "warning"
                          : "danger"
                    }
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <ListNavigation
        path="/admin/audit"
        filters={{ search: params.search, outcome: params.outcome }}
        cursor={params.cursor}
        nextCursor={page.nextCursor}
        label="Audit results"
      />

      <section
        id="access"
        aria-labelledby="access-heading"
        tabIndex={-1}
        className="min-w-0 scroll-mt-24 space-y-4 border-t pt-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <div className="space-y-1">
          <h2 id="access-heading" className="font-heading text-lg font-semibold">
            Emergency access
          </h2>
          <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
            A break-glass grant permits limited, audited reads for one account. Decrypting
            identifiers and downloading evidence stay blocked.
          </p>
        </div>
        {params.grant === "created" || params.grant === "revoked" ? (
          <p role="status" className="text-sm font-medium">
            {params.grant === "created" ? "Temporary access granted." : "Grant revoked."}
          </p>
        ) : null}
        <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2 lg:gap-10">
          <section aria-labelledby="grants-heading" className="min-w-0 space-y-3">
            <h3 id="grants-heading" className="font-heading font-semibold">
              Active grants
            </h3>
            {grants.length ? (
              <ul className="divide-y border-y">
                {grants.map((grant) => (
                  <li
                    key={grant.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm [overflow-wrap:anywhere]"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">
                        {grant.adminUserId === actor.userId
                          ? "Your grant"
                          : "Another administrator’s grant"}
                      </span>
                      Account{" "}
                      <span className="font-mono text-xs">
                        {grant.targetUserId ?? "unavailable"}
                      </span>
                      <span className="block text-muted-foreground">
                        Until{" "}
                        {grant.grantExpiresAt ? formatStamp(grant.grantExpiresAt) : "—"}
                      </span>
                    </span>
                    <ConfirmSubmitButton
                      action={revokeBreakGlassAction}
                      hidden={{ grantId: grant.id }}
                      label="Revoke"
                      triggerLabel={
                        "Revoke grant for account " +
                        (grant.targetUserId ?? "unavailable")
                      }
                      title="Revoke this grant?"
                      description={
                        "End this administrator’s temporary access to account " +
                        (grant.targetUserId ?? "unavailable") +
                        ". The audit history remains available."
                      }
                      destructive
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No active grants.</p>
            )}
            <a
              href="#events"
              className="inline-flex min-h-11 items-center text-sm underline underline-offset-4"
            >
              Back to events
            </a>
          </section>
          <section aria-labelledby="new-grant" className="min-w-0 space-y-4">
            <h3 id="new-grant" className="font-heading font-semibold">
              Grant temporary access
            </h3>
            <EditorForm
              key={grants.length}
              initialValues={{ targetUserId: "", durationHours: "1", justification: "" }}
              action={grantBreakGlassAction}
              fields={[
                {
                  name: "targetUserId",
                  label: "Target user ID",
                  required: true,
                  maxLength: 64,
                  description: "Use the account reference to limit access to one user.",
                },
                {
                  name: "durationHours",
                  label: "Duration (hours)",
                  kind: "number",
                  required: true,
                  description: "Choose 1 to 24 hours. Access expires automatically.",
                },
                {
                  name: "justification",
                  label: "Justification",
                  kind: "textarea",
                  required: true,
                  maxLength: 2000,
                  rows: 3,
                  description:
                    "Record why access is necessary in 20 to 2,000 characters. Omit personal details and message content.",
                },
              ]}
              submitLabel="Grant access"
              confirmation={{
                title: "Grant temporary access?",
                description:
                  "You are requesting audited read access. Check the user and expiry before continuing.",
                reviewFields: ["targetUserId", "durationHours"],
              }}
            />
          </section>
        </div>
      </section>
    </>
  );
}
