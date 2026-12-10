/**
 * Consolidated free-access, open-source verifiability, and self-hosting band.
 *
 * Preserves `#open-source`, `#free-access`, and `#self-hosting` anchors while
 * surfacing operator-configured repository and documentation links.
 */
import { ExternalLink } from "@/components/common/external-link";
import { Section } from "@/components/marketing/section";
import {
  DEFAULT_DOCUMENTATION_URL,
  DEFAULT_REPOSITORY_URL,
  LICENSE_NAME,
} from "@/lib/config/site";

export interface OpenSourceHostingProps {
  repositoryUrl?: string;
  documentationUrl?: string;
}

const DEFAULT_LIMITS = [
  { label: "New requests / day", value: "25" },
  { label: "New requests / month", value: "200" },
  { label: "Per broker / 30 days", value: "5" },
  { label: "Profiles / account", value: "6" },
] as const;

export function OpenSourceHosting({
  repositoryUrl = DEFAULT_REPOSITORY_URL,
  documentationUrl = DEFAULT_DOCUMENTATION_URL,
}: OpenSourceHostingProps) {
  return (
    <Section
      id="open-source"
      title="Free, open source, and self-hostable"
      description="The hosted setup and the self-hosted setup run the exact same software. There is no billing code, no paid tier, and no usage telemetry."
      flush
      className="bg-card"
    >
      <div className="grid gap-px bg-border lg:grid-cols-2">
        <div className="flex flex-col gap-3 bg-background px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-heading text-[15px] font-semibold tracking-[-0.01em] text-foreground">
              Verifiable open source
            </h3>
            <span className="rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
              {LICENSE_NAME}
            </span>
          </div>
          <p className="text-sm leading-6 text-pretty text-muted-foreground">
            Request templates, versioned legal rules, and broker catalogue definitions
            live in the repository. Corrections are published as new versions rather than
            silent edits, and modified services must keep their source available.
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-sm text-foreground">
            <ExternalLink href={repositoryUrl}>Inspect source code</ExternalLink>
            <ExternalLink href={documentationUrl}>Read documentation</ExternalLink>
          </div>
        </div>

        <div
          id="self-hosting"
          className="flex scroll-mt-16 flex-col gap-3 bg-background px-4 py-6 sm:px-6 lg:px-8 lg:py-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-heading text-[15px] font-semibold tracking-[-0.01em] text-foreground">
              Run your own instance
            </h3>
            <span className="rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
              Sending off by default
            </span>
          </div>
          <p className="text-sm leading-6 text-pretty text-muted-foreground">
            Requires PostgreSQL, S3-compatible or local object storage, an email provider,
            and the app plus background worker (Docker Compose ships in the repo).
            Encryption keys stay in your environment, local testing uses a simulated
            mailbox, and external broker sending remains disabled until both instance
            sending switches are turned on.
          </p>
          <p className="mt-auto pt-1 text-xs leading-5 text-muted-foreground">
            Operators configure retention windows, fair-use caps, verified brokers, and
            instance links.
          </p>
        </div>
      </div>

      <div id="free-access" className="scroll-mt-16 border-t border-border bg-card">
        <div className="flex flex-col gap-1 border-b border-border bg-muted/35 px-4 py-3.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6 sm:px-6 lg:px-8">
          <h3 className="font-heading text-sm font-semibold tracking-[-0.01em] text-foreground">
            Operational fair-use defaults
          </h3>
          <p className="text-xs leading-5 text-muted-foreground">
            Protect mail deliverability and stop broker flooding — never a paywall, and
            adjustable by the operator.
          </p>
        </div>
        <dl className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-4">
          {DEFAULT_LIMITS.map((limit) => (
            <div
              key={limit.label}
              className="flex items-baseline justify-between gap-3 bg-card px-4 py-4 sm:flex-col sm:gap-1 sm:px-6 lg:px-8"
            >
              <dt className="text-xs text-muted-foreground">{limit.label}</dt>
              <dd className="font-heading text-xl font-semibold tracking-tight text-foreground tabular-nums">
                {limit.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Section>
  );
}
