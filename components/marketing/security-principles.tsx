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
    title: "Outbound sending checks",
    body: "An outgoing broker email requires an approved snapshot, a valid consent record, an eligible broker marked as sendable by the operator, and both instance sending switches enabled.",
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
      flush
      title="How your data is handled"
      description="Brokermogger does not send request details to data brokers without your explicit approval. Sign-in links and optional account emails use the instance's configured mail provider. Every safeguard here is enforced in the open-source code."
    >
      <dl className="divide-y divide-border">
        {PRINCIPLES.map((principle) => (
          <div
            key={principle.title}
            className="grid gap-1.5 px-4 py-4.5 sm:grid-cols-[13.5rem_minmax(0,1fr)] sm:items-baseline sm:gap-6 sm:px-6 lg:px-8"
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
