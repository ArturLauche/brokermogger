/**
 * Security properties of the implementation, stated as verifiable facts about
 * the codebase rather than marketing reassurance.
 */
import { Section } from "@/components/marketing/section";

const PRINCIPLES = [
  {
    title: "Identifiers encrypted at rest",
    body: "Names, addresses, email addresses, and phone numbers are encrypted before storage. Equality lookups use keyed blind indexes so matching works without storing plaintext.",
  },
  {
    title: "Masked by default",
    body: "Stored identifiers render as masked previews. Revealing a value writes an audit entry, and full request letters or broker replies stay closed until you explicitly reveal them.",
  },
  {
    title: "Append-only proof trail",
    body: "Database triggers protect audit logs, request events, approved snapshots, and consent records from silent edits. Corrections are recorded as new rows.",
  },
  {
    title: "Four-gate outbound sending",
    body: "An outgoing broker email requires an approved snapshot, a valid consent record, a broker the operator marked as sendable, and external sending switched on for the instance.",
  },
  {
    title: "Sanitised outgoing messages",
    body: "Every string that can reach an outbound email is sanitised first: no header line breaks, no unescaped HTML, and no invisible control characters.",
  },
  {
    title: "Administrator boundary",
    body: "An instance administrator cannot read your decrypted identifiers or download your evidence files. Emergency account inspection requires an explicit, time-limited, audited grant.",
  },
] as const;

export function SecurityPrinciples() {
  return (
    <Section
      id="security"
      layout="split"
      title="How your data is handled"
      description="Your account data stays in the instance you use until you explicitly approve a request that sends selected identifiers to a broker. Every safeguard here is enforced in the open-source code."
    >
      <dl className="divide-y divide-border border-y border-border">
        {PRINCIPLES.map((principle) => (
          <div
            key={principle.title}
            className="grid gap-1.5 py-4 sm:grid-cols-[13rem_minmax(0,1fr)] sm:items-baseline sm:gap-6"
          >
            <dt className="font-heading text-sm font-semibold tracking-[-0.01em] text-foreground">
              {principle.title}
            </dt>
            <dd className="text-sm leading-6 text-pretty text-muted-foreground">
              {principle.body}
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
