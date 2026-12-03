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
    <div className="flex max-w-3xl flex-col gap-5">
      <PageHeader
        title="Notifications"
        description="Updates across all your profiles. Read the related request or reply before taking action."
      />
      <form
        key={filter}
        className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-3.5"
      >
        <div className="space-y-1.5">
          <Label htmlFor="notification-filter" className="text-xs text-muted-foreground">
            Show
          </Label>
          <select
            id="notification-filter"
            name="filter"
            className="h-11 rounded-md border border-input bg-card px-3 text-sm md:h-9"
            defaultValue={filter}
          >
            <option value="unread">Unread</option>
            <option value="all">All active notifications</option>
            <option value="dismissed">Dismissed</option>
          </select>
        </div>
        <Button variant="secondary">Apply filter</Button>
      </form>
      {page.items.length ? (
        <ul
          className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card"
          aria-label="Notifications"
        >
          {page.items.map((row) => (
            <li
              key={row.id}
              className="space-y-2.5 px-5 py-4 transition-colors hover:bg-muted/25"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-center gap-2">
                  {!row.readAt ? (
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rounded-full bg-foreground"
                    />
                  ) : null}
                  <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">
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
              {row.actionUrl ? (
                <Link
                  href={row.actionUrl}
                  className="inline-flex min-h-11 items-center text-xs font-medium text-foreground underline underline-offset-4 md:min-h-8"
                >
                  Review update<span className="sr-only">: {row.title}</span>
                </Link>
              ) : null}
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
              <NotificationActions
                id={row.id}
                read={Boolean(row.readAt)}
                dismissed={Boolean(row.dismissedAt)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <section className="space-y-1.5 rounded-lg border border-dashed border-border bg-card/60 p-6">
          <h2 className="font-heading text-[15px] font-semibold">
            {filter === "unread"
              ? "You have no unread notifications"
              : "No notifications in this view"}
          </h2>
          <p className="text-sm text-muted-foreground">
            Request, reply and household updates appear here. Changing this view does not
            change your requests.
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
      <section
        id="preferences"
        aria-labelledby="notification-preferences"
        className="space-y-4 border-t pt-6"
      >
        <h2 id="notification-preferences" className="text-xl font-semibold">
          Email preferences
        </h2>
        <p className="text-sm text-muted-foreground">
          In-app notifications are always available. Sign-in links and invitations you
          explicitly request are separate from these optional reminders.
        </p>
        <NotificationPreferencesForm emailEnabled={preferences.emailEnabled} />
      </section>
    </div>
  );
}
