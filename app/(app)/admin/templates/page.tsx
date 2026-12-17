import Link from "next/link";
import { readListResult } from "@/app/_lib/list-result";
import { ListInputErrorPage } from "@/components/common/list-input-error";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { ListFilters } from "@/components/common/list-filters";
import { ListNavigation } from "@/components/common/list-navigation";
import { ListResultSummary } from "@/components/common/list-result-summary";
import { PublicationLabel } from "@/components/admin/publication-label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireAdminPage } from "@/app/_lib/admin-page";
import { listTemplateAdministration } from "@/lib/db/repositories/adminTemplates";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";

export const metadata = { title: "Admin request templates" };
export default async function AdminTemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string; status?: string; cursor?: string }>;
}) {
  const actor = await requireAdminPage("admin:template:read");
  const filters = await searchParams;
  const result = await readListResult(listTemplateAdministration(actor, filters));
  if (!result.ok) {
    return <ListInputErrorPage title="Request templates" path="/admin/templates" />;
  }
  const page = result.value;
  const filtered = filters.status === "draft" || filters.status === "published";
  return (
    <>
      <PageHeader
        title="Request templates"
        description="Inspect the saved letter for a request type, channel and jurisdiction. Publishing a template does not approve any request."
        actions={
          <Button asChild>
            <Link href="/admin/templates/new">Add template</Link>
          </Button>
        }
      />
      <ListFilters
        path="/admin/templates"
        prefix="template"
        searchLabel="Search templates"
        values={filters}
        selects={[
          {
            name: "status",
            label: "Show",
            options: [
              { value: "all", label: "All templates" },
              { value: "draft", label: "Has draft" },
              { value: "published", label: "Active published templates" },
              { value: "inactive", label: "Inactive" },
            ],
          },
        ]}
      />
      <ListResultSummary shown={page.items.length} total={page.total} noun="template" />
      {page.items.length ? (
        <Table scrollLabel="Request templates" reflow>
          <TableHeader>
            <TableRow>
              <TableHead>Template</TableHead>
              <TableHead>Request and channel</TableHead>
              <TableHead>Jurisdiction</TableHead>
              <TableHead>Entry</TableHead>
              <TableHead>{filtered ? "Matching version" : "Latest version"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.map((template) => {
              const version = template.versions[0];
              const path = `/admin/templates/${template.id}`;
              return (
                <TableRow key={template.id}>
                  <TableCell className="whitespace-normal">
                    <Link
                      className="inline-block py-1 font-medium underline underline-offset-4"
                      href={path}
                    >
                      {template.name}
                    </Link>
                    <p className="font-mono text-xs text-muted-foreground">
                      {template.key}
                    </p>
                  </TableCell>
                  <TableCell mobileLabel="Request and channel">
                    {REQUEST_TYPE_LABELS[template.requestType]}
                    <p className="text-xs text-muted-foreground">
                      {template.channel.toLowerCase().replaceAll("_", " ")}
                    </p>
                  </TableCell>
                  <TableCell mobileLabel="Jurisdiction">
                    {template.jurisdiction?.code ?? "Generic"}
                  </TableCell>
                  <TableCell mobileLabel="Entry">
                    {!template.isActive
                      ? "Inactive"
                      : template.jurisdiction?.isActive === false
                        ? "Jurisdiction inactive"
                        : "Enabled"}
                  </TableCell>
                  <TableCell
                    mobileLabel={filtered ? "Matching version" : "Latest version"}
                  >
                    {version ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={path + "/versions/" + version.id}
                          className="inline-block py-2 font-medium underline underline-offset-4"
                        >
                          Version {version.version}
                          <span className="sr-only"> of {template.name}</span>
                        </Link>
                        <PublicationLabel version={version} />
                      </div>
                    ) : (
                      "No version"
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : (
        <div className="space-y-2 border-t py-6">
          <h2 className="text-lg font-semibold">No matching templates</h2>
          <p className="text-sm">Change the filters or create a draft.</p>
        </div>
      )}
      <ListNavigation
        path="/admin/templates"
        filters={{ search: filters.search, status: filters.status }}
        cursor={filters.cursor}
        nextCursor={page.nextCursor}
        label="Template result"
      />
    </>
  );
}
