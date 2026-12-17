import {
  ActivityIcon,
  ArrowUpRightIcon,
  Building2Icon,
  FileCode2Icon,
  ScaleIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/common/page-header";
import { can } from "@/lib/permissions/policy";
import { openAdminConsole } from "@/lib/admin/service";
import { requireAdminPage } from "@/app/_lib/admin-page";

export const metadata = { title: "Admin" };

export default async function AdminHomePage() {
  const actor = await requireAdminPage("admin:console:access");
  const counts = await openAdminConsole(actor);
  const isAdmin = can(actor, "admin:job:read").allowed;

  return (
    <>
      <PageHeader
        title="Admin"
        description="Instance operations. Sensitive user data needs a break-glass grant."
      />
      <dl
        className={
          isAdmin
            ? "grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border xl:grid-cols-4"
            : "grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border"
        }
      >
        {[
          { label: "Unverified brokers", value: counts.unverifiedBrokers, warn: false },
          {
            label: "Unpublished rule drafts",
            value: counts.unpublishedRuleDrafts,
            warn: false,
          },
          ...(counts.failedJobs !== null
            ? [
                {
                  label: "Failed jobs",
                  value: counts.failedJobs,
                  warn: counts.failedJobs > 0,
                },
              ]
            : []),
          ...(counts.pendingManualReviews !== null
            ? [
                {
                  label: "Pending manual reviews",
                  value: counts.pendingManualReviews,
                  warn: counts.pendingManualReviews > 0,
                },
              ]
            : []),
        ].map((metric) => (
          <div key={metric.label} className="min-w-0 space-y-1.5 bg-card p-4">
            <dt className="text-xs font-medium text-muted-foreground">{metric.label}</dt>
            <dd
              className={
                metric.warn
                  ? "font-heading text-2xl font-semibold tracking-tight text-warning tabular-nums"
                  : "font-heading text-2xl font-semibold tracking-tight text-foreground tabular-nums"
              }
            >
              {metric.value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2">
        <AdminLink
          icon={Building2Icon}
          href="/admin/brokers"
          title="Brokers"
          body="Directory, verification and production sending."
        />
        <AdminLink
          icon={ScaleIcon}
          href="/admin/legal-rules"
          title="Legal rules"
          body="Versioned rules. Published versions are never overwritten."
        />
        <AdminLink
          icon={FileCode2Icon}
          href="/admin/templates"
          title="Templates"
          body="Request templates with known variables only."
        />
        {isAdmin ? (
          <>
            <AdminLink
              icon={ActivityIcon}
              href="/admin/jobs"
              title="Jobs"
              body="PostgreSQL job queue. Retry or cancel."
            />
            <AdminLink
              icon={ShieldCheckIcon}
              href="/admin/audit"
              title="Audit"
              body="Hash-chained audit trail and break-glass grants."
            />
            <AdminLink
              icon={SlidersHorizontalIcon}
              href="/admin/settings"
              title="Instance settings"
              body="Sending switches, fair-use limits, follow-up timing and retention."
            />
          </>
        ) : null}
      </div>
      {isAdmin ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-5 py-4 text-sm">
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">Fair use.</span> Limits protect
            instance capacity and deliverability. Review and change the current defaults
            in{" "}
            <Link
              href="/admin/settings#fair_use"
              className="font-medium text-foreground underline underline-offset-4"
            >
              instance settings
            </Link>
            .
          </p>
        </section>
      ) : null}
    </>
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
      className="group flex items-start justify-between gap-4 bg-card p-5 transition-colors hover:bg-muted/40"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors group-hover:text-foreground"
        >
          <Icon className="size-4" />
        </span>
        <div className="space-y-1">
          <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em] text-foreground">
            {title}
          </h2>
          <p className="text-sm leading-5 text-muted-foreground">{body}</p>
        </div>
      </div>
      <ArrowUpRightIcon
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
      />
    </Link>
  );
}
