import Link from "next/link";
import { requireActorOrRedirect } from "@/lib/auth";
import { listOwnedResponses } from "@/lib/db/repositories/responses";
import { getDateFormatter } from "@/app/_lib/datetime";
import { formatIsoDate } from "@/lib/format/datetime";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { MailIcon } from "lucide-react";
import { EmptyState } from "@/components/common/empty-state";
import { StatusLabel } from "@/components/common/status-badge";
import { ListNavigation } from "@/components/common/list-navigation";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RESPONSE_LABELS } from "@/lib/responses/labels";
import { readListResult } from "@/app/_lib/list-result";
import { ListInputErrorPage } from "@/components/common/list-input-error";

export const metadata = { title: "Correspondence" };
export const dynamic = "force-dynamic";

export default async function ResponsesPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string; filter?: string; deleted?: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const params = await searchParams;
  const filter = params.filter ?? "all";
  const result = await readListResult(
    listOwnedResponses(actor, { cursor: params.cursor, filter })
  );
  if (!result.ok) return <ListInputErrorPage title="Correspondence" path="/responses" />;
  const page = result.value;
  const { formatStamp } = await getDateFormatter();
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Correspondence"
        description="Replies across your profiles. Match each message to its request and check what the broker actually said."
        actions={
          <Button asChild variant="outline">
            <Link href="/requests">Open requests</Link>
          </Button>
        }
      />
      {params.deleted === "1" ? (
        <p
          role="status"
          className="rounded-md border border-border bg-card px-3.5 py-2.5 text-sm"
        >
          The reply’s content was erased. Linked request history and separately uploaded
          files remain.
        </p>
      ) : null}
      <nav
        aria-label="Filter correspondence"
        className="flex flex-wrap gap-1 border-y py-2"
      >
        {[
          ["all", "All correspondence"],
          ["review", "Awaiting review"],
          ["unmatched", "Unmatched replies"],
        ].map(([value, label]) => (
          <Button
            key={value}
            asChild
            size="sm"
            variant={filter === value ? "secondary" : "ghost"}
          >
            <Link
              aria-current={filter === value ? "page" : undefined}
              href={value === "all" ? "/responses" : `/responses?filter=${value}`}
            >
              {label}
            </Link>
          </Button>
        ))}
      </nav>
      {page.items.length ? (
        <Table scrollLabel="Broker correspondence" reflow>
          <TableHeader>
            <TableRow>
              <TableHead>Request</TableHead>
              <TableHead>Received</TableHead>
              <TableHead>Reply outcome</TableHead>
              <TableHead>Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.map((row) => (
              <TableRow key={row.id}>
                <TableCell>
                  <span className="font-medium">
                    {row.broker?.legalName ?? "Unmatched reply"}
                  </span>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {row.removalRequest ? (
                      <>
                        {row.removalRequest.profile.displayName} ·{" "}
                        {REQUEST_TYPE_LABELS[row.removalRequest.requestType]}{" "}
                        {row.removalRequest.externalReference ? (
                          <span className="block font-mono">
                            {row.removalRequest.externalReference}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      "Choose the matching request"
                    )}
                  </p>
                </TableCell>
                <TableCell mobileLabel="Received" className="text-muted-foreground">
                  {row.receivedOn
                    ? formatIsoDate(row.receivedOn)
                    : formatStamp(row.receivedAt)}
                </TableCell>
                <TableCell>
                  {row.confirmedAt ? (
                    RESPONSE_LABELS[row.classification]
                  ) : (
                    <StatusLabel tone="progress" label="Awaiting your confirmation" />
                  )}
                </TableCell>
                <TableCell>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/responses/${row.id}`}>
                      {row.removalRequestId ? "Review" : "Match"}
                      <span className="sr-only">
                        {" "}
                        reply from {row.broker?.legalName ?? "an unmatched sender"}
                      </span>
                    </Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <EmptyState
          icon={MailIcon}
          title="No replies in this view"
          description={
            filter === "unmatched"
              ? "No unmatched messages here. Incoming replies without a clear request reference need your help here."
              : filter === "review"
                ? "No replies are waiting for your review on this page. Open all correspondence to check earlier decisions."
                : "Open a request and choose “Record a reply” to add one. If receiving is enabled, replies sent to your private address also appear here."
          }
        />
      )}
      <ListNavigation
        path="/responses"
        label="Correspondence"
        filters={{ filter }}
        cursor={params.cursor}
        nextCursor={page.nextCursor}
      />
    </div>
  );
}
