import Link from "next/link";
import { readListResult } from "@/app/_lib/list-result";
import { ListInputErrorPage } from "@/components/common/list-input-error";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListFilters } from "@/components/common/list-filters";
import { ListNavigation } from "@/components/common/list-navigation";
import { ListResultSummary } from "@/components/common/list-result-summary";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireAdminPage } from "@/app/_lib/admin-page";
import { listBrokerAdministration } from "@/lib/db/repositories/adminBrokers";

export const metadata = { title: "Admin brokers" };
export default async function AdminBrokersPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string; status?: string; cursor?: string }>;
}) {
  const actor = await requireAdminPage("admin:broker:read");
  const filters = await searchParams;
  const result = await readListResult(listBrokerAdministration(actor, filters));
  if (!result.ok) {
    return <ListInputErrorPage title="Brokers" path="/admin/brokers" />;
  }
  const page = result.value;
  return (
    <>
      <PageHeader
        title="Brokers"
        description="Review public sources and contact methods. The broker switch alone cannot enable delivery."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/admin/brokers/germany">Germany postal routes</Link>
            </Button>
            <Button asChild>
              <Link href="/admin/brokers/new">Add broker</Link>
            </Button>
          </>
        }
      />
      <ListFilters
        path="/admin/brokers"
        prefix="broker"
        searchLabel="Search brokers"
        values={filters}
        selects={[
          {
            name: "status",
            label: "Show",
            options: [
              { value: "all", label: "All brokers" },
              { value: "sending", label: "Sending enabled" },
              { value: "unverified", label: "Needs verification" },
              { value: "inactive", label: "Inactive" },
              { value: "real_drafts", label: "Inactive real drafts" },
              { value: "stale", label: "Source review due or missing" },
            ],
          },
        ]}
      />
      <ListResultSummary shown={page.items.length} total={page.total} noun="broker" />
      {page.items.length ? (
        <Table scrollLabel="Broker administration results" reflow>
          <TableHeader>
            <TableRow>
              <TableHead>Broker</TableHead>
              <TableHead>Source review</TableHead>
              <TableHead>Request options</TableHead>
              <TableHead>Broker switch</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.map((broker) => (
              <TableRow key={broker.id}>
                <TableCell>
                  <Link
                    className="inline-block py-2 font-medium underline underline-offset-4"
                    href={`/admin/brokers/${broker.id}`}
                  >
                    {broker.legalName}
                  </Link>
                  {broker.isDemoData ? (
                    <Badge variant="outline" className="ml-2">
                      Demo
                    </Badge>
                  ) : null}
                  <p className="text-xs text-muted-foreground capitalize">
                    {broker.category.toLowerCase().replaceAll("_", " ")}
                  </p>
                </TableCell>
                <TableCell mobileLabel="Source review">
                  <StatusBadge
                    kind="brokerVerification"
                    status={broker.verificationStatus}
                  />
                  <p className="mt-1 text-sm text-muted-foreground">
                    {broker.readiness.reviewed.label}
                  </p>
                  {broker.readiness.warnings.length ? (
                    <p className="mt-1 text-sm">Source review due</p>
                  ) : null}
                </TableCell>
                <TableCell mobileLabel="Request options" className="whitespace-normal">
                  {broker.readiness.label}
                </TableCell>
                <TableCell mobileLabel="Broker switch">
                  <Badge
                    variant={broker.productionSendingEnabled ? "secondary" : "outline"}
                  >
                    {broker.productionSendingEnabled
                      ? "Sending enabled"
                      : "Sending disabled"}
                  </Badge>
                  {!broker.isActive ? (
                    <p className="mt-1 text-xs text-muted-foreground">Inactive</p>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <div className="space-y-2 border-t py-6">
          <h2 className="text-lg font-semibold">No matching brokers</h2>
          <p className="text-sm">Change the filters or add a sourced entry.</p>
        </div>
      )}
      <ListNavigation
        path="/admin/brokers"
        filters={{ search: filters.search, status: filters.status }}
        cursor={filters.cursor}
        nextCursor={page.nextCursor}
        label="Broker result"
      />
    </>
  );
}
