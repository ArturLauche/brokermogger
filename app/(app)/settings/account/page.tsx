import { ConfirmSubmitButton } from "@/components/common/confirm-submit-button";
import { SubmitButton } from "@/components/common/submit-button";
import { PageHeader } from "@/components/common/page-header";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertTitle } from "@/components/ui/alert";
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
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const { formatStamp } = await getDateFormatter();
  const user = await getSessionUser();
  const account = await getOwnedAccount(actor);
  const params = await searchParams;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        title="Account settings"
        description="Sign in details, sessions and account deletion."
      />
      {params.saved ? (
        <Alert className="border-success/30 bg-success/8">
          <AlertTitle>Account updated.</AlertTitle>
        </Alert>
      ) : null}
      {params.error ? (
        <Alert variant="destructive">
          <AlertTitle>Display name must be between 1 and 80 characters.</AlertTitle>
        </Alert>
      ) : null}
      <section className="rounded-lg border border-border bg-card p-5 md:p-6">
        <AccountForm
          key={`${account.name ?? ""}:${account.timezone}`}
          initial={{ name: account.name ?? "", timezone: account.timezone }}
          maskedEmail={user ? maskEmail(user.email) : "—"}
        />
      </section>

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-card p-5">
        <div className="space-y-1">
          <h2 className="font-heading text-[15px] font-semibold">Notifications</h2>
          <p className="text-sm text-muted-foreground">
            Review in-app updates and choose whether to receive optional email reminders.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/notifications#preferences">Manage notification preferences</Link>
        </Button>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-[15px] font-semibold">Sessions</h2>
        <Table scrollLabel="Active sessions">
          <TableHeader>
            <TableRow>
              <TableHead>Expires</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {account.sessions.map((session) => (
              <TableRow key={session.id}>
                <TableCell className="flex items-center gap-2">
                  <span>{formatStamp(session.expires)}</span>
                  {session.id === actor.sessionId ? (
                    <Badge variant="outline">Current session</Badge>
                  ) : null}
                </TableCell>
                <TableCell>
                  <form action={revokeSessionAction}>
                    <input type="hidden" name="sessionId" value={session.id} />
                    <SubmitButton variant="outline" size="sm" pendingText="Revoking…">
                      Revoke
                      <span className="sr-only">
                        {" "}
                        session expiring {formatStamp(session.expires)}
                      </span>
                    </SubmitButton>
                  </form>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section className="flex flex-col items-start gap-3 rounded-lg border border-destructive/30 bg-card p-5">
        <div className="space-y-1">
          <h2 className="font-heading text-[15px] font-semibold text-destructive">
            Danger zone
          </h2>
          <p className="text-sm text-muted-foreground">
            Deleting your account blocks access immediately, revokes active sessions, and
            queues resumable cleanup of personal content and stored files.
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
            "Operator-controlled backups expire under the operator's backup policy; contact the operator for details.",
          ]}
          confirmationPhrase="DELETE"
          destructive
        />
      </section>
    </div>
  );
}
