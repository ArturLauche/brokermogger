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
import { formatIsoDate } from "@/lib/format/datetime";
import { responseTargetLabel } from "@/lib/jurisdiction/deadlines";
import { RESPONSE_LABELS } from "@/lib/responses/labels";

type Activity = Awaited<ReturnType<typeof getOwnedDashboard>>["recent"][number];

function activityLabel(entry: Activity) {
  switch (entry.kind) {
    case "manual":
      return entry.practice
        ? `Practice submission recorded for ${formatIsoDate(entry.submittedOn)} — not sent to a real broker`
        : `Manual submission recorded for ${formatIsoDate(entry.submittedOn)}`;
    case "mail":
      if (entry.provider === "MOCK") return "Simulated email — not sent to the broker";
      if (entry.provider === "SANDBOX")
        return "Email sent to the test (sandbox) mailbox — not to the broker";
      return entry.reconciledAt
        ? "You recorded that the email provider accepted the email"
        : "Email provider accepted the email";
    case "reply":
      return `Reply reviewed by you · ${RESPONSE_LABELS[entry.classification]}`;
    case "event":
      switch (entry.type) {
        case "CREATED":
          return "Request created";
        case "RESPONSE_RECEIVED":
          return "Reply recorded";
        case "EMAIL_DELIVERED":
        case "EMAIL_FAILED": {
          const report = entry.type === "EMAIL_DELIVERED" ? "delivery" : "delivery issue";
          if (entry.deliveryProvider === "SANDBOX")
            return `Test (sandbox) email ${report} reported`;
          if (entry.deliveryProvider === "MOCK")
            return `Simulated email ${report} reported — not sent to the broker`;
          if (entry.deliveryProvider === "RESEND")
            return `Email ${report} reported by the provider`;
          return `Email ${report} reported — destination not verified`;
        }
        default:
          return entry.toStatus
            ? `Status changed to ${REQUEST_STATUS_LABELS[entry.toStatus]}`
            : "Request updated";
      }
  }
}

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
    ["Requests with a submission record", dashboard.sentCount],
    ["Requests completed or partially completed", completed + partial],
    ["Awaiting broker response", dashboard.awaitingCount],
    ["Requests needing attention", dashboard.attentionCount],
    ["Upcoming deadlines", dashboard.upcomingCount],
  ] as const;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title="Dashboard"
        description={
          active
            ? `Showing requests for ${active.displayName}.`
            : "Add a profile first, then you can start a request."
        }
        actions={
          <>
            {active ? (
              <Button asChild variant="outline">
                <Link href="/brokers/access" prefetch={false}>
                  Find brokers I can ask
                </Link>
              </Button>
            ) : null}
            <Button asChild>
              <Link href={active ? "/requests/new" : "/onboarding"}>
                {active ? "Start a new request" : "Set up your profile"}
              </Link>
            </Button>
          </>
        }
      />

      {!active ? (
        <EmptyState
          icon={UserIcon}
          title="No profile yet"
          description="Add your own profile to get started. You can add a household member later, once they have given their permission."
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
                {dashboard.attention.map((request) => (
                  <li
                    key={request.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                      <Link
                        href={`/requests/${request.id}`}
                        className="text-sm font-medium [overflow-wrap:anywhere] underline underline-offset-4"
                      >
                        {request.broker.legalName}
                      </Link>
                      <StatusBadge kind="request" status={request.status} />
                    </div>
                    {request.action ? (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="min-h-11 md:min-h-8"
                      >
                        <Link href={request.action.href}>
                          {request.action.label}
                          <span className="sr-only"> for {request.broker.legalName}</span>
                        </Link>
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
              {dashboard.attentionCount > dashboard.attention.length ? (
                <p className="text-xs text-muted-foreground tabular-nums">
                  Showing the {dashboard.attention.length} oldest items of{" "}
                  {dashboard.attentionCount} requests needing attention.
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
                  ? "There is nothing for you to do right now. Requests waiting for a broker reply are counted below."
                  : "Choose a broker to prepare a draft. You will check the exact message and approve it before anything is sent."
              }
            />
          )}
        </section>
      )}

      <section aria-label="Request summary" className="space-y-3">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border xl:grid-cols-4">
          {[
            ["Needs attention", dashboard.attentionCount],
            ["Awaiting a reply", dashboard.awaitingCount],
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
              Counts cover {dashboard.total} requests. “Requests with a submission record”
              counts each request once, when you recorded a manual submission to a real
              broker or the email provider accepted the message. Provider acceptance does
              not prove the broker received or read it, and a broker reply is recorded
              separately. Some older requests have no submission record.
            </p>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              “Awaiting broker response” counts submitted requests that are waiting for a
              reply and do not already have a reply waiting for your review. Practice
              requests, simulated emails and failed attempts are not counted as submitted.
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
              events={dashboard.recent.map((entry) => ({
                id: entry.id,
                timestamp: dates.formatStamp(entry.at),
                dateTime: entry.at.toISOString(),
                title: activityLabel(entry),
                detail: (
                  <Link
                    className="text-xs font-medium text-foreground underline underline-offset-4"
                    href={
                      entry.kind === "reply"
                        ? `/responses/${entry.id}`
                        : `/requests/${entry.removalRequest.id}`
                    }
                  >
                    {entry.removalRequest.broker.legalName}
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
                    {request.deadlineOn ? (
                      <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                        <span>{responseTargetLabel(request.deadlineIsEstimate)}</span>
                        <time
                          dateTime={formatIsoDate(request.deadlineOn)}
                          className="font-mono tabular-nums"
                        >
                          {formatIsoDate(request.deadlineOn)}
                        </time>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        No response date recorded
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {dashboard.upcomingCount > dashboard.upcoming.length ? (
                <p className="text-xs text-muted-foreground">
                  Showing {dashboard.upcoming.length} of {dashboard.upcomingCount}{" "}
                  requests with a response date.
                </p>
              ) : null}
            </>
          ) : (
            <p className="border-t border-border/80 pt-4 text-sm leading-6 text-muted-foreground">
              No requests are waiting for a reply with a recorded response date right now.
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
            {completed} of {dashboard.total} requests are recorded as completed
            {partial ? `. Another ${partial} are recorded as partly completed` : ""}.
            “Completed” means a completion outcome was confirmed and recorded — it does
            not guarantee that all data was deleted. Brokers can refuse, not reply, or
            keep records they are allowed by law to keep.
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
