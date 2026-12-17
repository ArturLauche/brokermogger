import { AdminBackLink } from "@/components/admin/admin-back-link";
import { EditorForm } from "@/components/admin/editor-form";
import { TemplateReference } from "@/components/admin/template-reference";
import { PageHeader } from "@/components/common/page-header";
import { requireAdminPage } from "@/app/_lib/admin-page";
import { listActiveJurisdictions } from "@/lib/db/repositories/catalog";
import { DEFAULT_TEMPLATE_SOURCE } from "@/lib/templates/authoring";
import { createTemplateAction } from "../actions";
import { newTemplateFields } from "../fields";

export const metadata = { title: "New request template" };
export default async function NewTemplatePage() {
  await requireAdminPage("admin:template:manage");
  const jurisdictions = await listActiveJurisdictions();
  return (
    <>
      <PageHeader
        breadcrumb={<AdminBackLink href="/admin/templates" label="Back to templates" />}
        title="New request template"
        description="Create a private catalogue draft, preview it with synthetic data, then publish it for future requests."
      />
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,0.5fr)] lg:gap-10">
        <aside
          aria-labelledby="draft-guide"
          className="min-w-0 space-y-3 border-l-2 pl-4 text-sm lg:col-start-2 lg:row-start-1"
        >
          <h2 id="draft-guide" className="font-heading text-base font-semibold">
            Check the scope first
          </h2>
          <p className="leading-relaxed text-muted-foreground">
            The request type, jurisdiction and channel are fixed after creation. Review
            the saved self and household examples before replacing a live template.
          </p>
          <TemplateReference />
        </aside>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <EditorForm
            action={createTemplateAction}
            initialValues={{
              name: "",
              description: "",
              key: "",
              requestType: "DELETION",
              channel: "EMAIL",
              jurisdictionId: "",
              ...DEFAULT_TEMPLATE_SOURCE,
            }}
            fields={newTemplateFields(jurisdictions)}
            submitLabel="Create draft"
          />
        </div>
      </div>
    </>
  );
}
