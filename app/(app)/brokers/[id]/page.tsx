import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { ExternalLink } from "@/components/common/external-link";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { requireActorOrRedirect } from "@/lib/auth";
import { brokerRequirements } from "@/lib/brokers/requirements";
import { getBrokerWithContacts } from "@/lib/db/repositories/catalog";
import { formatIsoDate } from "@/lib/format/datetime";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { entityIdSchema } from "@/lib/validation/ids";
import { BrokerReadinessSummary } from "@/components/brokers/readiness-summary";
import { BROKER_REVIEW_INTERVAL_DAYS, reviewAge } from "@/lib/catalogue/reviewAge";

export const metadata = { title: "Broker instructions" };
export const dynamic = "force-dynamic";
export default async function BrokerInstructionsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireActorOrRedirect();
  const input = entityIdSchema.safeParse((await params).id);
  if (!input.success) notFound();
  const broker = await getBrokerWithContacts(input.data);
  if (!broker) notFound();
  const requirements = brokerRequirements(broker.verificationRequirements);
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        breadcrumb={
          <Link
            href="/brokers"
            className="w-fit text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
          >
            Broker directory
          </Link>
        }
        title={broker.legalName}
        description={
          broker.tradingNames.join(" · ") ||
          "Sourced contact methods and request instructions."
        }
        actions={
          broker.readiness.canPrepare ? (
            <Button asChild>
              <Link
                href={`/requests/new?brokers=${encodeURIComponent(broker.id)}${broker.isDemoData ? "&mode=practice" : ""}`}
              >
                {broker.isDemoData ? "Practise with a draft" : "Check request options"}
              </Link>
            </Button>
          ) : undefined
        }
      />
      <div className="grid min-w-0 items-start gap-6 @4xl:grid-cols-[minmax(0,1.7fr)_minmax(19rem,1fr)] @5xl:gap-9">
        <div className="min-w-0 space-y-5">
          <BrokerReadinessSummary readiness={broker.readiness} />
          {!broker.readiness.canPrepare ? (
            <p className="text-sm text-muted-foreground">
              {!broker.isActive
                ? "New requests are disabled for this inactive entry."
                : "Operator review is required before preparing a request."}
            </p>
          ) : null}
          <section
            className="max-w-prose space-y-3 border-t pt-5"
            aria-labelledby="broker-instructions"
          >
            <h2
              id="broker-instructions"
              className="font-heading text-base font-semibold tracking-[-0.01em]"
            >
              Instructions and limitations
            </h2>
            <p className="text-sm leading-6 whitespace-pre-wrap text-foreground/95">
              {broker.notes || "No additional operator instructions recorded."}
            </p>
            {requirements.notes ? (
              <p className="text-sm leading-6 whitespace-pre-wrap">
                {requirements.notes}
              </p>
            ) : null}
            {requirements.accountRequired ? (
              <p className="text-sm">
                The source records a broker-account requirement. Complete any login
                yourself.
              </p>
            ) : null}
            {requirements.notarised ? (
              <p className="text-sm">
                The source mentions notarisation. Check whether it applies to your
                specific request.
              </p>
            ) : null}
            {requirements.identityDocument ? (
              <p className="text-sm">
                The source mentions identity documents. Do not provide one by default.
                Confirm that the broker actually requested verification, consider less
                intrusive alternatives and decide yourself what to submit.
              </p>
            ) : null}
            <p className="text-sm text-muted-foreground">
              Brokermogger does not scrape sites or bypass logins, CAPTCHAs or broker
              restrictions. A suppression choice can have a different effect from deletion
              of an account or all records.
            </p>
          </section>
          <section
            className="max-w-prose space-y-3 border-t pt-5"
            aria-labelledby="broker-coverage"
          >
            <h2
              id="broker-coverage"
              className="font-heading text-base font-semibold tracking-[-0.01em]"
            >
              Recorded coverage
            </h2>
            {!broker.jurisdictionCoverage.length ? (
              <p className="text-sm text-muted-foreground">
                No jurisdiction coverage is confirmed. Preparing a draft does not
                establish that a legal right applies to this broker.
              </p>
            ) : null}
            <div className="divide-y divide-border/80">
              {broker.jurisdictionCoverage.map((row) => (
                <div
                  key={row.id}
                  className="space-y-1.5 py-3.5 text-sm first:pt-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-medium text-foreground">
                      {row.jurisdiction.name}
                    </h3>
                    <span className="text-xs text-muted-foreground">
                      {row.coverageType.toLowerCase().replaceAll("_", " ")} · Confidence:{" "}
                      {row.confidence.toLowerCase()}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {row.supportedRequestTypes.length
                      ? row.supportedRequestTypes
                          .map((type) => REQUEST_TYPE_LABELS[type])
                          .join(" · ")
                      : "Supported request types have not been confirmed."}
                  </p>
                  {row.notes ? (
                    <p className="pt-1 text-sm leading-6 whitespace-pre-wrap text-foreground/90">
                      {row.notes}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        </div>
        <div className="min-w-0 divide-y rounded-lg border bg-card">
          <section className="space-y-3 p-4 text-sm sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge kind="brokerVerification" status={broker.verificationStatus} />
              <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 text-xs font-medium text-muted-foreground">
                {broker.isActive ? "Active" : "Inactive"}
              </span>
              <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 text-xs font-medium text-muted-foreground">
                Email sending {broker.productionSendingEnabled ? "on" : "off"} for this
                broker
              </span>
            </div>
            <p className="leading-6 text-foreground/95">
              {broker.isDemoData
                ? "Fictional demo entry. It cannot be used for real broker sending."
                : "Operator-maintained entry. Verify the current official instructions before sharing information."}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              Last reviewed {formatIsoDate(broker.lastVerifiedAt)}
            </p>
            {broker.sourceUrl ? (
              <div>
                <ExternalLink href={broker.sourceUrl}>
                  Read the primary source
                </ExternalLink>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No primary source recorded.</p>
            )}
          </section>
          <section className="space-y-3 p-4 sm:p-5" aria-labelledby="broker-methods">
            <h2
              id="broker-methods"
              className="font-heading text-base font-semibold tracking-[-0.01em]"
            >
              Contact methods
            </h2>
            {!broker.contactMethods.length ? (
              <p className="text-sm text-muted-foreground">
                No active methods are recorded. Ask the instance maintainer to review the
                entry.
              </p>
            ) : null}
            <div className="divide-y divide-border/80">
              {broker.contactMethods.map((method) => (
                <div
                  key={method.id}
                  className="space-y-2 py-4 text-sm first:pt-0 last:pb-0"
                >
                  <h3 className="font-medium text-foreground">
                    {method.label || method.type.toLowerCase().replaceAll("_", " ")}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {method.isVerified
                      ? `Verification recorded ${formatIsoDate(method.verifiedAt)} · ${reviewAge(method.verifiedAt, BROKER_REVIEW_INTERVAL_DAYS).label}`
                      : "Not verified"}
                  </p>
                  {method.type === "EMAIL" || method.type === "POSTAL" ? (
                    <p className="font-mono text-[13px] break-words whitespace-pre-wrap text-foreground">
                      {method.value}
                    </p>
                  ) : (
                    <ExternalLink href={method.value}>
                      Open the published method
                    </ExternalLink>
                  )}
                  {method.sourceUrl ? (
                    <div>
                      <ExternalLink href={method.sourceUrl}>
                        Method verification source
                      </ExternalLink>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
