import { LockKeyholeIcon } from "lucide-react";
import { BrandMark } from "@/components/common/brand-mark";
import { StatusLabel } from "@/components/common/status-badge";

/** Readable synthetic correspondence, including the limits of the selected route. */
export function RequestReviewWorkspace() {
  return (
    <div
      role="region"
      aria-label="Synthetic example of a privacy request awaiting your review"
      className="min-w-0 rounded-xl border bg-muted/50 p-2.5 sm:p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1 text-[13px]">
        <span className="font-medium">Example request</span>
        <StatusLabel tone="warning" label="Draft · Not sent" />
      </div>
      <div className="rounded-lg border bg-card px-4 shadow-xs sm:px-6">
        <div className="flex items-start justify-between gap-3 border-b py-4 sm:py-5">
          <div className="min-w-0 space-y-1">
            <p className="text-xs text-muted-foreground">Recipient</p>
            <p className="text-lg font-semibold tracking-tight">Example Broker GmbH</p>
            <p className="text-[13px] leading-5 text-muted-foreground">
              Germany · Web form you submit yourself
            </p>
            <p className="font-mono text-xs [overflow-wrap:anywhere]">
              https://example.invalid/privacy
            </p>
          </div>
          <div className="grid size-10 shrink-0 place-items-center rounded-sm border border-dashed border-muted-foreground/50 text-muted-foreground sm:size-12">
            <BrandMark className="size-5 sm:size-6" />
          </div>
        </div>
        <div className="space-y-3 py-4 text-sm leading-6 sm:py-5">
          <p className="font-medium tracking-[-0.01em]">
            Subject: Request for erasure under Art. 17 GDPR
          </p>
          <p>Dear privacy team,</p>
          <p>
            Please erase the personal data you hold about me under the identifiers below.
            Please let me know how you have handled my request.
          </p>
          <dl className="grid gap-x-5 gap-y-2 border-t pt-3 text-[13px] leading-5 sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Matching details</dt>
              <dd className="mt-1 font-mono text-xs [overflow-wrap:anywhere]">
                A*** S***** · a***@example.org
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Reply address</dt>
              <dd className="mt-1 font-mono text-xs [overflow-wrap:anywhere]">
                a***@example.org
              </dd>
            </div>
          </dl>
        </div>
      </div>
      <p className="flex items-start gap-2 px-1 pt-3 text-xs leading-5 text-muted-foreground">
        <LockKeyholeIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        What happens next: review before sending to a broker.
      </p>
    </div>
  );
}
