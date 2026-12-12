import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminBackLink } from "@/components/admin/admin-back-link";
import { can } from "@/lib/permissions/policy";
import { preferredContact } from "@/lib/brokers/sendable";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { EditorForm } from "@/components/admin/editor-form";
import { PageHeader } from "@/components/common/page-header";
import { ExternalLink } from "@/components/common/external-link";
import { requireAdminPage } from "@/app/_lib/admin-page";
import { env } from "@/lib/config/env";
import { brokerRequirements } from "@/lib/brokers/requirements";
import { brokerReadiness } from "@/lib/brokers/readiness";
import { BrokerReadinessSummary } from "@/components/brokers/readiness-summary";
import { isAppError } from "@/lib/core/errors";
import { getBrokerAdministration } from "@/lib/db/repositories/adminBrokers";
import { listActiveJurisdictions } from "@/lib/db/repositories/catalog";
import {
  brokerFields,
  contactFields,
  coverageFields,
  newContactValues,
  newCoverageValues,
} from "../fields";
import {
  saveBrokerAction,
  saveContactAction,
  saveCoverageAction,
  setSendingAction,
} from "../actions";

export const metadata = { title: "Edit broker" };
const sections = {
  details: "Broker details",
  contacts: "Contact methods",
  coverage: "Jurisdiction coverage",
  sending: "Sending",
};
export default async function BrokerEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const actor = await requireAdminPage("admin:broker:read");
  let broker;
  try {
    broker = await getBrokerAdministration(actor, (await params).id);
  } catch (error) {
    if (
      isAppError(error) &&
      (error.code === "NOT_FOUND" || error.code === "VALIDATION_FAILED")
    )
      notFound();
    throw error;
  }
  const jurisdictions = await listActiveJurisdictions();
  const { saved } = await searchParams;
  const scope = {
    brokerId: broker.id,
    expectedUpdatedAt: broker.updatedAt.toISOString(),
  };
  const method = preferredContact(broker);
  const requirements = brokerRequirements(broker.verificationRequirements);
  const details = {
    ...scope,
    slug: broker.slug,
    legalName: broker.legalName,
    websiteUrl: broker.websiteUrl ?? "",
    category: broker.category,
    tradingNames: broker.tradingNames.join("\n"),
    countriesServed: broker.countriesServed.join(","),
    dataCategories: broker.dataCategories.join(","),
    sourceUrl: broker.sourceUrl ?? "",
    lastVerifiedAt: broker.lastVerifiedAt?.toISOString().slice(0, 10) ?? "",
    verificationStatus: broker.verificationStatus,
    confidenceScore: String(broker.confidenceScore),
    isActive: String(broker.isActive),
    isDemoData: String(broker.isDemoData),
    productionUnsafeFlag: String(broker.productionUnsafeFlag),
    manualReviewRequired: String(broker.manualReviewRequired),
    expectsIdentityDocument: String(requirements.identityDocument),
    accountRequired: String(requirements.accountRequired),
    notarisationRequired: String(requirements.notarised),
    verificationInstructions: requirements.notes,
    riskTier: broker.riskTier,
    notes: broker.notes ?? "",
  };
  return (
    <>
      <PageHeader
        breadcrumb={<AdminBackLink href="/admin/brokers" label="Broker administration" />}
        title={broker.legalName}
        description="Editing this entry turns off the broker sending switch. Review the saved configuration before enabling it again. Existing letters keep their original content."
      />
      {saved && Object.hasOwn(sections, saved) ? (
        <p role="status" className="border-l-2 border-success pl-3 text-sm">
          Changes saved. Broker sending is{" "}
          {broker.productionSendingEnabled ? "enabled" : "disabled"}.
        </p>
      ) : null}
      <nav
        aria-label="Broker configuration"
        className="flex flex-wrap gap-x-5 border-y text-sm"
      >
        {Object.entries(sections).map(([key, label]) => (
          <a
            key={key}
            href={`#${key}`}
            className="inline-flex min-h-11 items-center font-medium underline underline-offset-4"
          >
            {label}
          </a>
        ))}
      </nav>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,0.5fr)] xl:gap-10">
        <aside
          aria-label="Saved broker configuration"
          className="min-w-0 space-y-5 xl:col-start-2 xl:row-start-1"
        >
          <section
            aria-labelledby="route-title"
            className="space-y-3 border-l-2 border-foreground pl-4 text-sm"
          >
            <h2 className="font-heading text-base font-semibold" id="route-title">
              Saved route
            </h2>
            <dl className="space-y-3">
              <div>
                <dt className="text-xs text-muted-foreground">Directory</dt>
                <dd className="font-medium">
                  {broker.isActive ? "Listed" : "Inactive"}
                  {broker.isDemoData ? " · Demo" : ""}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">First active contact</dt>
                <dd>
                  {method ? (
                    <>
                      <p className="font-medium">
                        {method.type.toLowerCase().replaceAll("_", " ")} ·{" "}
                        {method.isVerified ? "Verified" : "Unverified"}
                      </p>
                      <p className="whitespace-pre-line">{method.value}</p>
                      {method.sourceUrl && (
                        <ExternalLink href={method.sourceUrl}>
                          Contact source
                        </ExternalLink>
                      )}
                    </>
                  ) : (
                    "No active contact"
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Broker sending switch</dt>
                <dd className="font-medium">
                  {broker.productionSendingEnabled ? "Enabled" : "Disabled"}
                </dd>
              </div>
            </dl>
            <p className="leading-relaxed text-muted-foreground">
              This is the saved order of contact methods. Eligibility also depends on the
              request, residence, rule and published template.
            </p>
            {broker.jurisdictionCoverage.some(
              (row) => row.jurisdiction.code === "DE"
            ) && (
              <Link
                className="inline-block py-1 font-medium underline underline-offset-4"
                href="/admin/brokers/germany"
              >
                Check Germany postal routes
              </Link>
            )}
          </section>
          <BrokerReadinessSummary readiness={brokerReadiness(broker)} operator />
        </aside>
        <div className="min-w-0 space-y-7 xl:col-start-1 xl:row-start-1">
          <section
            id="details"
            className="scroll-mt-24 space-y-4"
            aria-labelledby="details-title"
          >
            <h2
              id="details-title"
              className="font-heading text-lg font-semibold tracking-tight"
            >
              Broker details
            </h2>
            <EditorForm
              key={`details:${scope.expectedUpdatedAt}`}
              action={saveBrokerAction}
              initialValues={details}
              sectionHeadingLevel={3}
              fields={brokerFields}
            />
          </section>
          <section
            id="contacts"
            className="scroll-mt-24 space-y-5 border-t pt-6"
            aria-labelledby="contacts-title"
          >
            <h2
              id="contacts-title"
              className="font-heading text-lg font-semibold tracking-tight"
            >
              Contact methods
            </h2>
            <p className="text-sm text-muted-foreground">
              Retire a method by making it inactive. Historical approvals keep their
              original destination. Dispatch checks whether that destination is still
              active and verified.
            </p>
            {!broker.contactMethods.length ? (
              <p className="text-sm">
                No methods recorded. Add a public destination before preparing requests.
              </p>
            ) : null}
            {broker.contactMethods.map((method) => (
              <details
                key={`${method.id}:${scope.expectedUpdatedAt}`}
                className="border-t pt-4"
              >
                <summary className="cursor-pointer py-2 text-sm font-medium">
                  {method.label || method.type.replaceAll("_", " ")} ·{" "}
                  {method.isActive ? "Active" : "Inactive"} ·{" "}
                  {method.isVerified ? "Verified" : "Unverified"}
                </summary>
                <div className="pt-4">
                  <EditorForm
                    action={saveContactAction}
                    fields={contactFields}
                    initialValues={{
                      ...scope,
                      contactId: method.id,
                      type: method.type,
                      value: method.value,
                      label: method.label ?? "",
                      isActive: String(method.isActive),
                      isPreferred: String(method.isPreferred),
                      priority: String(method.priority),
                      isVerified: "false",
                      verifiedAt: method.verifiedAt?.toISOString().slice(0, 10) ?? "",
                      sourceUrl: method.sourceUrl ?? "",
                      verificationNote: method.verificationNote ?? "",
                    }}
                  />
                </div>
              </details>
            ))}
            <details
              key={`new-contact:${scope.expectedUpdatedAt}`}
              className="border-t pt-4"
            >
              <summary className="cursor-pointer py-2 font-medium">
                Add contact method
              </summary>
              <div className="pt-4">
                <EditorForm
                  action={saveContactAction}
                  initialValues={{ ...scope, ...newContactValues }}
                  fields={contactFields}
                  submitLabel="Add method"
                />
              </div>
            </details>
          </section>
          <section
            id="coverage"
            className="scroll-mt-24 space-y-5 border-t pt-6"
            aria-labelledby="coverage-title"
          >
            <h2
              id="coverage-title"
              className="font-heading text-lg font-semibold tracking-tight"
            >
              Jurisdiction coverage
            </h2>
            {!broker.jurisdictionCoverage.length ? (
              <p className="text-sm">
                No coverage recorded. Add the jurisdictions and request types supported by
                your sources.
              </p>
            ) : null}
            {broker.jurisdictionCoverage.map((row) => (
              <details
                key={`${row.id}:${scope.expectedUpdatedAt}`}
                className="border-t pt-4"
              >
                <summary className="cursor-pointer py-2 text-sm font-medium">
                  {row.jurisdiction.name} ·{" "}
                  {row.isActive && row.jurisdiction.isActive ? "Active" : "Inactive"}
                  <span className="mt-1 block font-normal text-muted-foreground">
                    {row.supportedRequestTypes
                      .map((type) => REQUEST_TYPE_LABELS[type])
                      .join(", ") || "No request types selected"}
                  </span>
                </summary>
                <div className="pt-4">
                  <EditorForm
                    action={saveCoverageAction}
                    fields={coverageFields(jurisdictions).filter(
                      (f) => f.name !== "jurisdictionId"
                    )}
                    initialValues={{
                      ...scope,
                      jurisdictionId: row.jurisdictionId,
                      coverageType: row.coverageType,
                      supportedRequestTypes: row.supportedRequestTypes.join(","),
                      confidence: row.confidence,
                      isActive: String(row.isActive),
                      notes: row.notes ?? "",
                    }}
                  />
                </div>
              </details>
            ))}
            <details
              key={`new-coverage:${scope.expectedUpdatedAt}`}
              className="border-t pt-4"
            >
              <summary className="cursor-pointer py-2 font-medium">
                Add jurisdiction coverage
              </summary>
              <div className="pt-4">
                <EditorForm
                  action={saveCoverageAction}
                  fields={coverageFields(jurisdictions)}
                  initialValues={{ ...scope, ...newCoverageValues }}
                  submitLabel="Save coverage"
                />
              </div>
            </details>
          </section>
          {broker.seedSources.length ? (
            <section className="space-y-3 border-t pt-6" aria-labelledby="source-title">
              <h2
                id="source-title"
                className="font-heading text-lg font-semibold tracking-tight"
              >
                Imported sources
              </h2>
              <ul className="space-y-3 text-sm">
                {broker.seedSources.map((source) => (
                  <li key={source.id}>
                    {source.sourceUrl ? (
                      <ExternalLink href={source.sourceUrl}>
                        {source.sourceTitle}
                      </ExternalLink>
                    ) : (
                      source.sourceTitle
                    )}
                    <p className="text-muted-foreground">
                      Recorded {source.retrievedAt.toISOString().slice(0, 10)}
                      {source.isDemo ? " · Fictional demo source" : ""}
                    </p>
                    {source.notes ? <p>{source.notes}</p> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <section
            id="sending"
            className="scroll-mt-24 space-y-4 border-t pt-6"
            aria-labelledby="sending-title"
          >
            <h2
              id="sending-title"
              className="font-heading text-lg font-semibold tracking-tight"
            >
              Sending
            </h2>
            <p className="text-sm">
              Broker sending is{" "}
              <strong>{broker.productionSendingEnabled ? "enabled" : "disabled"}</strong>.
              External sending in deployment configuration is{" "}
              <strong>{env.ALLOW_EXTERNAL_SENDING ? "enabled" : "disabled"}</strong>.
              Instance sending approval, verified contact and coverage, an approved
              message and current user consent are all still required.
            </p>
            {can(actor, "admin:settings:read").allowed && (
              <Link
                className="inline-flex min-h-9 items-center text-sm font-medium underline underline-offset-4"
                href="/admin/settings#sending"
              >
                Check instance email and provider
              </Link>
            )}
            <EditorForm
              key={`sending:${scope.expectedUpdatedAt}`}
              action={setSendingAction}
              initialValues={{
                ...scope,
                enabled: String(broker.productionSendingEnabled),
              }}
              fields={[
                {
                  name: "enabled",
                  label: "Allow sending to this broker",
                  kind: "radio",
                  description:
                    "Saving this choice does not send anything. People still submit postal letters and portal requests themselves.",
                  options: [
                    { value: "false", label: "Disabled" },
                    { value: "true", label: "Enabled after verification" },
                  ],
                },
              ]}
              submitLabel="Save sending choice"
            />
          </section>
        </div>
      </div>
    </>
  );
}
