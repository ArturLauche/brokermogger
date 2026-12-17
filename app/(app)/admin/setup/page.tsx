import Link from "next/link";
import { ListChecksIcon } from "lucide-react";

import { AdminBackLink } from "@/components/admin/admin-back-link";
import { InstallCatalogueForm } from "@/components/admin/install-catalogue-form";
import { ReadinessMatrix } from "@/components/admin/readiness-matrix";
import { CopyButton } from "@/components/common/copy-button";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { StatusLabel, type StatusTone } from "@/components/common/status-badge";
import { requireAdminPage } from "@/app/_lib/admin-page";
import {
  getSetupChecklist,
  listInstanceReadiness,
} from "@/lib/db/repositories/instanceReadiness";
import { installReviewedCatalogueAction } from "./actions";

export const metadata = { title: "Instance setup" };

const CHECKLIST_STATUS: Record<
  "ok" | "missing" | "action-required",
  { label: string; tone: StatusTone }
> = {
  ok: { label: "OK", tone: "success" },
  missing: { label: "Missing", tone: "danger" },
  "action-required": { label: "Action required", tone: "warning" },
};

export default async function AdminSetupPage() {
  // Instance setup changes instance-wide configuration, so this page is
  // reserved for instance admins. Maintainers keep the curation screens.
  const actor = await requireAdminPage("admin:settings:manage");
  const [checklist, readiness] = await Promise.all([
    getSetupChecklist(actor),
    listInstanceReadiness(actor),
  ]);
  const openChecks = checklist.filter((item) => item.status !== "ok");
  const serviceRunning = openChecks.length === 0;
  const readyRoutes = readiness.filter((row) => row.status === "ready");
  const firstRequestPossible = readyRoutes.length > 0;
  // The checklist item for the catalogue is matched tolerantly by id or
  // label. When no such item exists, fall back to the readiness data: without
  // a single ready route the catalogue cannot be fully installed.
  const catalogueCheck = checklist.find((item) =>
    /catalogue/i.test(`${item.id} ${item.label}`)
  );
  const catalogueInstalled = catalogueCheck
    ? catalogueCheck.status === "ok"
    : firstRequestPossible;
  return (
    <div className="flex min-w-0 flex-col gap-7">
      <PageHeader
        title="Instance setup"
        description="First-run checks for this instance: what is installed, what still needs attention and which request routes are ready."
        breadcrumb={<AdminBackLink href="/admin" label="Back to admin overview" />}
      />
      <section aria-labelledby="setup-summary-heading" className="min-w-0 space-y-3">
        <h2
          id="setup-summary-heading"
          className="font-heading text-base font-semibold tracking-[-0.01em]"
        >
          Current state
        </h2>
        <dl className="divide-y border-y text-sm">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <dt className="font-medium">Service running</dt>
            <dd className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
              <StatusLabel
                label={serviceRunning ? "Running" : "Checks open"}
                tone={serviceRunning ? "success" : "warning"}
                status={serviceRunning ? "running" : "checks-open"}
                srPrefix="Service"
              />
              <span className="text-muted-foreground">
                {serviceRunning
                  ? "The application responds and every setup check passes."
                  : `${openChecks.length} setup ${openChecks.length === 1 ? "check still needs" : "checks still need"} attention below.`}
              </span>
            </dd>
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <dt className="font-medium">First request possible</dt>
            <dd className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
              <StatusLabel
                label={firstRequestPossible ? "Yes" : "Not yet"}
                tone={firstRequestPossible ? "success" : "neutral"}
                status={firstRequestPossible ? "possible" : "not-yet"}
                srPrefix="First request"
              />
              <span className="text-muted-foreground">
                {firstRequestPossible
                  ? `${readyRoutes.length} reviewed ${readyRoutes.length === 1 ? "route is" : "routes are"} complete enough to prepare a first request.`
                  : "No reviewed route is complete yet. The readiness matrix below shows each gap."}
              </span>
            </dd>
          </div>
        </dl>
      </section>
      <section aria-labelledby="checklist-heading" className="min-w-0 space-y-3">
        <h2
          id="checklist-heading"
          className="font-heading text-base font-semibold tracking-[-0.01em]"
        >
          Setup checklist
        </h2>
        {checklist.length ? (
          <ul data-testid="setup-checklist" className="divide-y border-y">
            {checklist.map((item) => {
              const status = CHECKLIST_STATUS[item.status];
              return (
                <li
                  key={item.id}
                  data-checklist-item={item.id}
                  data-status={item.status}
                  className="min-w-0 space-y-1.5 py-3"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
                    <span className="text-sm font-medium">{item.label}</span>
                    <StatusLabel
                      label={status.label}
                      tone={status.tone}
                      status={item.status}
                      srPrefix="Check"
                    />
                  </div>
                  <p className="max-w-prose text-sm leading-6 text-muted-foreground">
                    {item.detail}
                  </p>
                  {item.fixHref ? (
                    <Link
                      href={item.fixHref}
                      aria-label={`Open the screen that fixes this: ${item.label}`}
                      className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4 pointer-fine:md:min-h-9"
                    >
                      Open the screen that fixes this
                    </Link>
                  ) : null}
                  {item.command ? (
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <code className="max-w-full overflow-x-auto rounded-md border bg-muted px-2 py-1 text-xs">
                        {item.command}
                      </code>
                      <CopyButton
                        value={item.command}
                        label={`command for ${item.label}`}
                        showLabel
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={ListChecksIcon}
            title="No setup checks returned"
            description="The instance did not report any setup checks. Check the server logs before continuing."
          />
        )}
      </section>
      <section
        aria-labelledby="install-heading"
        className="min-w-0 space-y-3 rounded-lg border bg-card p-4 sm:p-5"
      >
        <h2
          id="install-heading"
          className="font-heading text-base font-semibold tracking-[-0.01em]"
        >
          Reviewed catalogue
        </h2>
        <p className="max-w-prose text-sm leading-6 text-muted-foreground">
          {catalogueInstalled
            ? "The reviewed catalogue is installed. The install is idempotent: re-running it changes nothing while the catalogue is current."
            : "Install the reviewed catalogue of jurisdictions, legal rules, request templates, system settings and verified real broker routes. The install is idempotent and never creates demo users or fictional brokers."}{" "}
          The same catalogue is also available as{" "}
          <code>npm run db:install-catalogue</code> on the server.
        </p>
        {catalogueInstalled ? null : (
          <InstallCatalogueForm action={installReviewedCatalogueAction} />
        )}
      </section>
      <section aria-labelledby="readiness-heading" className="min-w-0 space-y-3">
        <h2
          id="readiness-heading"
          className="font-heading text-base font-semibold tracking-[-0.01em]"
        >
          Request readiness by region
        </h2>
        <p className="max-w-prose text-sm leading-6 text-muted-foreground">
          One row per active jurisdiction and supported request type, derived from the
          real catalogue state. A ready row still needs the user’s approval per message
          and the instance sending switches.
        </p>
        {readiness.length ? (
          <ReadinessMatrix rows={readiness} />
        ) : (
          <EmptyState
            icon={ListChecksIcon}
            title="No readiness rows"
            description="No active jurisdiction has a supported request type yet. Install the reviewed catalogue or activate a jurisdiction first."
          />
        )}
      </section>
    </div>
  );
}
