import Link from "next/link";

import { DefinitionList } from "@/components/common/definition-list";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { requireActorOrRedirect } from "@/lib/auth";
import { getSetting } from "@/lib/config/runtimeSettings";

export const metadata = { title: "Privacy settings" };
export const dynamic = "force-dynamic";

function period(value: number, unit: "day" | "month") {
  return `${value} ${unit}${value === 1 ? "" : "s"}`;
}

export default async function PrivacySettingsPage() {
  await requireActorOrRedirect();
  const [
    evidenceMonths,
    temporaryIdDays,
    closedRequestMonths,
    auditMonths,
    consentMonths,
    jobDays,
    emailMonths,
    notificationMonths,
  ] = await Promise.all([
    getSetting("retentionEvidenceMonths"),
    getSetting("retentionTemporaryIdFileDays"),
    getSetting("retentionClosedRequestMonths"),
    getSetting("retentionAuditLogMonths"),
    getSetting("retentionConsentRecordMonths"),
    getSetting("retentionJobLogDays"),
    getSetting("retentionEmailLogMonths"),
    getSetting("retentionNotificationMonths"),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PageHeader
        title="Privacy settings"
        description="Review the records kept on this instance and decide what to download or erase."
        actions={
          <Button asChild size="sm">
            <Link href="/settings/privacy/exports">Create a copy of my data</Link>
          </Button>
        }
      />
      <div className="grid min-w-0 items-start gap-6 border-t pt-5 @4xl:grid-cols-[minmax(0,1.8fr)_minmax(16rem,1fr)] @5xl:gap-9">
        <section className="min-w-0 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold">Retention schedule</h2>
            <p className="max-w-prose text-sm leading-5 text-muted-foreground">
              The operator sets these periods. A background worker removes eligible
              records, so cleanup can take longer. Backups have a separate policy.
            </p>
          </div>
          <DefinitionList
            layout="inline"
            items={[
              {
                term: "Closed requests",
                description: `${period(closedRequestMonths, "month")} after closing. Cleanup removes letters, linked replies and their access findings.`,
              },
              {
                term: "Evidence and reports",
                description: `${period(evidenceMonths, "month")} after the request closes, or from creation for files without a request.`,
              },
              {
                term: "Temporary identity files",
                description: `Up to ${period(temporaryIdDays, "day")} of access. Files can expire earlier if no longer needed.`,
              },
              {
                term: "Account exports",
                description:
                  "Download for 24 hours after generation. Deletion or changes to the underlying data can end access sooner.",
              },
              {
                term: "Notifications",
                description: `${period(notificationMonths, "month")} from creation, including dismissed updates.`,
              },
              {
                term: "Email delivery logs",
                description: `${period(emailMonths, "month")} for outbound delivery records and processed events.`,
              },
              { term: "Background job logs", description: period(jobDays, "day") },
              {
                term: "Audit log",
                description: `${period(auditMonths, "month")} for the record of activity, including reveals and approvals.`,
              },
              {
                term: "Consent records",
                description: `${period(consentMonths, "month")}. Proof still needed for an approved request or a stored identity file is kept longer.`,
              },
            ]}
          />
        </section>
        <aside
          aria-label="Manage your records"
          className="min-w-0 space-y-5 border-t pt-5 @4xl:border-t-0 @4xl:border-l @4xl:pt-0 @4xl:pl-6"
        >
          <section className="space-y-2">
            <h2 className="text-base font-semibold">Stored identifiers</h2>
            <p className="max-w-prose text-sm leading-5 text-muted-foreground">
              Values are encrypted and masked in the vault. Each reveal is logged.
              Deleting a value also removes records that depend on it.
            </p>
            <Button asChild size="sm" variant="outline">
              <Link href="/vault">Open data vault</Link>
            </Button>
          </section>
          <section className="space-y-2 border-t pt-4">
            <h2 className="text-base font-semibold">Replies and findings</h2>
            <p className="max-w-prose text-sm leading-5 text-muted-foreground">
              A data finding needs its original reply or supporting file. Erasing its only
              source also erases the finding. The audit log records the action without
              copying the reply.
            </p>
            <Button asChild size="sm" variant="outline">
              <Link href="/responses">Review correspondence</Link>
            </Button>
          </section>
          <section className="space-y-2 border-t pt-4">
            <h2 className="text-base font-semibold">Delete your account</h2>
            <p className="max-w-prose text-sm leading-5 text-muted-foreground">
              Deletion affects every profile. Save anything you want to keep first.
              Minimal audit and consent records follow the schedule on this page.
            </p>
            <Button asChild size="sm" variant="outline">
              <Link href="/settings/account">Review account settings</Link>
            </Button>
          </section>
        </aside>
      </div>
    </div>
  );
}
