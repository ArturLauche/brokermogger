import { AdminBackLink } from "@/components/admin/admin-back-link";
import { EditorForm } from "@/components/admin/editor-form";
import { PageHeader } from "@/components/common/page-header";
import { requireAdminPage } from "@/app/_lib/admin-page";
import { listActiveJurisdictions } from "@/lib/db/repositories/catalog";
import { DEFAULT_LEGAL_SOURCE } from "@/lib/jurisdiction/authoring";
import { createLegalRuleAction } from "../actions";
import { newLegalRuleFields } from "../fields";

export const metadata = { title: "New legal rule" };
export default async function NewLegalRulePage() {
  await requireAdminPage("admin:legalRule:manage");
  const jurisdictions = await listActiveJurisdictions();
  return (
    <>
      <PageHeader
        breadcrumb={
          <AdminBackLink href="/admin/legal-rules" label="Back to legal rules" />
        }
        title="New legal rule"
        description="Create an inactive, sourced draft. Review applicability, timing and the saved synthetic preview before publishing."
      />
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,0.5fr)] lg:gap-10">
        <aside
          aria-labelledby="draft-guide"
          className="min-w-0 space-y-3 border-l-2 pl-4 text-sm lg:col-start-2 lg:row-start-1"
        >
          <h2 id="draft-guide" className="font-heading text-base font-semibold">
            Before you publish
          </h2>
          <ol className="list-decimal space-y-3 pl-4 leading-relaxed text-muted-foreground">
            <li>
              Check primary sources for the jurisdiction, submission channels and covered
              requests.
            </li>
            <li>
              Flag uncertain details for legal review. Record the date you checked them.
            </li>
            <li>
              Compare the saved example with the source, including the response
              calculation and effective period.
            </li>
          </ol>
          <p>Saving a draft leaves the current rule in effect.</p>
        </aside>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <EditorForm
            action={createLegalRuleAction}
            initialValues={{
              lawName: "",
              shortName: "",
              description: "",
              basis: "",
              frameworkKey: "",
              key: "",
              jurisdictionId: "",
              ...DEFAULT_LEGAL_SOURCE,
            }}
            fields={newLegalRuleFields(jurisdictions)}
            submitLabel="Create legal draft"
          />
        </div>
      </div>
    </>
  );
}
