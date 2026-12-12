/**
 * Consolidated free-access, open-source verifiability, and self-hosting band.
 *
 * Preserves `#open-source`, `#free-access`, and `#self-hosting` anchors while
 * surfacing operator-configured repository and documentation links.
 */
import { ExternalLink } from "@/components/common/external-link";
import { SETTINGS } from "@/lib/config/systemSettings";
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
  { label: "New requests / day", value: SETTINGS.fairUseRequestsPerDay.defaultValue },
  { label: "New requests / month", value: SETTINGS.fairUseRequestsPerMonth.defaultValue },
  {
    label: "Per broker / 30 days",
    value: SETTINGS.fairUseRequestsPerBrokerPer30Days.defaultValue,
  },
  {
    label: "Sends to one domain / hour",
    value: SETTINGS.fairUseSendsPerDestinationDomainPerHour.defaultValue,
  },
] as const;

export function OpenSourceHosting({
  repositoryUrl = DEFAULT_REPOSITORY_URL,
  documentationUrl = DEFAULT_DOCUMENTATION_URL,
}: OpenSourceHostingProps) {
  return (
    <Section
      id="open-source"
      title="Free and open source"
      className="bg-card"
      description={`Review the software, broker catalogue, versioned rules and letter templates under ${LICENSE_NAME}.`}
      aside={
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <ExternalLink href={repositoryUrl}>Inspect source code</ExternalLink>
          <ExternalLink href={documentationUrl}>Read documentation</ExternalLink>
        </div>
      }
    >
      <div id="self-hosting" className="scroll-mt-16 space-y-2">
        <h3 className="font-medium">Run your own instance</h3>
        <p className="max-w-prose text-sm leading-6 text-muted-foreground">
          Docker Compose runs the app and worker with PostgreSQL, local or S3-compatible
          file storage and an email provider. You manage encryption keys, retention,
          verified routes and sending controls. Broker sending starts off. Local testing
          uses a simulated mailbox.
        </p>
      </div>
      <div id="free-access" className="mt-5 scroll-mt-16 space-y-2 border-t pt-5">
        <h3 className="font-medium">Fair-use defaults</h3>
        <p className="text-sm leading-6 text-muted-foreground">
          To limit repeat requests and protect mail delivery, an operator can adjust these
          limits.
        </p>
        <dl className="grid grid-cols-2 gap-4 pt-3 sm:grid-cols-4">
          {DEFAULT_LIMITS.map(({ label, value }) => (
            <div key={label} className="flex flex-col-reverse gap-1">
              <dt className="text-[13px] leading-5 text-muted-foreground">{label}</dt>
              <dd className="text-2xl font-medium tracking-tight tabular-nums">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Section>
  );
}
