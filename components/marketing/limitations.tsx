/**
 * The honest section.
 *
 * These statements are a product requirement, not marketing copy: the software
 * must never claim guaranteed removal or a legal right that a jurisdiction
 * does not clearly provide. Keep every claim this defensive.
 */
import { Explanations, Section } from "@/components/marketing/section";

const LIMITATIONS = [
  {
    title: "A broker can refuse",
    body: "A broker may ask you to verify your identity, answer in part, decline or stay silent. You decide whether to follow up.",
  },
  {
    title: "Some jurisdictions provide no deletion right",
    body: "A broker can ignore a voluntary request. Check the source and any review notes on your letter.",
  },
  {
    title: "This is not legal advice",
    body: "Brokermogger is not a law firm. The letter shows the rule the software applied. You decide whether it fits your situation.",
  },
  {
    title: "Success is not guaranteed",
    body: "A deletion at one broker doesn’t tell you what another broker holds.",
  },
  {
    title: "The shipped broker list is demo data",
    body: "The demonstration data is for practice. Operators can separately import reviewed entries and choose which routes to offer. An inactive entry cannot receive a request.",
  },
  {
    title: "You handle manual steps",
    body: "Brokermogger never signs into broker portals, scrapes websites or bypasses CAPTCHAs.",
  },
] as const;

export function Limitations() {
  return (
    <Section
      id="limitations"
      title="What this product cannot do"
      className="bg-card"
      description="Use the record to see what you approved, what you submitted and what the broker actually reported."
    >
      <Explanations items={LIMITATIONS} />
    </Section>
  );
}
