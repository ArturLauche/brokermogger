import { SendIcon } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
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
import { resolveActiveProfileForRequest } from "@/app/_lib/active-profile";
import { requireActorOrRedirect } from "@/lib/auth";
import { listOwnedRequests } from "@/lib/db/repositories/requests";
import { ListNavigation } from "@/components/common/list-navigation";
import { ListFilters } from "@/components/common/list-filters";
import { ListResultSummary } from "@/components/common/list-result-summary";
import { REQUEST_STATUS_LABELS } from "@/components/common/status-badge";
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
  const { active } = await resolveActiveProfileForRequest(actor);
  const params = await searchParams;
  const result = await readListResult(
    listOwnedRequests(actor, active?.id ?? null, params)
  );
  if (!result.ok) return <ListInputErrorPage title="Requests" path="/requests" />;
  const page = result.value;
  // The link from the composer carries a plain decimal count. Anything else
  // in the address is ignored instead of being shown back as if it were a
  // count (see parseCreatedCount for the strict format).
  const created = parseCreatedCount(params.created);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Requests"
        description="All your privacy requests for the active profile, including drafts that have not been sent yet."
        actions={
          <Button asChild>
            <Link href="/requests/new">Start a new request</Link>
          </Button>
        }
      />
      {created ? (
        <Alert className="border-success/30 bg-success/8">
          <AlertDescription>
            {created} draft{created === 1 ? "" : "s"} prepared. Nothing has been sent yet
            — review and approve each draft before submitting it.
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
      <ListResultSummary shown={page.items.length} total={page.total} noun="request" />
      {page.items.length === 0 ? (
        <EmptyState
          icon={SendIcon}
          title={
            params.search ||
            (params.status && params.status !== "all") ||
            (params.requestType && params.requestType !== "all") ||
            params.cursor
              ? "No matching requests"
              : "No requests yet"
          }
          description={
            params.search ||
            (params.status && params.status !== "all") ||
            (params.requestType && params.requestType !== "all") ||
            params.cursor
              ? "Try a different search or filter. Your existing requests are unchanged."
              : "You have not started a request yet. Prepare a draft, check the exact message, and approve it before anything is sent."
          }
          action={
            <Button asChild>
              <Link href="/requests/new">Start a new request</Link>
            </Button>
          }
        />
      ) : (
        <Table scrollLabel="Privacy requests">
          <TableHeader>
            <TableRow>
              <TableHead>Broker</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Reply expected by</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.map((request) => (
              <TableRow key={request.id}>
                <TableCell>
                  <Link
                    className="font-medium text-foreground underline underline-offset-4"
                    href={`/requests/${request.id}`}
                  >
                    {request.broker.legalName}
                  </Link>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {REQUEST_TYPE_LABELS[request.requestType]}
                </TableCell>
                <TableCell>
                  <StatusBadge kind="request" status={request.status} />
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {request.deadlineOn
                    ? `${request.deadlineOn.toISOString().slice(0, 10)}${request.deadlineIsEstimate ? " (estimate)" : ""}`
                    : "Not recorded"}
                </TableCell>
                <TableCell>
                  {request.status === "AWAITING_USER_APPROVAL" ||
                  request.status === "MANUAL_REVIEW_REQUIRED" ? (
                    <Link
                      className="font-medium text-foreground underline underline-offset-4"
                      href={`/requests/${request.id}/review`}
                    >
                      Review
                    </Link>
                  ) : (
                    <Link
                      className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
                      href={`/requests/${request.id}`}
                    >
                      Open
                    </Link>
                  )}
                </TableCell>
              </TableRow>
            ))}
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
