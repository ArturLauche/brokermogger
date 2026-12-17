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
import { getTemplateAdministration } from "@/lib/db/repositories/adminTemplates";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { entityIdSchema } from "@/lib/validation/ids";
import { updateTemplateAction, deactivateTemplateAction } from "../actions";
import { templateMetadataFields } from "../fields";

export const metadata = { title: "Request template history" };
export default async function TemplateHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; cursor?: string }>;
}) {
  const actor = await requireAdminPage("admin:template:read");
  const filters = await searchParams;
  const parsedId = entityIdSchema.safeParse((await params).id);
  if (!parsedId.success) notFound();
  let result;
  try {
    result = await getTemplateAdministration(actor, {
      templateId: parsedId.data,
      cursor: filters.cursor,
    });
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    if (isAppError(error) && error.code === "VALIDATION_FAILED")
      return (
        <ListInputErrorPage
          title="Request template history"
          path={`/admin/templates/${encodeURIComponent(parsedId.data)}`}
        />
      );
    throw error;
  }
  const { template, versions } = result;
  const published = template.versions[0];
  const path = "/admin/templates/" + template.id;
  const scope = {
    templateId: template.id,
    expectedUpdatedAt: template.updatedAt.toISOString(),
  };
  return (
    <>
      <PageHeader
        breadcrumb={<AdminBackLink href="/admin/templates" label="Back to templates" />}
        title={template.name}
        description={`${REQUEST_TYPE_LABELS[template.requestType]} · ${template.channel.toLowerCase().replaceAll("_", " ")} · ${template.jurisdiction?.name ?? "Generic"}`}
      />
      {filters.saved === "details" ? (
        <p role="status" className="text-sm">
          Template details saved.
        </p>
      ) : null}
      {filters.saved === "inactive" ? (
        <p role="status" className="text-sm">
          Template deactivated. Existing snapshots and history are preserved.
        </p>
      ) : null}
      <section className="min-w-0 space-y-3" aria-labelledby="template-history">
        <h2 id="template-history" className="font-heading text-lg font-semibold">
          Version history
        </h2>
        <p className="text-sm text-muted-foreground">
          Open a version to check the saved preview, edit a draft or start a correction.
          Published text stays unchanged.
        </p>
        {versions.items.length ? (
          <Table scrollLabel="Template version history" reflow>
            <TableHeader>
              <TableRow>
                <TableHead>Version</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Language</TableHead>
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
                    <PublicationLabel version={version} />
                  </TableCell>
                  <TableCell mobileLabel="Language">{version.locale}</TableCell>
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
          label="Template history"
        />
      </section>
      <div className="grid items-start gap-6 border-t pt-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.55fr)] lg:gap-10">
        <section className="space-y-4" aria-labelledby="template-details">
          <h2 id="template-details" className="text-lg font-semibold">
            Template details
          </h2>
          <p className="text-sm text-muted-foreground">
            The key <code className="text-foreground">{template.key}</code> and request
            scope are fixed. Create another template to change the channel, request type
            or jurisdiction.
          </p>
          <EditorForm
            key={scope.expectedUpdatedAt}
            action={updateTemplateAction}
            initialValues={{
              ...scope,
              name: template.name,
              description: template.description ?? "",
            }}
            fields={templateMetadataFields}
          />
        </section>
        <section
          className="min-w-0 space-y-4 border-t pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6"
          aria-labelledby="template-availability"
        >
          <h2 id="template-availability" className="font-heading text-lg font-semibold">
            Availability
          </h2>
          <p className="text-sm leading-6">
            {!template.isActive ? (
              "Inactive. Publish a reviewed draft to enable this template."
            ) : !published ? (
              "Enabled, with no published version."
            ) : template.jurisdiction?.isActive === false ? (
              "The jurisdiction is inactive."
            ) : (
              <>
                <Link
                  className="font-medium underline underline-offset-4"
                  href={path + "/versions/" + published.id}
                >
                  Version {published.version}
                </Link>{" "}
                is published. Selection depends on the route and jurisdiction.
              </>
            )}
          </p>
          {template.isActive && (
            <EditorForm
              key={scope.expectedUpdatedAt}
              action={deactivateTemplateAction}
              initialValues={scope}
              fields={[]}
              submitLabel="Deactivate template"
              confirmation={{
                title: "Deactivate this template?",
                description:
                  "This template will be unavailable for new requests. A fallback may be selected. Recheck affected approvals before delivery. The original snapshots and history remain on file.",
              }}
            />
          )}
        </section>
      </div>
    </>
  );
}
