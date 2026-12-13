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
import { listLegalRuleAdministration } from "@/lib/db/repositories/adminLegalRules";
import { listActiveJurisdictions } from "@/lib/db/repositories/catalog";
import { formatIsoDate } from "@/lib/format/datetime";
import { LEGAL_REVIEW_INTERVAL_DAYS, reviewAge } from "@/lib/catalogue/reviewAge";

export const metadata = { title: "Admin legal rules" };
export default async function AdminLegalRulesPage({
  searchParams,
}: {
  searchParams: Promise<{
    search?: string;
    status?: string;
    jurisdictionId?: string;
    cursor?: string;
  }>;
}) {
  const actor = await requireAdminPage("admin:legalRule:read");
  const filters = await searchParams;
  const [result, jurisdictions] = await Promise.all([
    readListResult(listLegalRuleAdministration(actor, filters)),
    listActiveJurisdictions(),
  ]);
  if (!result.ok) {
    return <ListInputErrorPage title="Legal rules" path="/admin/legal-rules" />;
  }
  const page = result.value;
  const now = new Date();
  const versionLabel =
    filters.status === "review"
      ? "Version to review"
      : filters.status === "scheduled"
        ? "Next publication"
        : filters.status === "published"
          ? "Latest publication to date"
          : filters.status === "draft"
            ? "Latest draft"
            : "Latest version";
  return (
    <>
      <PageHeader
        title="Legal rules"
        description="Compare the version being reviewed with the one in effect. Changes apply on their effective date and leave earlier snapshots intact."
        actions={
          <Button asChild>
            <Link href="/admin/legal-rules/new">Add legal rule</Link>
          </Button>
        }
      />
      <ListFilters
        path="/admin/legal-rules"
        prefix="legal"
        searchLabel="Search legal rules"
        values={{ ...filters, jurisdictionId: filters.jurisdictionId ?? "" }}
        selects={[
          {
            name: "status",
            label: "Show",
            options: [
              { value: "all", label: "All rules" },
              { value: "draft", label: "Has draft" },
              { value: "published", label: "Published by now" },
              { value: "scheduled", label: "Future publication" },
              { value: "inactive", label: "Inactive" },
              { value: "review", label: "Has source or legal review work" },
            ],
          },
          {
            name: "jurisdictionId",
            label: "Jurisdiction",
            options: [
              { value: "", label: "All jurisdictions" },
              ...jurisdictions.map((row) => ({ value: row.id, label: row.name })),
            ],
          },
        ]}
      />
      <div className="space-y-1">
        <ListResultSummary shown={page.items.length} total={page.total} noun="rule" />
        <p className="max-w-prose text-[13px] leading-5 text-muted-foreground">
          {filters.status === "review"
            ? "Each row shows the oldest draft or publication needing review. "
            : filters.status === "published"
              ? "Earlier publications can remain on file after expiry or withdrawal. "
              : ""}
          The {LEGAL_REVIEW_INTERVAL_DAYS}-day source reminder does not change the
          effective date or legal conclusions.
        </p>
      </div>
      {page.items.length ? (
        <Table scrollLabel="Legal rules" reflow>
          <TableHeader>
            <TableRow>
              <TableHead>Law and jurisdiction</TableHead>
              <TableHead>In effect</TableHead>
              <TableHead>{versionLabel}</TableHead>
              <TableHead>Confidence</TableHead>
              <TableHead>Source review</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.map((rule) => {
              const latest = rule.versions[0];
              const path = "/admin/legal-rules/" + rule.id;
              const ruleName = rule.shortName + " (" + rule.jurisdiction.name + ")";
              return (
                <TableRow key={rule.id}>
                  <TableCell className="whitespace-normal">
                    <Link
                      className="inline-block py-1 font-medium underline underline-offset-4"
                      href={path}
                      aria-label={ruleName}
                    >
                      {rule.shortName}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {rule.jurisdiction.name} · {rule.jurisdiction.code}
                    </p>
                  </TableCell>
                  <TableCell mobileLabel="In effect">
                    {rule.effective ? (
                      <Link
                        href={path + "/versions/" + rule.effective.id}
                        className="inline-block py-2 font-medium underline underline-offset-4"
                      >
                        Version {rule.effective.version}
                        <span className="sr-only"> in effect for {ruleName}</span>
                      </Link>
                    ) : rule.isActive ? (
                      "None"
                    ) : (
                      "Inactive"
                    )}
                  </TableCell>
                  <TableCell mobileLabel={versionLabel}>
                    {latest ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {latest.id === rule.effective?.id ? (
                          <span>Version {latest.version}</span>
                        ) : (
                          <Link
                            href={path + "/versions/" + latest.id}
                            className="inline-block py-2 font-medium underline underline-offset-4"
                          >
                            Version {latest.version}
                            <span className="sr-only"> of {ruleName}</span>
                          </Link>
                        )}
                        <PublicationLabel version={latest} now={now} />
                      </div>
                    ) : (
                      "No version"
                    )}
                  </TableCell>
                  <TableCell mobileLabel="Confidence">
                    {latest ? (
                      <>
                        {latest.confidence.toLowerCase()}
                        {latest.requiresLegalReview ? (
                          <p className="mt-1 text-xs font-medium text-warning">
                            Legal review required
                          </p>
                        ) : null}
                      </>
                    ) : (
                      "Unknown"
                    )}
                  </TableCell>
                  <TableCell mobileLabel="Source review">
                    <p>{formatIsoDate(latest?.lastReviewedAt)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {
                        reviewAge(latest?.lastReviewedAt, LEGAL_REVIEW_INTERVAL_DAYS, now)
                          .label
                      }
                    </p>
                    {latest &&
                    (!latest.sourceUrl || !latest.sourceTitle || !latest.reviewedBy) ? (
                      <p className="mt-1 text-sm">Source or reviewer evidence missing</p>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : (
        <div className="space-y-2 border-t py-6">
          <h2 className="text-lg font-semibold">No matching rules</h2>
          <p className="text-sm">Change the filters or create a sourced draft.</p>
        </div>
      )}
      <ListNavigation
        path="/admin/legal-rules"
        filters={{
          search: filters.search,
          status: filters.status,
          jurisdictionId: filters.jurisdictionId,
        }}
        cursor={filters.cursor}
        nextCursor={page.nextCursor}
        label="Legal rule result"
      />
    </>
  );
}
