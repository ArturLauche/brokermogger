import { FileTextIcon, UserIcon } from "lucide-react";
import Link from "next/link";
import type { RequestStatus } from "@prisma/client";

import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { REQUEST_STATUS_LABELS, StatusBadge } from "@/components/common/status-badge";
import { Timeline } from "@/components/common/timeline";
import { Button } from "@/components/ui/button";
import { resolveActiveProfileForRequest } from "@/app/_lib/active-profile";
import { getDateFormatter } from "@/app/_lib/datetime";
import { requireActorOrRedirect } from "@/lib/auth";
import { getEffectiveFairUse, getSetting } from "@/lib/config/runtimeSettings";
import { getOwnedDashboard } from "@/lib/db/repositories/dashboard";
import {
  NEEDS_USER_ACTION_STATUSES,
  WAITING_STATUSES,
} from "@/lib/requests/stateMachine";

export const metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const actor = await requireActorOrRedirect();
  const { active } = await resolveActiveProfileForRequest(actor);
  const [dashboard, fairUse, operatorNote, dates] = await Promise.all([
    getOwnedDashboard(actor, active?.id ?? null),
    getEffectiveFairUse(actor.userId),
    getSetting("instanceOperatorNote"),
    getDateFormatter(),
  ]);
  const count = (statuses: readonly RequestStatus[]) =>
    statuses.reduce((sum, status) => sum + (dashboard.byStatus.get(status) ?? 0), 0);
  const attentionCount = count(NEEDS_USER_ACTION_STATUSES);
  const completed = count(["COMPLETED"]);
  const partial = count(["PARTIALLY_COMPLETED"]);
  const detailed = [
    ["Total brokers selected", dashboard.brokerCount],
    [
      "Requests prepared",
      count(["PREPARED", "AWAITING_USER_APPROVAL", "MANUAL_REVIEW_REQUIRED"]),
    ],
    [
      "Requests awaiting approval",
      count(["AWAITING_USER_APPROVAL", "MANUAL_REVIEW_REQUIRED"]),
    ],
    ["Requests approved", count(["APPROVED"])],
    ["Requests sent", count(WAITING_STATUSES)],
    ["Requests completed or partially completed", completed + partial],
    ["Requests awaiting broker response", count(WAITING_STATUSES)],
    ["Requests needing user action", attentionCount],
    ["Upcoming deadlines", dashboard.upcomingCount],
  ] as const;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title="Dashboard"
        description={
          active
            ? `Working as ${active.displayName}.`
            : "Create a profile to start a removal workflow."
        }
        actions={
          <Button asChild>
            <Link href={active ? "/requests/new" : "/onboarding"}>
              {active ? "Start new removal workflow" : "Set up your profile"}
            </Link>
          </Button>
        }
      />

      {!active ? (
        <EmptyState
          icon={UserIcon}
          title="No profile yet"
          description="Set up your own profile first. Household profiles can be added later, with explicit consent."
        />
      ) : (
        <section aria-labelledby="attention-title" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2
              id="attention-title"
              className="font-heading text-base font-semibold tracking-[-0.01em]"
            >
              Needs your attention
            </h2>
            <Link
              href="/requests"
              className="inline-flex min-h-11 items-center text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground md:min-h-8"
            >
              All requests
            </Link>
          </div>
          {dashboard.attention.length ? (
            <>
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {dashboard.attention.map((request) => {
                  const review = [
                    "AWAITING_USER_APPROVAL",
                    "MANUAL_REVIEW_REQUIRED",
                  ].includes(request.status);
                  return (
                    <li
                      key={request.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-muted/35"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                        <p className="text-sm font-medium [overflow-wrap:anywhere]">
                          {request.broker.legalName}
                        </p>
                        <StatusBadge kind="request" status={request.status} />
                      </div>
                      <Button asChild variant="outline" size="sm">
                        <Link href={`/requests/${request.id}${review ? "/review" : ""}`}>
                          {review ? "Review draft" : "Open request"}
                          <span className="sr-only"> for {request.broker.legalName}</span>
                        </Link>
                      </Button>
                    </li>
                  );
                })}
              </ul>
              {attentionCount > dashboard.attention.length ? (
                <p className="text-xs text-muted-foreground tabular-nums">
                  Showing the {dashboard.attention.length} oldest items of{" "}
                  {attentionCount} requests needing your action.
                </p>
              ) : null}
            </>
          ) : (
            <EmptyState
              headingLevel={3}
              icon={FileTextIcon}
              title={dashboard.total ? "Nothing needs your action" : "No requests yet"}
              description={
                dashboard.total
                  ? "Your waiting requests and recent updates are listed below."
                  : "Choose a broker, prepare a draft, and review the exact message before approving it."
              }
            />
          )}
        </section>
      )}

      <section aria-label="Request summary" className="space-y-3">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border xl:grid-cols-4">
          {[
            ["Needs your action", attentionCount],
            ["Waiting for broker", count(WAITING_STATUSES)],
            ["Completed", completed],
            ["Brokers selected", dashboard.brokerCount],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 space-y-1.5 bg-card p-4">
              <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
              <dd className="font-heading text-2xl font-semibold tracking-tight tabular-nums">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <details className="group rounded-lg border border-border bg-card">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-medium transition-colors hover:bg-muted/35 md:min-h-9 [&::-webkit-details-marker]:hidden">
            <span>Detailed request counts</span>
            <span
              aria-hidden="true"
              className="text-xs text-muted-foreground transition-transform duration-150 group-open:rotate-180"
            >
              ▾
            </span>
          </summary>
          <div className="border-t border-border px-4 py-4">
            <p className="text-xs leading-5 text-muted-foreground">
              Current states across {dashboard.total} requests. Categories can overlap.
              Partially completed requests still need a decision.
            </p>
            <dl className="mt-3 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
              {detailed.map(([label, value]) => (
                <div
                  key={label}
                  className="flex items-baseline justify-between gap-4 border-t border-border/70 py-2.5 text-[13.5px]"
                >
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="shrink-0 font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </details>
      </section>

      {operatorNote ? (
        <section
          aria-labelledby="operator-note-title"
          className="space-y-1.5 rounded-lg border border-border bg-card px-4 py-3.5"
        >
          <h2 id="operator-note-title" className="text-sm font-semibold">
            From the instance operator
          </h2>
          <p className="max-w-prose text-sm leading-6 [overflow-wrap:anywhere] whitespace-pre-wrap text-muted-foreground">
            {operatorNote}
          </p>
        </section>
      ) : null}

      <div className="grid min-w-0 gap-6 xl:grid-cols-2">
        <section
          aria-labelledby="recent-title"
          className="min-w-0 space-y-4 rounded-lg border border-border bg-card p-5"
        >
          <h2
            id="recent-title"
            className="font-heading text-[15px] font-semibold tracking-[-0.01em]"
          >
            Recent activity
          </h2>
          {dashboard.recent.length ? (
            <Timeline
              label="Recent activity"
              events={dashboard.recent.map((request) => ({
                id: request.id,
                timestamp: dates.formatStamp(request.updatedAt),
                dateTime: request.updatedAt.toISOString(),
                title: `${request.broker.legalName} · ${REQUEST_STATUS_LABELS[request.status]}`,
                detail: (
                  <Link
                    className="text-xs font-medium text-foreground underline underline-offset-4"
                    href={`/requests/${request.id}`}
                  >
                    Open request
                  </Link>
                ),
              }))}
            />
          ) : (
            <EmptyState
              headingLevel={3}
              icon={FileTextIcon}
              title="No activity yet"
              description="Your request history will appear here."
            />
          )}
        </section>
        <section
          aria-labelledby="deadlines-title"
          className="min-w-0 space-y-4 rounded-lg border border-border bg-card p-5"
        >
          <h2
            id="deadlines-title"
            className="font-heading text-[15px] font-semibold tracking-[-0.01em]"
          >
            Upcoming deadlines
          </h2>
          {dashboard.upcoming.length ? (
            <>
              <ul className="divide-y divide-border/80 border-t border-border/80">
                {dashboard.upcoming.map((request) => (
                  <li
                    key={request.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 py-3 text-sm"
                  >
                    <Link
                      className="font-medium [overflow-wrap:anywhere] underline underline-offset-4"
                      href={`/requests/${request.id}`}
                    >
                      {request.broker.legalName}
                    </Link>
                    <time
                      className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
                      dateTime={request.deadlineOn?.toISOString().slice(0, 10)}
                    >
                      {request.deadlineOn?.toISOString().slice(0, 10) ?? "—"}
                      {request.deadlineIsEstimate ? " (estimate)" : ""}
                    </time>
                  </li>
                ))}
              </ul>
              {dashboard.upcomingCount > dashboard.upcoming.length ? (
                <p className="text-xs text-muted-foreground">
                  Next {dashboard.upcoming.length} of {dashboard.upcomingCount} dates.
                  View each request for its legal basis and whether the date is an
                  estimate.
                </p>
              ) : null}
            </>
          ) : (
            <p className="border-t border-border/80 pt-4 text-sm leading-6 text-muted-foreground">
              No future response dates are recorded for waiting requests.
            </p>
          )}
        </section>
      </div>

      <div className="grid gap-6 border-t border-border pt-5 lg:grid-cols-2">
        <section aria-labelledby="estimate-title" className="space-y-1.5">
          <h2 id="estimate-title" className="text-sm font-semibold text-foreground">
            Completion and limitations
          </h2>
          <p className="max-w-prose text-sm leading-6 text-muted-foreground">
            {completed} of {dashboard.total} requests are marked completed
            {partial ? `; ${partial} are partially completed` : ""}. This is an estimate
            of workflow progress, not a measurement of remaining copies of your data.
            Brokers can refuse, ignore, or keep records they are legally allowed to keep.
          </p>
        </section>
        <section aria-labelledby="fair-use-title" className="space-y-1.5">
          <h2 id="fair-use-title" className="text-sm font-semibold text-foreground">
            Fair use
          </h2>
          <p className="max-w-prose text-sm leading-6 text-muted-foreground">
            This instance allows {fairUse.requestsPerDay} new requests per day and{" "}
            {fairUse.requestsPerMonth} per month so it stays reliable. These are
            operational limits; there are no paid upgrades.
          </p>
        </section>
      </div>
    </div>
  );
}
