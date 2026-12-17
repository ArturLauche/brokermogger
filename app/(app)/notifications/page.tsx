import Link from "next/link";
import { requireActorOrRedirect } from "@/lib/auth";
import { getDateFormatter } from "@/app/_lib/datetime";
import { readListResult } from "@/app/_lib/list-result";
import {
  getNotificationPreferences,
  listOwnedNotifications,
} from "@/lib/db/repositories/notifications";
import { ListInputErrorPage } from "@/components/common/list-input-error";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NotificationActions, NotificationPreferencesForm } from "./notification-forms";

export const metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; cursor?: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const query = await searchParams;
  const filter =
    query.filter === "all" || query.filter === "dismissed" ? query.filter : "unread";
  const [pageResult, preferences, { formatStamp }] = await Promise.all([
    readListResult(listOwnedNotifications(actor, { cursor: query.cursor, filter })),
    getNotificationPreferences(actor),
    getDateFormatter(),
  ]);
  if (!pageResult.ok)
    return <ListInputErrorPage title="Notifications" path="/notifications" />;
  const page = pageResult.value;
  return (
    <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-5">
      <PageHeader
        title="Notifications"
        description="Updates for all profiles. Reading or dismissing an update leaves the request unchanged."
        actions={
          <Button variant="outline" size="sm" asChild>
            <a href="#preferences">Email preferences</a>
          </Button>
        }
      />
      <div className="grid min-w-0 items-start gap-6 border-t pt-5 @4xl:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)] @6xl:gap-9">
        <div className="min-w-0 space-y-3">
          <form key={filter} className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-[1_1_11rem] space-y-1.5 sm:max-w-60">
              <Label
                htmlFor="notification-filter"
                className="text-xs text-muted-foreground"
              >
                Show
              </Label>
              <select
                id="notification-filter"
                name="filter"
                className="h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm pointer-fine:md:h-9"
                defaultValue={filter}
              >
                <option value="unread">Unread</option>
                <option value="all">All active notifications</option>
                <option value="dismissed">Dismissed</option>
              </select>
            </div>
            <Button variant="secondary">Apply filter</Button>
          </form>
          <p
            className="text-[13px] text-muted-foreground"
            aria-live="polite"
            aria-atomic="true"
            role="status"
          >
            Showing {page.items.length} {filter === "all" ? "active" : filter}{" "}
            {page.items.length === 1 ? "notification" : "notifications"} on this page.
            Newest first.
          </p>
          {page.items.length ? (
            <ul className="divide-y border-y" aria-label="Notifications">
              {page.items.map((row) => (
                <li
                  key={row.id}
                  className="min-w-0 space-y-1.5 py-4 [overflow-wrap:anywhere]"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {!row.readAt ? (
                        <span
                          aria-hidden="true"
                          className="size-1.5 shrink-0 rounded-full bg-foreground"
                        />
                      ) : null}
                      <h2
                        id={`update-${row.id}`}
                        className="text-[15px] font-semibold tracking-[-0.01em]"
                      >
                        {row.title}
                      </h2>
                    </div>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {row.readAt ? "Read" : "Unread"} ·{" "}
                      <time dateTime={row.createdAt.toISOString()}>
                        {formatStamp(row.createdAt)}
                      </time>
                    </p>
                  </div>
                  <p className="text-sm leading-6 text-foreground/90">{row.body}</p>
                  {row.emailDispatchState === "AMBIGUOUS" ||
                  row.emailDispatchState === "RECONCILIATION_REQUIRED" ? (
                    <p className="text-xs text-muted-foreground">
                      Email delivery is unconfirmed. This in-app update remains available.
                    </p>
                  ) : row.emailedAt ? (
                    <p className="text-xs text-muted-foreground">
                      {row.emailProvider === "MOCK"
                        ? "Email reminder simulated locally."
                        : "Email reminder accepted by the provider."}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 pt-1">
                    {row.actionUrl ? (
                      <Link
                        href={row.actionUrl}
                        className="inline-flex min-h-11 items-center text-[13px] font-medium text-foreground underline underline-offset-4 pointer-fine:md:min-h-8"
                      >
                        Review update<span className="sr-only"> for {row.title}</span>
                      </Link>
                    ) : null}
                    <NotificationActions
                      id={row.id}
                      read={Boolean(row.readAt)}
                      dismissed={Boolean(row.dismissedAt)}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <section className="space-y-1.5 border-y py-6">
              <h2 className="font-heading text-[15px] font-semibold">
                {filter === "unread"
                  ? "You have no unread notifications"
                  : "No notifications in this view"}
              </h2>
              <p className="text-sm text-muted-foreground">
                {filter === "dismissed"
                  ? "Dismissed items can be restored while they are retained."
                  : "Check all active notifications to find updates you’ve already read."}
              </p>
            </section>
          )}
          <nav aria-label="Notification pages" className="flex gap-3">
            {query.cursor ? (
              <Button asChild variant="outline">
                <Link href={`/notifications?filter=${filter}`}>First page</Link>
              </Button>
            ) : null}
            {page.nextCursor ? (
              <Button asChild variant="outline">
                <Link href={`/notifications?filter=${filter}&cursor=${page.nextCursor}`}>
                  Next 25 notifications
                </Link>
              </Button>
            ) : null}
          </nav>
        </div>
        <section
          id="preferences"
          aria-labelledby="notification-preferences"
          className="min-w-0 scroll-mt-20 space-y-4 border-t pt-5 @4xl:border-t-0 @4xl:border-l @4xl:pt-0 @4xl:pl-6"
        >
          <h2 id="notification-preferences" className="text-base font-semibold">
            Email preferences
          </h2>
          <p className="text-sm text-muted-foreground">
            Updates appear here even if email reminders are off. This setting does not
            affect sign-in links or household invitations.
          </p>
          <NotificationPreferencesForm emailEnabled={preferences.emailEnabled} />
        </section>
      </div>
    </div>
  );
}
