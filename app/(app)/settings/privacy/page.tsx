import Link from "next/link";

import { DefinitionList } from "@/components/common/definition-list";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { requireActorOrRedirect } from "@/lib/auth";
import { getSetting } from "@/lib/config/runtimeSettings";

export const metadata = { title: "Privacy settings" };
export const dynamic = "force-dynamic";

export default async function PrivacySettingsPage() {
  await requireActorOrRedirect();
  const [
    evidenceMonths,
    temporaryIdDays,
    closedRequestMonths,
    auditMonths,
    consentMonths,
  ] = await Promise.all([
    getSetting("retentionEvidenceMonths"),
    getSetting("retentionTemporaryIdFileDays"),
    getSetting("retentionClosedRequestMonths"),
    getSetting("retentionAuditLogMonths"),
    getSetting("retentionConsentRecordMonths"),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        title="Privacy settings"
        description="What this instance stores, how long, and how you export or delete it. Brokermogger is not a law firm."
      />
      <section className="space-y-4 rounded-lg border border-border bg-card p-5">
        <div className="space-y-1">
          <h2 className="font-heading text-[15px] font-semibold">Retention schedule</h2>
          <p className="text-xs text-muted-foreground">
            Configured retention windows currently enforced by this instance.
          </p>
        </div>
        <DefinitionList
          layout="inline"
          items={[
            {
              term: "Evidence files",
              description: `${evidenceMonths} months after the related request closes.`,
            },
            {
              term: "Temporary identity files",
              description: `${temporaryIdDays} days, then deleted.`,
            },
            {
              term: "Generated account exports",
              description:
                "Private downloads expire 24 hours after generation, then stored copies are scheduled for cleanup.",
            },
            {
              term: "Closed requests",
              description: `${closedRequestMonths} months.`,
            },
            {
              term: "Audit log",
              description: `${auditMonths} months.`,
            },
            {
              term: "Consent records",
              description: `${consentMonths} months.`,
            },
          ]}
        />
      </section>
      <section className="flex flex-col items-start gap-4 rounded-lg border border-border bg-card p-5">
        <div className="space-y-1">
          <h2 className="font-heading text-[15px] font-semibold">
            Encryption, exports and deletion
          </h2>
          <p className="max-w-prose text-sm leading-6 text-muted-foreground">
            Identifiers are stored encrypted. Lists show a masked preview until you choose
            Show in the data vault. Reveals are audited.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild>
            <Link href="/settings/privacy/exports">Create a copy of my data</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/vault">Open data vault</Link>
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Delete individual fields from the{" "}
          <Link className="text-foreground underline underline-offset-4" href="/vault">
            data vault
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
