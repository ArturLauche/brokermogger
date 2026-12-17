import { AdminBackLink } from "@/components/admin/admin-back-link";
import { EditorForm } from "@/components/admin/editor-form";
import { PageHeader } from "@/components/common/page-header";
import { requireAdminPage } from "@/app/_lib/admin-page";
import { brokerFields, newBrokerValues } from "../fields";
import { saveBrokerAction } from "../actions";

export const metadata = { title: "Add broker" };
export default async function NewBrokerPage() {
  await requireAdminPage("admin:broker:manage");
  return (
    <>
      <PageHeader
        breadcrumb={<AdminBackLink href="/admin/brokers" label="Broker administration" />}
        title="Add a broker"
        description="Record what the public sources say. Save the entry before adding contact methods or coverage."
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-10">
        <aside
          aria-labelledby="setup-title"
          className="min-w-0 space-y-3 border-l-2 pl-4 text-sm lg:col-start-2 lg:row-start-1"
        >
          <h2 id="setup-title" className="font-semibold">
            After you save
          </h2>
          <ol className="list-decimal space-y-2 pl-4 leading-relaxed text-muted-foreground">
            <li>Verify the public destination.</li>
            <li>Match each request type to a jurisdiction and source.</li>
            <li>Review any manual steps before listing the route.</li>
          </ol>
          <p>Broker sending starts disabled.</p>
        </aside>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <EditorForm
            action={saveBrokerAction}
            initialValues={newBrokerValues}
            fields={brokerFields}
            submitLabel="Create broker"
          />
        </div>
      </div>
    </>
  );
}
