import { ArrowRightIcon, FileTextIcon, UserIcon } from "lucide-react";
import Link from "next/link";
import type { RequestStatus } from "@prisma/client";

import { EmptyState } from "@/components/common/empty-state";
import { LinkPending } from "@/components/common/link-pending";
import { PageHeader } from "@/components/common/page-header";
import {
  REQUEST_STATUS_LABELS,
  StatusBadge,
  StatusLabel,
} from "@/components/common/status-badge";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { Button } from "@/components/ui/button";
import { getWorkspaceProfileForRender } from "@/app/_lib/active-profile";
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
  const { active } = await getWorkspaceProfileForRender(actor);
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
                  <LinkPending>Find brokers I can ask</LinkPending>
                </Link>
              </Button>
            ) : null}
            <Button asChild>
              <Link href={active ? "/requests/new" : "/onboarding"}>
                <LinkPending>
                  {active ? "Start a new request" : "Set up your profile"}
                </LinkPending>
              </Link>
            </Button>
          </>
        }
      />

      {operatorNote ? (
        <section
          aria-labelledby="operator-note-title"
          className="space-y-1.5 border-l-2 border-foreground/30 pl-4"
        >
          <h2 id="operator-note-title" className="text-sm font-semibold">
            From the instance operator
          </h2>
          <p className="max-w-prose text-sm leading-6 [overflow-wrap:anywhere] whitespace-pre-wrap text-muted-foreground">
            {operatorNote}
          </p>
        </section>
      ) : null}

      <div className="grid min-w-0 items-start gap-7 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)] xl:gap-x-9">
        {!active ? (
          <EmptyState
            icon={UserIcon}
            title="No profile yet"
            description="Add your own profile to get started. You can add a household member later, once they have given their permission."
          />
        ) : (
          <section
            aria-labelledby="attention-title"
            className="@container min-w-0 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                id="attention-title"
                className="font-heading text-base font-semibold tracking-[-0.01em]"
              >
                Needs your attention
              </h2>
              <Link
                href="/requests?status=attention"
                className="inline-flex min-h-11 items-center text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground md:min-h-8"
              >
                All open tasks
              </Link>
            </div>
            {dashboard.attention.length ? (
              <>
                <ul className="divide-y border-y">
                  {dashboard.attention.map((request) => (
                    <li
                      key={request.id}
                      className="grid min-w-0 items-center gap-x-4 gap-y-2 py-3 @md:grid-cols-[minmax(0,1fr)_auto]"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <Link
                          href={`/requests/${request.id}`}
                          className="inline-block max-w-full text-sm font-medium [overflow-wrap:anywhere] underline-offset-4 hover:underline"
                        >
                          {request.broker.legalName}
                        </Link>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13px] text-muted-foreground">
                          <span>{REQUEST_TYPE_LABELS[request.requestType]}</span>
                          {request.waitingWithReply ? (
                            <StatusLabel tone="warning" label="Reply to review" />
                          ) : (
                            <StatusBadge kind="request" status={request.status} />
                          )}
                        </div>
                      </div>
                      {request.action && (
                        <Button asChild size="sm" variant="outline" className="w-fit">
                          <Link href={request.action.href}>
                            {request.action.label}
                            <span className="sr-only">
                              {" "}
                              for {request.broker.legalName}
                            </span>
                            <ArrowRightIcon aria-hidden="true" />
                          </Link>
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
                {dashboard.attentionCount > dashboard.attention.length ? (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Showing {dashboard.attention.length} of {dashboard.attentionCount}.
                    Replies, verification and deadline tasks come first.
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
                    ? "You can check requests waiting for a reply in the request summary."
                    : "Choose a broker to prepare a draft. You will check the exact message and approve it before anything is sent."
                }
              />
            )}
          </section>
        )}

        <div className="min-w-0 space-y-7 xl:row-span-2 xl:border-l xl:pl-7">
          <section aria-label="Request summary" className="space-y-3">
            <h2 className="flex min-h-8 items-center font-heading text-base font-semibold tracking-[-0.01em]">
              Request summary
            </h2>
            <div>
              <dl className="divide-y border-y">
                {[
                  ["Needs attention", dashboard.attentionCount],
                  ["Awaiting a reply", dashboard.awaitingCount],
                  ["Completed", completed],
                  ["Brokers selected", dashboard.brokerCount],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-3 py-2.5 text-[13px]"
                  >
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="font-mono text-sm font-medium tabular-nums">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
              <details className="group border-b">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-[13px] font-medium transition-colors hover:bg-muted/35 md:min-h-9 [&::-webkit-details-marker]:hidden">
                  <span>Detailed request counts</span>
                  <span
                    aria-hidden="true"
                    className="text-xs text-muted-foreground transition-transform duration-150 group-open:rotate-180"
                  >
                    ▾
                  </span>
                </summary>
                <div className="border-t py-3">
                  <p className="text-[13px] leading-5 text-muted-foreground">
                    Counts cover {dashboard.total} requests. “Requests with a submission
                    record” counts each request once, when you recorded a manual
                    submission to a real broker or the email provider accepted the
                    message. Provider acceptance does not prove the broker received or
                    read it, and a broker reply is recorded separately. Some older
                    requests have no submission record.
                  </p>
                  <p className="mt-2 text-[13px] leading-5 text-muted-foreground">
                    “Awaiting broker response” counts submitted requests that are waiting
                    for a reply and do not already have a reply waiting for your review.
                    Practice requests, simulated emails and failed attempts are not
                    counted as submitted.
                  </p>
                  <dl className="mt-3 grid gap-x-8 sm:grid-cols-2 xl:grid-cols-1">
                    {detailed.map(([label, value]) => (
                      <div
                        key={label}
                        className="flex items-baseline justify-between gap-4 border-t border-border/70 py-2 text-[13px]"
                      >
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="shrink-0 font-semibold tabular-nums">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </details>
            </div>
          </section>
          <section aria-labelledby="deadlines-title" className="min-w-0 space-y-3">
            <h2
              id="deadlines-title"
              className="font-heading text-base font-semibold tracking-[-0.01em]"
            >
              Upcoming deadlines
            </h2>
            {dashboard.upcoming.length ? (
              <>
                <ul className="divide-y divide-border/80 border-t border-border/80">
                  {dashboard.upcoming.map((request) => (
                    <li key={request.id} className="grid min-w-0 gap-1 py-3 text-sm">
                      <Link
                        className="w-fit font-medium [overflow-wrap:anywhere] underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground"
                        href={`/requests/${request.id}`}
                      >
                        {request.broker.legalName}
                      </Link>
                      {request.deadlineOn ? (
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[13px] text-muted-foreground">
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
                No pending reply has an upcoming response date.
              </p>
            )}
          </section>
        </div>
        {dashboard.recent.length > 0 && (
          <section
            aria-labelledby="recent-title"
            className="@container min-w-0 space-y-3"
          >
            <h2
              id="recent-title"
              className="font-heading text-base font-semibold tracking-[-0.01em]"
            >
              Recent activity
            </h2>
            <ol aria-label="Recent activity" className="divide-y border-y">
              {dashboard.recent.map((entry) => (
                <li
                  key={entry.kind + ":" + entry.id}
                  className="grid min-w-0 items-baseline gap-x-5 gap-y-1 py-3 [overflow-wrap:anywhere] @lg:grid-cols-[minmax(0,1fr)_auto]"
                >
                  <div className="space-y-1">
                    <p className="text-sm">{activityLabel(entry)}</p>
                    <Link
                      href={
                        entry.kind === "reply"
                          ? `/responses/${entry.id}`
                          : `/requests/${entry.removalRequest.id}`
                      }
                      className="inline-block text-[13px] text-muted-foreground underline decoration-muted-foreground/50 underline-offset-4 hover:text-foreground"
                    >
                      {entry.removalRequest.broker.legalName}
                    </Link>
                  </div>
                  <time
                    dateTime={entry.at.toISOString()}
                    className="text-xs text-muted-foreground tabular-nums"
                  >
                    {dates.formatStamp(entry.at)}
                  </time>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
      <div className="grid gap-6 border-t border-border pt-5 lg:grid-cols-2">
        <section aria-labelledby="estimate-title" className="space-y-1.5">
          <h2 id="estimate-title" className="text-sm font-semibold text-foreground">
            Completion and limitations
          </h2>
          <p className="max-w-prose text-sm leading-6 text-muted-foreground">
            {completed} of {dashboard.total} requests are recorded as completed
            {partial ? `. Another ${partial} are recorded as partly completed` : ""}.
            “Completed” means you recorded an outcome. A broker may still keep some data
            or decline a request.
          </p>
        </section>
        <section aria-labelledby="fair-use-title" className="space-y-1.5">
          <h2 id="fair-use-title" className="text-sm font-semibold text-foreground">
            Fair use
          </h2>
          <p className="max-w-prose text-sm leading-6 text-muted-foreground">
            This instance allows {fairUse.requestsPerDay} new requests per day and{" "}
            {fairUse.requestsPerMonth} per month so it stays reliable. There are also
            limits on repeat requests to one broker.
          </p>
        </section>
      </div>
    </div>
  );
}
