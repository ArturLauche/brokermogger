/**
 * Jurisdiction and broker coverage.
 *
 * Explicitly separates legal rules and templates shipped with the software from
 * brokers that can actually be contacted on an instance. Every entry states
 * what is prepared alongside what remains outside the software's reach.
 */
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
      "Many states provide no broker deletion right; voluntary requests may be ignored.",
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
    limit: "Does not contact the ICO on your behalf; escalation stays a manual decision.",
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
      "Shipped rules carry a legal-review flag; recipient scope and procedure must be checked before use.",
  },
  {
    code: "IN",
    place: "India",
    prepares:
      "Voluntary requests today, and sourced DPDP statutory packs scheduled to take effect from May 13, 2027.",
    limit:
      "Grievance windows differ from initial deadlines; recipient coverage still needs review.",
  },
  {
    code: "AU",
    place: "Australia",
    prepares:
      "Correction requests and direct-marketing objections under the Privacy Act and APPs.",
    limit:
      "Australian law provides no general erasure right; deletion asks are voluntary.",
  },
  {
    code: "SG",
    place: "Singapore",
    prepares: "Consent withdrawal, correction, and access requests under the PDPA.",
    limit:
      "No general right to be forgotten; deletion depends on each broker's retention policy.",
  },
];

export function CountryCoverage() {
  return (
    <Section
      id="coverage"
      title="Where it works, and how far"
      description="Supporting a jurisdiction's legal templates is separate from which brokers an instance can actually contact."
      flush
    >
      <div className="grid gap-px bg-border md:grid-cols-2">
        <div className="flex flex-col gap-1.5 bg-muted/35 px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
          <h3 className="font-heading text-sm font-semibold tracking-[-0.01em] text-foreground">
            Rules and templates supported
          </h3>
          <p className="text-sm leading-6 text-pretty text-muted-foreground">
            Each legal rule version carries its source URL, confidence level, and last
            review date. Uncertain or evolving rules are flagged for legal review before
            you approve a draft.
          </p>
        </div>
        <div className="flex flex-col gap-1.5 bg-muted/35 px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
          <h3 className="font-heading text-sm font-semibold tracking-[-0.01em] text-foreground">
            Brokers you can actually contact
          </h3>
          <p className="text-sm leading-6 text-pretty text-muted-foreground">
            The shipped catalogue includes fictional practice brokers, reviewed manual
            web-form or postal routes you submit yourself, and inactive source drafts.
            Real email sending stays off until an operator verifies a broker and enables
            both instance sending switches.
          </p>
        </div>
      </div>

      <ul className="grid gap-px border-t border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
        {COVERAGE.map((entry) => (
          <li
            key={entry.place}
            className="flex flex-col gap-2 bg-background px-4 py-5 sm:px-6 lg:px-7 lg:py-6"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-heading text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                {entry.place}
              </h3>
              <span className="shrink-0 rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                {entry.code}
              </span>
            </div>
            <p className="text-sm leading-6 text-pretty text-muted-foreground">
              {entry.prepares}
            </p>
            <p className="mt-auto pt-1 text-[13px] leading-5 text-pretty text-muted-foreground">
              <span className="font-medium text-foreground">Limit: </span>
              {entry.limit}
            </p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
