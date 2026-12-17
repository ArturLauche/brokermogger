import { ArrowUpRightIcon, SendIcon } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/common/empty-state";
import { LinkPending } from "@/components/common/link-pending";
import { PageHeader } from "@/components/common/page-header";
import { getDateFormatter } from "@/app/_lib/datetime";
import { formatIsoDate } from "@/lib/format/datetime";
import { isAwaitingDraftReview } from "@/lib/requests/actionAvailability";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getWorkspaceProfileForRender } from "@/app/_lib/active-profile";
import { requireActorOrRedirect } from "@/lib/auth";
import { listOwnedRequests } from "@/lib/db/repositories/requests";
import { ListNavigation } from "@/components/common/list-navigation";
import { ListFilters } from "@/components/common/list-filters";
import { ListResultSummary } from "@/components/common/list-result-summary";
import { StatusBadge, REQUEST_STATUS_LABELS } from "@/components/common/status-badge";
import { parseCreatedCount } from "@/lib/requests/createdCount";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { readListResult } from "@/app/_lib/list-result";
import { ListInputErrorPage } from "@/components/common/list-input-error";

export const metadata = { title: "Requests" };
export const dynamic = "force-dynamic";

export default async function RequestsPage({
  searchParams,
}: {
  searchParams: Promise<{
    created?: string;
    search?: string;
    status?: string;
    requestType?: string;
    cursor?: string;
  }>;
}) {
  const actor = await requireActorOrRedirect();
  const { active } = await getWorkspaceProfileForRender(actor);
  const params = await searchParams;
  const result = await readListResult(
    listOwnedRequests(actor, active?.id ?? null, params)
  );
  if (!result.ok) return <ListInputErrorPage title="Requests" path="/requests" />;
  const page = result.value;
  const { formatDate } = await getDateFormatter();
  const filtered = Boolean(
    params.search ||
    (params.status && params.status !== "all") ||
    (params.requestType && params.requestType !== "all") ||
    params.cursor
  );

  // The link from the composer carries a plain decimal count. Anything else
  // in the address is ignored instead of being shown back as if it were a
  // count (see parseCreatedCount for the strict format).
  const created = parseCreatedCount(params.created);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Requests"
        description={
          active
            ? `Requests and unsent drafts for ${active.displayName}.`
            : "Track drafts, submissions and broker replies."
        }
        actions={
          <Button asChild>
            <Link href="/requests/new">
              <LinkPending>Start a new request</LinkPending>
            </Link>
          </Button>
        }
      />
      {created ? (
        <Alert role="status" className="border-success/30 bg-success/8">
          <AlertDescription>
            {created} draft{created === 1 ? "" : "s"} prepared. Nothing has been sent yet.
            Review and approve each draft before submitting it.
          </AlertDescription>
        </Alert>
      ) : null}
      <ListFilters
        path="/requests"
        prefix="request"
        searchLabel="Broker name or request reference"
        values={params}
        selects={[
          {
            name: "status",
            label: "Status",
            options: [
              { value: "all", label: "All statuses" },
              { value: "attention", label: "Needs attention" },
              ...Object.entries(REQUEST_STATUS_LABELS).map(([value, label]) => ({
                value,
                label,
              })),
            ],
          },
          {
            name: "requestType",
            label: "Request type",
            options: [
              { value: "all", label: "All types" },
              ...Object.entries(REQUEST_TYPE_LABELS).map(([value, label]) => ({
                value,
                label,
              })),
            ],
          },
        ]}
      />
      {params.status === "attention" && (
        <p className="text-sm text-muted-foreground">
          Replies first, then verification and deadline tasks, followed by other open
          work. Request statuses stay unchanged.
        </p>
      )}
      <ListResultSummary shown={page.items.length} total={page.total} noun="request" />
      {page.items.length === 0 ? (
        <EmptyState
          icon={SendIcon}
          title={filtered ? "No matching requests" : "No requests yet"}
          description={
            filtered
              ? "Try a different search or filter. Your existing requests are unchanged."
              : "Start a draft, check the exact message and approve it before submission."
          }
          action={
            filtered ? (
              <Button asChild variant="outline">
                <Link href="/requests">
                  <LinkPending>Show all requests</LinkPending>
                </Link>
              </Button>
            ) : (
              <Button asChild>
                <Link href="/requests/new">
                  <LinkPending>Start a new request</LinkPending>
                </Link>
              </Button>
            )
          }
        />
      ) : (
        <Table scrollLabel="Privacy requests" reflow>
          <TableHeader>
            <TableRow>
              <TableHead>Broker</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Response target</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.map((request) => {
              const reply =
                "pendingReplyId" in request && typeof request.pendingReplyId === "string"
                  ? request.pendingReplyId
                  : null;
              const review = !reply && isAwaitingDraftReview(request.status);
              const rowId = `broker-${request.id}`;
              const path = `/requests/${request.id}`;
              return (
                <TableRow key={request.id}>
                  <TableCell className="@min-[44rem]:max-w-[17rem]">
                    <Link
                      id={rowId}
                      className="font-medium underline-offset-4 hover:underline"
                      href={path}
                    >
                      {request.broker.legalName}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      Created{" "}
                      <time dateTime={request.createdAt.toISOString()}>
                        {formatDate(request.createdAt)}
                      </time>
                    </span>
                  </TableCell>
                  <TableCell mobileLabel="Type">
                    {REQUEST_TYPE_LABELS[request.requestType]}
                  </TableCell>
                  <TableCell>
                    <StatusBadge kind="request" status={request.status} />
                  </TableCell>
                  <TableCell
                    mobileLabel="Response target"
                    className="text-[13px] text-muted-foreground"
                  >
                    {request.deadlineOn ? (
                      <>
                        <time
                          className="font-mono text-foreground"
                          dateTime={formatIsoDate(request.deadlineOn)}
                        >
                          {formatIsoDate(request.deadlineOn)}
                        </time>
                        {request.deadlineIsEstimate && " (estimate)"}
                      </>
                    ) : (
                      "Not recorded"
                    )}
                  </TableCell>
                  <TableCell className="@min-[44rem]:text-right">
                    <Button size="sm" variant={review ? "outline" : "ghost"} asChild>
                      <Link
                        href={
                          reply ? `/responses/${reply}` : review ? `${path}/review` : path
                        }
                        aria-describedby={rowId}
                      >
                        {reply ? "Review reply" : review ? "Review" : "Open"}
                        <ArrowUpRightIcon aria-hidden="true" />
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <ListNavigation
        path="/requests"
        filters={{
          search: params.search,
          status: params.status,
          requestType: params.requestType,
        }}
        cursor={params.cursor}
        nextCursor={page.nextCursor}
        label="Request results"
      />
    </div>
  );
}
