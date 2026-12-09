/**
 * Synthetic request-review preview shown in the landing hero.
 *
 * Pure server-rendered HTML/CSS composed from the existing design tokens.
 * Uses fictional broker and identifier data only, contains no interactive
 * look-alike controls, and illustrates the real pre-approval review gate.
 */
import { CircleDashedIcon, LockIcon } from "lucide-react";

const REVIEW_FIELDS = [
  {
    label: "Route",
    value: "Web form — you submit it yourself",
    mono: false,
  },
  {
    label: "Destination",
    value: "https://example.invalid/privacy",
    mono: true,
  },
  {
    label: "Included identifiers",
    value: "A*** S*****, a***@example.org",
    mono: true,
  },
  {
    label: "Profile consent",
    value: "Your own data (recorded)",
    mono: false,
  },
] as const;

const NEXT_STEPS = [
  { step: "1", label: "Approve exact text" },
  { step: "2", label: "Submit via web form" },
  { step: "3", label: "Track reply deadline" },
] as const;

export function RequestReviewPreview() {
  return (
    <div
      role="region"
      aria-label="Synthetic example of a privacy request awaiting your review"
      className="min-w-0 overflow-hidden rounded-lg border border-border bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/50 px-4 py-2.5">
        <span className="text-xs font-medium text-foreground">Request review</span>
        <span className="font-mono text-[11px] text-muted-foreground">
          Demo broker · Synthetic preview
        </span>
      </div>

      <div className="divide-y divide-border">
        <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-4 sm:px-5">
          <div className="min-w-0 space-y-1">
            <p className="font-heading text-[15px] font-semibold tracking-[-0.01em] text-foreground">
              Example Broker GmbH{" "}
              <span className="font-normal text-muted-foreground">(demo)</span>
            </p>
            <p className="text-xs text-muted-foreground">
              GDPR Art. 17 erasure — Germany (DE)
            </p>
          </div>
          <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md border border-warning/30 bg-warning/10 px-2 text-xs font-medium text-warning">
            <CircleDashedIcon aria-hidden="true" className="size-3" />
            Draft · Not sent
          </span>
        </div>

        <dl className="divide-y divide-border/75 px-4 text-[13px] sm:px-5">
          {REVIEW_FIELDS.map((field) => (
            <div
              key={field.label}
              className="grid gap-1 py-2.5 sm:grid-cols-[9.5rem_minmax(0,1fr)] sm:items-baseline sm:gap-4"
            >
              <dt className="text-xs text-muted-foreground">{field.label}</dt>
              <dd
                className={
                  field.mono
                    ? "font-mono text-xs break-all text-foreground sm:text-right"
                    : "text-[13px] text-foreground sm:text-right"
                }
              >
                {field.value}
              </dd>
            </div>
          ))}
        </dl>

        <div className="bg-background/60 px-4 py-3.5 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-foreground">
              Prepared request wording
            </p>
            <span className="font-mono text-[11px] text-muted-foreground">
              Snapshot locked on approval
            </span>
          </div>
          <p className="mt-2 border-l-2 border-border pl-3 text-[13px] leading-5 text-pretty text-muted-foreground">
            &ldquo;Under Article 17 of the GDPR, I request the erasure of personal data
            held about me under the identifiers listed above, and confirmation once the
            request has been processed.&rdquo;
          </p>
        </div>

        <div className="bg-muted/35 px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2 text-xs font-medium text-foreground">
            <LockIcon aria-hidden="true" className="size-3.5 shrink-0" />
            <span>What happens next — nothing leaves without your approval</span>
          </div>
          <ol className="mt-2.5 grid gap-2 sm:grid-cols-3">
            {NEXT_STEPS.map((item) => (
              <li
                key={item.step}
                className="flex items-baseline gap-1.5 text-xs leading-5 text-muted-foreground"
              >
                <span className="font-mono text-[11px] font-medium text-foreground tabular-nums">
                  {item.step}.
                </span>
                <span>{item.label}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
