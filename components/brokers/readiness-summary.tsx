import type { BrokerReadiness } from "@/lib/brokers/readiness";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

export function BrokerReadinessSummary({
  readiness,
  operator = false,
}: {
  readiness: BrokerReadiness;
  operator?: boolean;
}) {
  return (
    <section className="max-w-prose space-y-2" aria-labelledby="readiness-title">
      <h2 id="readiness-title" className="text-base font-semibold tracking-tight">
        Can you use this broker for a request?
      </h2>
      <p className="border-l-2 border-foreground pl-3 text-sm font-medium">
        {readiness.label}
      </p>
      <p className="text-sm leading-6">{readiness.description}</p>
      <p className="text-sm text-muted-foreground">{readiness.verificationExplanation}</p>
      <p className="text-sm">{readiness.reviewed.label}</p>
      {operator && readiness.blockingReasons.length ? (
        <div className="space-y-2 text-sm">
          <h3 className="font-semibold">Before enabling this broker</h3>
          <ul className="list-disc space-y-2 pl-5">
            {readiness.blockingReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <p>
            Review broker details, dated contact evidence and active jurisdiction/request
            coverage below. Save each change, then review the complete configuration
            before explicitly enabling sending.
          </p>
        </div>
      ) : null}
      {operator && readiness.activationReady ? (
        <p className="text-sm">
          The recorded activation requirements are complete. Enabling the broker is still
          an explicit operator decision and does not send a request.
        </p>
      ) : null}
      {readiness.warnings.length ? (
        <Alert>
          <AlertTitle>Source review due</AlertTitle>
          <AlertDescription>
            {readiness.warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
            <p>
              This 90-day reminder does not change whether sending is allowed, and it does
              not confirm that a legal right applies to this broker.
            </p>
          </AlertDescription>
        </Alert>
      ) : null}
    </section>
  );
}
