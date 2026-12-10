/**
 * Two-pane synthetic request-review workspace preview for the landing hero.
 *
 * Pure server-rendered HTML/CSS composed from the existing design tokens.
 * Uses fictional broker and identifier data only, contains no fake interactive
 * controls, and stacks cleanly into a single legible column on narrow screens.
 */
import { CircleDashedIcon, FileTextIcon, LockIcon } from "lucide-react";

const REVIEW_ROWS = [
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
  {
    label: "Legal basis",
    value: "GDPR Art. 17 · Reviewed source",
    mono: false,
  },
] as const;

const NEXT_STEPS = [
  { step: "01", label: "Approve exact text" },
  { step: "02", label: "Submit via web form" },
  { step: "03", label: "Log date & track deadline" },
] as const;

export function RequestReviewWorkspace() {
  return (
    <div
      role="region"
      aria-label="Synthetic example of a privacy request awaiting your review"
      className="min-w-0 bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/45 px-4 py-2.5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2 text-xs font-medium text-foreground">
          <FileTextIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
          <span>Request review workspace</span>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">
          Demo broker · Synthetic preview
        </span>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:divide-x lg:divide-border">
        {/* Left pane: request metadata & pre-approval checklist */}
        <div className="flex min-w-0 flex-col divide-y divide-border">
          <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-4 sm:px-6 lg:px-8">
            <div className="min-w-0 space-y-1">
              <p className="font-heading text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                Example Broker GmbH{" "}
                <span className="font-normal text-muted-foreground">(demo)</span>
              </p>
              <p className="text-xs text-muted-foreground">
                Erasure request — Germany (DE)
              </p>
            </div>
            <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md border border-warning/30 bg-warning/10 px-2 text-xs font-medium text-warning">
              <CircleDashedIcon aria-hidden="true" className="size-3" />
              Draft · Not sent
            </span>
          </div>

          <dl className="divide-y divide-border/75 px-4 text-[13px] sm:px-6 lg:px-8">
            {REVIEW_ROWS.map((row) => (
              <div
                key={row.label}
                className="grid gap-1 py-2.5 sm:grid-cols-[9.25rem_minmax(0,1fr)] sm:items-baseline sm:gap-4"
              >
                <dt className="text-xs text-muted-foreground">{row.label}</dt>
                <dd
                  className={
                    row.mono
                      ? "font-mono text-xs break-all text-foreground sm:text-right"
                      : "text-[13px] text-foreground sm:text-right"
                  }
                >
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Right pane: exact message preview & what happens next */}
        <div className="flex min-w-0 flex-col justify-between border-t border-border bg-background/55 lg:border-t-0">
          <div className="flex flex-col gap-3 px-4 py-4 sm:px-6 lg:px-8 lg:py-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/75 pb-3">
              <p className="text-xs font-medium text-foreground">Prepared request text</p>
              <span className="font-mono text-[11px] text-muted-foreground">
                Snapshot locked on approval
              </span>
            </div>

            <div className="space-y-2.5 text-[13px] leading-6">
              <p className="font-mono text-xs text-foreground">
                Subject: Request for erasure under Art. 17 GDPR
              </p>
              <p className="border-l-2 border-border pl-3.5 text-pretty text-muted-foreground">
                &ldquo;Under Article 17 of the GDPR, I request the erasure of personal
                data held about me under the masked identifiers attached to this request
                (A*** S*****, a***@example.org), and written confirmation once the request
                has been processed.&rdquo;
              </p>
              <p className="text-xs text-muted-foreground">
                In the app, you inspect the complete unredacted wording, destination, and
                legal basis before confirming.
              </p>
            </div>
          </div>

          <div className="border-t border-border bg-muted/35 px-4 py-3.5 sm:px-6 lg:px-8">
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
                    {item.step}
                  </span>
                  <span>{item.label}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
