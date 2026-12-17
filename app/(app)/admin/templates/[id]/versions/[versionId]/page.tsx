import { VersionWorkspace } from "@/components/admin/version-workspace";
import { AdminBackLink } from "@/components/admin/admin-back-link";
import { PublicationLabel } from "@/components/admin/publication-label";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EditorForm } from "@/components/admin/editor-form";
import { TemplateReference } from "@/components/admin/template-reference";
import { PageHeader } from "@/components/common/page-header";
import { requireAdminPage } from "@/app/_lib/admin-page";
import { isAppError } from "@/lib/core/errors";
import { listPublishedLegalRules } from "@/lib/db/repositories/catalog";
import { getGermanyPostalPreview } from "@/lib/db/repositories/germanyReadiness";
import { primaryRuleForType } from "@/lib/jurisdiction/resolve";
import { getTemplateVersionAdministration } from "@/lib/db/repositories/adminTemplates";
import {
  prepareTemplateSource,
  validateTemplatePublication,
} from "@/lib/templates/authoring";
import {
  saveDraftAction,
  startDraftAction,
  publishTemplateAction,
} from "../../../actions";
import { templateSourceFields } from "../../../fields";

export const metadata = { title: "Request template version" };
const savedMessages: Record<string, string> = {
  created: "Draft created. Review the text and save any changes before publication.",
  draft: "Draft saved. The preview uses the saved text.",
  published:
    "Version published for future requests. Existing request snapshots keep their approved content.",
};
export default async function TemplateVersionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; versionId: string }>;
  searchParams: Promise<{ saved?: string | string[]; germanyPostal?: string | string[] }>;
}) {
  const actor = await requireAdminPage("admin:template:read");
  const { id, versionId } = await params;
  let version;
  try {
    version = await getTemplateVersionAdministration(actor, {
      templateId: id,
      versionId,
    });
  } catch (error) {
    if (
      isAppError(error) &&
      (error.code === "NOT_FOUND" || error.code === "VALIDATION_FAILED")
    )
      notFound();
    throw error;
  }
  const { saved, germanyPostal } = await searchParams;
  const postal =
    typeof germanyPostal === "string"
      ? await getGermanyPostalPreview(actor, germanyPostal, id, versionId)
      : null;
  if (germanyPostal !== undefined && !postal) notFound();
  const scope = {
    templateId: id,
    versionId,
    expectedUpdatedAt: version.template.updatedAt.toISOString(),
  };
  const template = version.template;
  const rule = postal
    ? postal.rule
    : template.jurisdictionId &&
        !["FOLLOW_UP", "FINAL_REMINDER"].includes(template.requestType)
      ? primaryRuleForType(
          {
            rules: (await listPublishedLegalRules("current")).filter(
              (item) => item.jurisdictionId === template.jurisdictionId
            ),
          },
          template.requestType,
          template.channel
        )
      : null;
  let prepared;
  let previewError = "";
  try {
    prepared = prepareTemplateSource(
      version,
      postal?.example ?? {
        key: template.key,
        requestType: template.requestType,
        jurisdiction: template.jurisdiction,
        legalBasisText: rule?.legalBasisText ?? null,
      }
    );
  } catch (error) {
    if (!isAppError(error)) throw error;
    previewError = error.message;
  }
  let publicationErrors: string[] = [];
  if (version.status === "DRAFT") {
    try {
      validateTemplatePublication(version);
    } catch (error) {
      if (!isAppError(error)) throw error;
      publicationErrors = error.details.fieldErrors
        ? Object.values(error.details.fieldErrors as Record<string, string>)
        : [error.message];
    }
  }
  return (
    <>
      <PageHeader
        breadcrumb={
          <AdminBackLink
            href={"/admin/templates/" + id}
            label="Back to template history"
          />
        }
        actions={<PublicationLabel version={version} />}
        title={`${version.template.name} · version ${version.version}`}
        description={`${version.template.jurisdiction?.name ?? "Generic"} · ${version.template.channel.toLowerCase().replaceAll("_", " ")}`}
      />
      {typeof saved === "string" && Object.hasOwn(savedMessages, saved) ? (
        <p role="status" className="border-l-2 border-success pl-3 text-sm">
          {savedMessages[saved]}
        </p>
      ) : null}
      {!version.template.isActive && version.status !== "DRAFT" ? (
        <p className="text-sm">
          This template is inactive. Its published text is retained for historical
          requests.
        </p>
      ) : null}
      <VersionWorkspace
        draft={version.status === "DRAFT"}
        action={
          version.status === "DRAFT" ? (
            <section aria-labelledby="edit-template" className="space-y-4">
              <h2 id="edit-template" className="text-lg font-semibold">
                Edit draft
              </h2>
              <EditorForm
                key={`${version.id}:${scope.expectedUpdatedAt}`}
                action={saveDraftAction}
                initialValues={{
                  ...scope,
                  subjectTemplate: version.subjectTemplate,
                  bodyTemplate: version.bodyTemplate,
                  locale: version.locale,
                  changeNotes: version.changeNotes,
                }}
                fields={templateSourceFields}
                submitLabel="Save draft and preview"
              />
            </section>
          ) : (
            <section className="space-y-4">
              <h2 className="text-lg font-semibold">Create a new version</h2>
              <p className="text-sm">
                Published and retired text cannot be edited. A new draft copies this
                version and needs its own review.
              </p>
              <EditorForm
                key={scope.expectedUpdatedAt}
                action={startDraftAction}
                initialValues={scope}
                fields={[]}
                submitLabel="Start a new draft"
              />
            </section>
          )
        }
        preview={
          <section
            id="preview"
            aria-labelledby="template-preview"
            className="min-w-0 scroll-mt-24 space-y-4"
          >
            <h2 id="template-preview" className="text-lg font-semibold">
              {postal ? "Germany postal preview" : "Saved preview"}
            </h2>
            <p className="text-sm text-muted-foreground">
              This saved example uses synthetic details. No personal records are read and
              no message is sent. Save changes to refresh the preview.
              {rule ? (
                <>
                  {" "}
                  Legal wording comes from{" "}
                  <Link
                    className="underline underline-offset-4"
                    href={`/admin/legal-rules/${rule.legalRuleId}/versions/${rule.legalRuleVersionId}`}
                  >
                    rule v{rule.version}
                  </Link>
                  .
                </>
              ) : (
                " The legal basis is a placeholder until a matching request supplies it."
              )}
            </p>
            {prepared ? (
              <>
                <p className="text-sm font-medium">
                  <span className="mr-2 text-xs text-muted-foreground">Subject</span>
                  <bdi lang={version.locale}>{prepared.selfPreview.subject}</bdi>
                </p>
                <div className="rounded-md border bg-card p-4 sm:p-5">
                  <p
                    lang={version.locale}
                    dir="auto"
                    className="text-[15px] leading-6 [overflow-wrap:anywhere] whitespace-pre-wrap"
                  >
                    {prepared.selfPreview.body}
                  </p>
                </div>
                <details>
                  <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">
                    Preview with household consent
                  </summary>
                  <p
                    lang={version.locale}
                    dir="auto"
                    className="mt-3 text-sm leading-7 [overflow-wrap:anywhere] whitespace-pre-wrap"
                  >
                    {prepared.preview.body}
                  </p>
                </details>
              </>
            ) : (
              <p role="alert" className="text-sm text-destructive">
                {previewError} Edit this draft or start a new draft to repair the source.
              </p>
            )}
          </section>
        }

        publication={
          version.status === "DRAFT" ? (
            <section
              className="space-y-4 border-t pt-6"
              aria-labelledby="publish-template"
            >
              <h2 id="publish-template" className="text-lg font-semibold">
                Publish reviewed text
              </h2>
              <p className="text-sm">
                Publication replaces active templates with the same request type, channel
                and jurisdiction. Previous versions remain available in history. New
                requests still require individual user approval.
              </p>
              {publicationErrors.length ? (
                <div className="space-y-2 rounded-md border border-warning/40 p-3 text-sm">
                  <p className="font-medium">Save these changes before publishing</p>
                  <ul className="list-disc space-y-2 pl-5">
                    {publicationErrors.map((message, index) => (
                      <li key={index}>{message}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <EditorForm
                  key={scope.expectedUpdatedAt}
                  action={publishTemplateAction}
                  initialValues={{ ...scope, checksum: version.checksum, reviewed: "" }}
                  fields={[
                    {
                      name: "reviewed",
                      label: "Publication review",
                      kind: "checkboxes",
                      description:
                        "Check the saved self and household previews, applicability, sources and manual-channel instructions.",
                      options: [
                        {
                          value: "yes",
                          label: "I reviewed this saved version and its previews",
                        },
                      ],
                    },
                  ]}
                  submitLabel="Publish this version"
                />
              )}
            </section>
          ) : null
        }
        reference={
          <>
            <TemplateReference />
            <details className="border-t py-4">
              <summary className="cursor-pointer py-2 text-sm font-medium">
                Saved source and checksum
              </summary>
              <p className="mt-3 font-mono text-xs break-all">
                SHA-256: {version.checksum}
              </p>
              <pre
                lang={version.locale}
                dir="auto"
                className="mt-4 text-sm [overflow-wrap:anywhere] whitespace-pre-wrap"
              >
                {version.subjectTemplate}
                {"\n\n"}
                {version.bodyTemplate}
              </pre>
            </details>
          </>
        }
      />
    </>
  );
}
