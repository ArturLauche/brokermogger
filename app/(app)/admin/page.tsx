import {
  ActivityIcon,
  ArrowRightIcon,
  Building2Icon,
  FileCode2Icon,
  ListChecksIcon,
  ScaleIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/common/page-header";
import { can } from "@/lib/permissions/policy";
import { catalogueReadiness } from "@/lib/db/repositories/germanyReadiness";
import { brokerEmailEnabled } from "@/lib/db/repositories/catalog";
import { openAdminConsole } from "@/lib/admin/service";
import { requireAdminPage } from "@/app/_lib/admin-page";

export const metadata = { title: "Admin" };

export default async function AdminHomePage() {
  const actor = await requireAdminPage("admin:console:access");
  const counts = await openAdminConsole(actor);
  const jobs = can(actor, "admin:job:read").allowed;
  const audit = can(actor, "admin:audit:read").allowed;
  const settings = can(actor, "admin:settings:read").allowed;
  const setup = can(actor, "admin:settings:manage").allowed;
  const inventory =
    can(actor, "admin:broker:read").allowed &&
    can(actor, "admin:template:read").allowed &&
    can(actor, "admin:legalRule:read").allowed;
  const [readiness, email] = await Promise.all([
    inventory ? catalogueReadiness(actor) : null,
    settings ? brokerEmailEnabled() : null,
  ]);
  return (
    <>
      <PageHeader
        title="Admin"
        description="Review public sources, check which routes are available and manage published versions."
      />
      <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.55fr)] lg:gap-10">
        <section
          className="min-w-0 space-y-3 lg:col-start-2 lg:row-start-1"
          aria-labelledby="queue-title"
        >
          <h2 id="queue-title" className="font-heading text-base font-semibold">
            Review queue
          </h2>
          <dl className="divide-y border-y text-sm">
            <ReviewCount
              title="Unverified brokers"
              count={counts.unverifiedBrokers}
              href="/admin/brokers?status=unverified"
            />
            <ReviewCount
              title="Rules with drafts"
              count={counts.rulesWithDrafts}
              href="/admin/legal-rules?status=draft"
            />
            {counts.failedJobs !== null && (
              <ReviewCount
                title="Failed jobs"
                count={counts.failedJobs}
                href="/admin/jobs?status=FAILED"
              />
            )}
            {counts.pendingManualReviews !== null && (
              <ReviewCount
                title="Pending manual reviews"
                count={counts.pendingManualReviews}
              />
            )}
          </dl>
          <Link
            className="inline-flex min-h-11 items-center gap-1 text-sm font-medium underline underline-offset-4"
            href="/admin/brokers?status=stale"
          >
            Check sources due for review
          </Link>
          <p className="text-sm leading-relaxed text-muted-foreground">
            A source review does not enable sending. The broker, instance and deployment
            each have a separate switch.
          </p>
        </section>
        <div className="min-w-0 space-y-7 lg:col-start-1 lg:row-start-1">
          {readiness && (
            <section aria-labelledby="readiness-title" className="space-y-3">
              <h2 id="readiness-title" className="font-heading text-base font-semibold">
                Instance readiness
              </h2>
              <dl className="divide-y border-y text-sm leading-6">
                <div className="py-2">
                  <dt className="font-medium">Live catalogue</dt>
                  <dd>
                    {!readiness.activeLocations
                      ? "No active locations. Install and review the jurisdiction catalogue first."
                      : !readiness.activeReal
                        ? "No active real brokers. Practice entries do not count."
                        : `${readiness.activeReal} active real ${readiness.activeReal === 1 ? "entry" : "entries"}. Check each goal, method and location separately.`}{" "}
                    <Link href="/availability" className="underline">
                      Check user options
                    </Link>
                  </dd>
                </div>
                <div className="py-2">
                  <dt className="font-medium">Germany · personal posting</dt>
                  <dd>
                    {readiness.germanyAvailable} of {readiness.germanyTotal} available ·{" "}
                    {readiness.germanyMissing} not installed ·{" "}
                    {readiness.germanyTotal -
                      readiness.germanyAvailable -
                      readiness.germanyMissing}{" "}
                    inactive or blocked.{" "}
                    {readiness.germanTextReview &&
                      "Some templates are not in German. Obtain human approval for any translation before publishing. "}
                    <Link href="/admin/brokers/germany" className="underline">
                      Review routes and letters
                    </Link>
                  </dd>
                </div>
                {email !== null && (
                  <div className="py-2">
                    <dt className="font-medium">External broker email</dt>
                    <dd>
                      {email
                        ? "Instance switches on. Each recipient and message still needs separate checks."
                        : "Off. Manual submissions are separate."}
                    </dd>
                  </div>
                )}
              </dl>
            </section>
          )}
          <section aria-labelledby="catalogue-title">
            <h2
              id="catalogue-title"
              className="mb-3 font-heading text-base font-semibold"
            >
              Catalogue
            </h2>
            <div className="divide-y border-y">
              <AdminLink
                icon={Building2Icon}
                href="/admin/brokers"
                title="Brokers"
                body="Check contacts, request types and the broker sending switch."
              />
              <AdminLink
                icon={ScaleIcon}
                href="/admin/legal-rules"
                title="Legal rules"
                body="Review jurisdiction, sources and effective dates."
              />
              <AdminLink
                icon={FileCode2Icon}
                href="/admin/templates"
                title="Templates"
                body="Preview letters and publish a reviewed version."
              />
            </div>
            <Link
              href="/admin/brokers/germany"
              className="mt-1 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
            >
              Germany postal routes
            </Link>
          </section>
          {jobs || audit || settings || setup ? (
            <section aria-labelledby="operations-title">
              <h2
                id="operations-title"
                className="mb-3 font-heading text-base font-semibold"
              >
                Instance operations
              </h2>
              <div className="divide-y border-y">
                {setup && (
                  <AdminLink
                    icon={ListChecksIcon}
                    href="/admin/setup"
                    title="Instance setup"
                    body="First-run checklist, reviewed catalogue install and request readiness by region."
                  />
                )}
                {jobs && (
                  <AdminLink
                    icon={ActivityIcon}
                    href="/admin/jobs"
                    title="Jobs"
                    body="Check queue health and retry or cancel eligible work."
                  />
                )}
                {audit && (
                  <AdminLink
                    icon={ShieldCheckIcon}
                    href="/admin/audit"
                    title="Audit"
                    body="Verify the audit chain and review temporary access grants."
                  />
                )}
                {settings && (
                  <AdminLink
                    icon={SlidersHorizontalIcon}
                    href="/admin/settings"
                    title="Instance settings"
                    body="Check email delivery, fair use, follow-up timing and retention."
                  />
                )}
              </div>
              <p className="mt-3 text-sm text-muted-foreground">
                Access to sensitive user data requires a break-glass grant.
              </p>
              {settings && (
                <Link
                  href="/admin/settings#fair_use"
                  className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
                >
                  Review fair-use limits
                </Link>
              )}
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}

function ReviewCount({
  title,
  count,
  href,
}: {
  title: string;
  count: number;
  href?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt>
        {href ? (
          <Link
            className="inline-flex min-h-11 items-center py-2 underline underline-offset-4"
            href={href}
          >
            {title}
          </Link>
        ) : (
          <span className="inline-flex min-h-11 items-center py-2">{title}</span>
        )}
      </dt>
      <dd className="font-heading text-lg font-semibold tabular-nums">{count}</dd>
    </div>
  );
}

function AdminLink({
  icon: Icon,
  href,
  title,
  body,
}: {
  icon: LucideIcon;
  href: string;
  title: string;
  body: string;
}) {
  return (
    <Link
      href={href}
      className="group flex items-start gap-3 py-3 transition-colors hover:bg-muted/50"
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="flex-1 space-y-0.5">
        <h3 className="text-sm font-semibold group-hover:underline">{title}</h3>
        <p className="text-sm leading-5 text-muted-foreground">{body}</p>
      </div>
      <ArrowRightIcon
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
      />
    </Link>
  );
}
