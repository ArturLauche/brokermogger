/**
 * The honest section.
 *
 * These statements are a product requirement, not marketing copy: the software
 * must never claim guaranteed removal or a legal right that a jurisdiction
 * does not clearly provide. Keep every claim this defensive.
 */
import { Section } from "@/components/marketing/section";

const LIMITATIONS = [
  {
    title: "A broker can refuse",
    body: "A privacy request is a request. A broker may reject it, ask for identity verification first, answer only in part, or not answer at all. Brokermogger records what happened; it cannot compel a decision.",
  },
  {
    title: "Some jurisdictions provide no deletion right",
    body: "Not every country or state grants a right to have your data erased. Where that right does not exist, a request is a voluntary ask that a broker is free to ignore.",
  },
  {
    title: "This is not legal advice",
    body: "Brokermogger is not a law firm. The texts it prepares describe what the software does and which rule it applied. They are not advice about your situation, and using them is your decision.",
  },
  {
    title: "Success is not guaranteed",
    body: "There is no promise that your data will disappear, and no claim about how many requests succeed. Removal from one broker also does not stop another broker from holding the same data.",
  },
  {
    title: "The shipped broker list is demo data",
    body: "Shipped demonstration data and unverified source drafts cannot be emailed automatically. Entries stay marked as unverified until an operator checks contact details against the broker's published information.",
  },
  {
    title: "No automation that breaks the rules",
    body: "The software does not scrape websites, bypass CAPTCHAs, or log into broker portals for you. Where a step cannot be automated safely, it becomes a manual task for you instead.",
  },
] as const;

export function Limitations() {
  return (
    <Section
      id="limitations"
      layout="split"
      flush
      title="What this product cannot do"
      description="These limits are built into the product. Know them before you start, not after a broker replies."
      className="bg-card"
    >
      <ul className="grid gap-px bg-border sm:grid-cols-2">
        {LIMITATIONS.map((limitation) => (
          <li
            key={limitation.title}
            className="flex flex-col gap-1.5 bg-card px-4 py-5 sm:px-6 lg:px-7 lg:py-6"
          >
            <h3 className="font-heading text-[15px] font-semibold tracking-[-0.01em] text-foreground">
              {limitation.title}
            </h3>
            <p className="text-sm leading-6 text-pretty text-muted-foreground">
              {limitation.body}
            </p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
