/**
 * Security properties of the implementation, stated as verifiable facts about
 * the codebase rather than marketing reassurance.
 */
import { Explanations, Section } from "@/components/marketing/section";

const PRINCIPLES = [
  {
    title: "Encrypted identifiers",
    body: "Names, addresses, email and phone numbers are encrypted before storage. Keyed indexes let the instance match values without storing those identifiers in plain text.",
  },
  {
    title: "Masked previews",
    body: "You choose when to reveal saved identifiers, the full letter or a broker’s reply. The desk records identifier reveals.",
  },
  {
    title: "Approval history",
    body: "The database protects consent records, request events, audit entries and snapshots against edits. Corrections add a new entry.",
  },
  {
    title: "Sending controls",
    body: "A broker email needs an approved snapshot, valid consent, an eligible recipient and both instance sending switches enabled.",
  },
  {
    title: "Message checks",
    body: "Before sending, the desk checks for unsafe header breaks, unescaped HTML and invisible control characters.",
  },
  {
    title: "Administrator access",
    body: "Operators cannot download your evidence or reveal your saved identifiers. Emergency inspection is limited, time-bound and audited.",
  },
] as const;

export function SecurityPrinciples() {
  return (
    <Section
      id="security"
      title="How your data is handled"
      description="Sign-in links and optional account emails use this instance’s configured mail provider. Broker requests have their own approval step."
    >
      <Explanations items={PRINCIPLES} />
    </Section>
  );
}
