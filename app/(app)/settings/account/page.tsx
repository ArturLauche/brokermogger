import { ConfirmSubmitButton } from "@/components/common/confirm-submit-button";
import { SubmitButton } from "@/components/common/submit-button";
import { PageHeader } from "@/components/common/page-header";
import { Badge } from "@/components/ui/badge";
import { signOutAction } from "@/app/auth-actions";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireActorOrRedirect, getSessionUser } from "@/lib/auth";
import { getOwnedAccount } from "@/lib/db/repositories/account";
import { AccountForm } from "./account-form";
import Link from "next/link";
import { maskEmail } from "@/lib/security/masking";
import { getDateFormatter } from "@/app/_lib/datetime";

import { deleteAccountAction, revokeSessionAction } from "./actions";

export const metadata = { title: "Account settings" };
export const dynamic = "force-dynamic";

export default async function AccountSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; session?: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const [{ formatStamp }, user, account, params] = await Promise.all([
    getDateFormatter(),
    getSessionUser(),
    getOwnedAccount(actor),
    searchParams,
  ]);
  const feedback =
    params.saved === "1"
      ? "Account updated."
      : params.session === "revoked"
        ? "Session revoked."
        : params.session === "unavailable"
          ? "That session is no longer available."
          : null;
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PageHeader
        title="Account settings"
        description="Manage sign-in and preferences for all profiles on this account."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/settings/privacy">Privacy and exports</Link>
          </Button>
        }
      />
      {feedback && (
        <p role="status" className="rounded-md border bg-muted/40 px-4 py-3 text-sm">
          {feedback}
        </p>
      )}

      <div className="grid min-w-0 items-start gap-6 border-t pt-5 @3xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] @5xl:gap-10">
        <section className="min-w-0 space-y-4">
          <h2 className="text-base font-semibold">Workspace preferences</h2>
          <AccountForm
            key={`${account.name ?? ""}:${account.timezone}`}
            initial={{ name: account.name ?? "", timezone: account.timezone }}
          />
        </section>
        <div className="min-w-0 space-y-5 border-t pt-5 @3xl:border-t-0 @3xl:border-l @3xl:pt-0 @3xl:pl-6">
          <section className="space-y-2">
            <h2 className="text-base font-semibold">Sign-in email</h2>
            <p className="font-mono text-sm [overflow-wrap:anywhere]">
              {user ? maskEmail(user.email) : "Unavailable"}
            </p>
            <p className="max-w-prose text-sm leading-5 text-muted-foreground">
              Sign-in links go here. Each request shows its own reply contact before
              approval.
            </p>
          </section>
          <section className="space-y-2 border-t pt-4">
            <h2 className="text-base font-semibold">Notifications</h2>
            <p className="text-sm leading-5 text-muted-foreground">
              Review in-app updates and choose whether to receive email reminders.
            </p>
            <Button asChild variant="outline" size="sm">
              <Link href="/notifications#preferences">
                Manage notification preferences
              </Link>
            </Button>
          </section>
        </div>
      </div>
      <section className="space-y-3 border-t pt-5">
        <div className="space-y-1">
          <h2 className="text-base font-semibold">
            Active sessions ({account.sessions.length})
          </h2>
          <p className="text-sm leading-5 text-muted-foreground">
            Revoking a session signs that browser out. You can sign in again with a new
            link.
          </p>
        </div>
        {account.sessions.length ? (
          <Table scrollLabel="Active sessions" reflow>
            <TableHeader>
              <TableRow>
                <TableHead>Session</TableHead>
                <TableHead>Started</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {account.sessions.map((session) => {
                const here = session.id === actor.sessionId;
                return (
                  <TableRow key={session.id}>
                    <TableCell>
                      {here ? (
                        <Badge variant="outline">Current session</Badge>
                      ) : (
                        "Another session"
                      )}
                    </TableCell>
                    <TableCell mobileLabel="Started">
                      {formatStamp(session.createdAt)}
                    </TableCell>
                    <TableCell mobileLabel="Expires">
                      {formatStamp(session.expires)}
                    </TableCell>
                    <TableCell>
                      {here ? (
                        <form action={signOutAction}>
                          <SubmitButton
                            variant="outline"
                            size="sm"
                            pendingText="Signing out…"
                          >
                            Sign out here
                          </SubmitButton>
                        </form>
                      ) : (
                        <form action={revokeSessionAction}>
                          <input type="hidden" name="sessionId" value={session.id} />
                          <SubmitButton
                            variant="outline"
                            size="sm"
                            pendingText="Revoking…"
                          >
                            Revoke
                            <span className="sr-only">
                              {" "}
                              session started {formatStamp(session.createdAt)} and
                              expiring {formatStamp(session.expires)}
                            </span>
                          </SubmitButton>
                        </form>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            No active sessions to show.
          </p>
        )}
      </section>

      <section className="flex flex-wrap items-center justify-between gap-4 border-t border-destructive/30 pt-5">
        <div className="min-w-0 flex-[1_1_22rem] space-y-1">
          <h2 className="text-base font-semibold text-destructive">
            Delete this account
          </h2>
          <p className="max-w-prose text-sm leading-5 text-muted-foreground">
            This blocks access to every profile immediately and queues cleanup of personal
            content and stored files. Download any records you need first.
          </p>
        </div>
        <ConfirmSubmitButton
          action={deleteAccountAction}
          hidden={{}}
          label="Delete my account"
          title="Delete my account"
          description="Access is blocked immediately. A resumable background job erases personal content and stored files."
          consequences={[
            "All sessions are revoked and queued work is cancelled immediately.",
            "Cleanup stays pending until stored files are removed. Minimal pseudonymous audit and consent proof follows the instance retention periods.",
            "Backups follow the operator’s retention policy. Contact the operator for details.",
          ]}
          confirmationPhrase="DELETE"
          destructive
        />
      </section>
    </div>
  );
}
