/**
 * Jurisdiction and broker coverage.
 *
 * Explicitly separates legal rules and templates shipped with the software from
 * brokers that can actually be contacted on an instance. Every entry states
 * what is prepared alongside what remains outside the software's reach.
 */
import { ChevronDownIcon } from "lucide-react";
import { Section } from "@/components/marketing/section";

interface Coverage {
  code: string;
  place: string;
  prepares: string;
  limit: string;
}

const COVERAGE: readonly Coverage[] = [
  {
    code: "US-CA",
    place: "California, US",
    prepares:
      "CCPA/CPRA deletion and opt-out requests, plus manual preparation for the California Delete Act (DROP) platform.",
    limit:
      "Cannot verify your identity for you, and a broker may still assert a statutory exemption.",
  },
  {
    code: "US",
    place: "Other US states",
    prepares:
      "Explicit state privacy packs where enacted, and clearly labelled voluntary opt-out or suppression requests elsewhere.",
    limit:
      "Many states provide no broker deletion right. Voluntary requests may be ignored.",
  },
  {
    code: "EU / EEA",
    place: "European Union & EEA",
    prepares:
      "GDPR requests across 27 EU states plus Iceland, Liechtenstein, and Norway, with national authority details and calendar-month targets.",
    limit:
      "Does not lodge supervisory complaints for you or adjudicate national exemptions.",
  },
  {
    code: "UK",
    place: "United Kingdom",
    prepares:
      "Erasure requests and objections referencing the UK GDPR and Data Protection Act 2018.",
    limit: "Does not contact the ICO on your behalf. Escalation stays a manual decision.",
  },
  {
    code: "CA",
    place: "Canada",
    prepares: "Access, correction, and consent-withdrawal requests under federal PIPEDA.",
    limit:
      "Provincial laws such as Quebec Law 25, Alberta PIPA, or BC PIPA may apply instead and require review.",
  },
  {
    code: "BR",
    place: "Brazil",
    prepares: "Deletion and access templates referencing the LGPD.",
    limit:
      "Shipped rules carry a legal-review flag. Recipient scope and procedure must be checked before use.",
  },
  {
    code: "IN",
    place: "India",
    prepares:
      "Voluntary requests today, and sourced DPDP statutory packs scheduled to take effect from May 13, 2027.",
    limit:
      "Grievance windows differ from initial deadlines. Recipient coverage still needs review.",
  },
  {
    code: "AU",
    place: "Australia",
    prepares:
      "Correction requests and direct-marketing objections under the Privacy Act and APPs.",
    limit:
      "Australian law provides no general erasure right. Deletion asks are voluntary.",
  },
  {
    code: "SG",
    place: "Singapore",
    prepares: "Consent withdrawal, correction, and access requests under the PDPA.",
    limit:
      "No general right to be forgotten. Deletion depends on each broker's retention policy.",
  },
];

export function CountryCoverage() {
  return (
    <Section
      id="coverage"
      title="Where it works"
      description="The rules for your location and the methods offered by a particular broker are two separate checks."
    >
      <div className="grid gap-5 pb-5 sm:grid-cols-2 sm:gap-8">
        <div className="space-y-1">
          <h3 className="font-medium tracking-tight">Rules and templates supported</h3>
          <p className="text-sm leading-6 text-muted-foreground">
            Each rule has a source, a review date and a confidence level. The letter
            review flags areas that need legal review.
          </p>
        </div>
        <div className="space-y-1">
          <h3 className="font-medium tracking-tight">Brokers you can actually contact</h3>
          <p className="text-sm leading-6 text-muted-foreground">
            Available routes depend on this instance. Its catalogue can also contain
            inactive entries and fictional brokers for practice.
          </p>
        </div>
      </div>
      <ul className="divide-y border-y">
        {COVERAGE.map((entry) => (
          <li key={entry.code}>
            <details className="group">
              <summary className="cursor-pointer list-none rounded-sm hover:bg-muted/70 [&::-webkit-details-marker]:hidden">
                <h3 className="flex min-h-12 items-center gap-3 py-2 text-[15px] font-medium">
                  <span>{entry.place}</span>
                  <span
                    aria-hidden="true"
                    className="ml-auto shrink-0 font-mono text-xs text-muted-foreground"
                  >
                    {entry.code}
                  </span>
                  <ChevronDownIcon
                    aria-hidden="true"
                    className="mr-1 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                  />
                </h3>
              </summary>
              <div className="max-w-prose space-y-2 pb-5 text-sm leading-6">
                <p>{entry.prepares}</p>
                <p className="text-muted-foreground">{entry.limit}</p>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </Section>
  );
}
