import Link from "next/link";
import { ListNavigation } from "@/components/common/list-navigation";
import { AdminBackLink } from "@/components/admin/admin-back-link";
import { PublicationLabel } from "@/components/admin/publication-label";
import { notFound } from "next/navigation";
import { EditorForm } from "@/components/admin/editor-form";
import { ListInputErrorPage } from "@/components/common/list-input-error";
import { PageHeader } from "@/components/common/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireAdminPage } from "@/app/_lib/admin-page";
import { isAppError } from "@/lib/core/errors";
import { getLegalRuleAdministration } from "@/lib/db/repositories/adminLegalRules";
import { formatIsoDate, formatUtcStamp } from "@/lib/format/datetime";
import { entityIdSchema } from "@/lib/validation/ids";
import { updateLegalRuleAction, deactivateLegalRuleAction } from "../actions";
import { legalMetadataFields } from "../fields";

export const metadata = { title: "Legal rule history" };
export default async function LegalRuleHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; cursor?: string }>;
}) {
  const actor = await requireAdminPage("admin:legalRule:read");
  const filters = await searchParams;
  const parsedId = entityIdSchema.safeParse((await params).id);
  if (!parsedId.success) notFound();
  let result;
  try {
    result = await getLegalRuleAdministration(actor, {
      legalRuleId: parsedId.data,
      cursor: filters.cursor,
    });
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    if (isAppError(error) && error.code === "VALIDATION_FAILED")
      return (
        <ListInputErrorPage
          title="Legal rule history"
          path={`/admin/legal-rules/${encodeURIComponent(parsedId.data)}`}
        />
      );
    throw error;
  }
  const { legalRule, versions, effective } = result;
  const path = "/admin/legal-rules/" + legalRule.id;
  const scope = {
    legalRuleId: legalRule.id,
    expectedUpdatedAt: legalRule.updatedAt.toISOString(),
  };
  const now = result.asOf;
  return (
    <>
      <PageHeader
        breadcrumb={
          <AdminBackLink href="/admin/legal-rules" label="Back to legal rules" />
        }
        title={legalRule.shortName}
        description={legalRule.jurisdiction.name + " · " + legalRule.lawName}
      />
      {filters.saved === "details" ? (
        <p role="status" className="text-sm">
          Rule details saved.
        </p>
      ) : null}
      {filters.saved === "inactive" ? (
        <p role="status" className="text-sm">
          Rule deactivated. Published history and existing snapshots are preserved.
        </p>
      ) : null}
      <section className="min-w-0 space-y-3" aria-labelledby="legal-history">
        <h2 id="legal-history" className="font-heading text-lg font-semibold">
          Version history
        </h2>
        <p className="text-sm text-muted-foreground">
          Open a version to check the saved preview, edit a draft or start a correction.
          Published text stays unchanged.
        </p>
        {versions.items.length ? (
          <Table scrollLabel="Legal version history" reflow>
            <TableHeader>
              <TableRow>
                <TableHead>Version</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Effective period</TableHead>
                <TableHead>Reviewed</TableHead>
                <TableHead>Review notes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.items.map((version) => (
                <TableRow key={version.id}>
                  <TableCell>
                    <Link
                      className="inline-block py-2 font-medium underline underline-offset-4"
                      href={path + "/versions/" + version.id}
                    >
                      Version {version.version}
                    </Link>
                  </TableCell>
                  <TableCell mobileLabel="Status">
                    <PublicationLabel version={version} now={now} />
                    {effective?.id === version.id ? (
                      <p className="mt-1 text-xs font-medium">In effect</p>
                    ) : null}
                    {version.requiresLegalReview ? (
                      <p className="mt-1 text-xs">Legal review required</p>
                    ) : null}
                  </TableCell>
                  <TableCell mobileLabel="Effective period">
                    <p>{formatUtcStamp(version.effectiveFrom)}</p>
                    {version.effectiveUntil ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Until {formatUtcStamp(version.effectiveUntil)}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell mobileLabel="Reviewed">
                    {formatIsoDate(version.lastReviewedAt)}
                  </TableCell>
                  <TableCell
                    mobileLabel="Review notes"
                    className="max-w-sm whitespace-normal"
                  >
                    {version.changeNotes || "No review notes yet"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm">No versions yet.</p>
        )}
        <ListNavigation
          path={path}
          filters={{}}
          cursor={filters.cursor}
          nextCursor={versions.nextCursor}
          label="Legal version"
        />
      </section>
      <div className="grid items-start gap-6 border-t pt-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.55fr)] lg:gap-10">
        <section className="space-y-4" aria-labelledby="rule-details">
          <h2 id="rule-details" className="text-lg font-semibold">
            Rule details
          </h2>
          <p className="text-sm text-muted-foreground">
            The key <code className="text-foreground">{legalRule.key}</code> and
            jurisdiction are fixed. Create another rule for a different jurisdiction.
          </p>
          <EditorForm
            key={scope.expectedUpdatedAt}
            action={updateLegalRuleAction}
            initialValues={{
              ...scope,
              lawName: legalRule.lawName,
              shortName: legalRule.shortName,
              description: legalRule.description ?? "",
              basis: legalRule.basis,
              frameworkKey: legalRule.frameworkKey,
            }}
            fields={legalMetadataFields}
          />
        </section>
        <section
          className="min-w-0 space-y-4 border-t pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6"
          aria-labelledby="rule-availability"
        >
          <h2 id="rule-availability" className="font-heading text-lg font-semibold">
            Availability
          </h2>
          <p className="text-sm leading-6">
            {effective ? (
              <>
                <Link
                  className="font-medium underline underline-offset-4"
                  href={path + "/versions/" + effective.id}
                >
                  Version {effective.version}
                </Link>{" "}
                is in effect. Future versions apply only at their scheduled time.
              </>
            ) : legalRule.isActive ? (
              "Enabled, with no version currently in effect. Check the effective dates and jurisdiction."
            ) : (
              "Inactive. Publish a reviewed draft to enable this rule."
            )}
          </p>
          {legalRule.isActive && (
            <EditorForm
              key={scope.expectedUpdatedAt}
              action={deactivateLegalRuleAction}
              initialValues={scope}
              fields={[]}
              submitLabel="Deactivate legal rule"
              confirmation={{
                title: "Deactivate this legal rule?",
                description:
                  "No version of this rule will be available for new requests, including scheduled versions. Existing letters and history remain on file. Affected approvals may require a new review.",
              }}
            />
          )}
        </section>
      </div>
    </>
  );
}
