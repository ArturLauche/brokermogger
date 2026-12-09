import Link from "next/link";
import { requireActorOrRedirect } from "@/lib/auth";
import { listOwnedResponses } from "@/lib/db/repositories/responses";
import { getDateFormatter } from "@/app/_lib/datetime";
import { formatIsoDate } from "@/lib/format/datetime";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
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
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Correspondence"
        description="Replies linked to all your profiles. Check each reply, and match any message that arrived at your private reply address to the right request."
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
      <form
        key={filter}
        className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-3.5"
      >
        <div className="space-y-1.5">
          <Label htmlFor="filter" className="text-xs text-muted-foreground">
            Show
          </Label>
          <select
            id="filter"
            name="filter"
            defaultValue={filter}
            className="h-11 rounded-md border border-input bg-card px-3 text-sm md:h-9"
          >
            <option value="all">All correspondence</option>
            <option value="review">Awaiting review</option>
            <option value="unmatched">Unmatched replies</option>
          </select>
        </div>
        <Button variant="secondary">Apply filter</Button>
      </form>
      {page.items.length ? (
        <Table scrollLabel="Broker correspondence">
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
                <TableCell className="font-medium">
                  {row.broker?.legalName ?? "Unmatched reply"}
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {row.receivedOn
                    ? formatIsoDate(row.receivedOn)
                    : formatStamp(row.receivedAt)}
                </TableCell>
                <TableCell>
                  {row.confirmedAt
                    ? RESPONSE_LABELS[row.classification]
                    : "Awaiting your confirmation"}
                </TableCell>
                <TableCell>
                  <Link
                    className="font-medium text-foreground underline underline-offset-4"
                    href={`/responses/${row.id}`}
                  >
                    Review
                    <span className="sr-only">
                      {" "}
                      reply from {row.broker?.legalName ?? "an unmatched sender"}
                    </span>
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <div className="space-y-1.5 rounded-lg border border-dashed border-border bg-card/60 p-6">
          <h2 className="font-heading text-[15px] font-semibold">
            No replies in this view
          </h2>
          <p className="text-sm text-muted-foreground">
            No replies here yet. To add one, open the request and choose “Record a reply”.
            If email receiving is set up on this instance, replies to your private address
            will also appear here.
          </p>
        </div>
      )}
      <nav className="flex gap-3" aria-label="Correspondence pages">
        {params.cursor ? (
          <Button asChild variant="outline">
            <Link href={`/responses?filter=${filter}`}>First page</Link>
          </Button>
        ) : null}
        {page.nextCursor ? (
          <Button asChild variant="outline">
            <Link href={`/responses?filter=${filter}&cursor=${page.nextCursor}`}>
              Next 25 replies
            </Link>
          </Button>
        ) : null}
      </nav>
    </div>
  );
}
