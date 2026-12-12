import { Section } from "@/components/marketing/section";

const STEPS = [
  [
    "Set up a profile",
    "Add your name, location and a reply address. The form explains why each detail is needed. You decide which matching details go into a letter.",
  ],
  [
    "Choose a broker",
    "Find brokers you can ask for access or choose another request type. The catalogue shows available routes. It cannot tell you who has your data.",
  ],
  [
    "Read the letter",
    "Check the recipient, identifiers, wording and legal basis. No request details are sent to a broker until you confirm the exact message.",
  ],
  [
    "Submit and log replies",
    "Submit web forms, postal letters and California DROP yourself. Eligible broker email requires approval and both instance sending switches. You can set a personal reminder or prepare a follow-up for separate review.",
  ],
] as const;

export function HowItWorks() {
  return (
    <Section
      id="how-it-works"
      className="bg-card"
      title="How it works"
      description="From the first draft to the broker’s answer, each request has its own record. You can stop at any step."
    >
      <ol className="divide-y">
        {STEPS.map(([title, description], index) => (
          <li
            key={title}
            className="grid grid-cols-[2rem_minmax(0,1fr)] items-baseline gap-2 py-4 first:pt-0 sm:grid-cols-[2rem_10rem_minmax(0,1fr)] sm:gap-4"
          >
            <span
              aria-hidden="true"
              className="font-mono text-[13px] text-muted-foreground"
            >
              0{index + 1}
            </span>
            <h3 className="font-medium tracking-[-0.015em]">{title}</h3>
            <p className="col-start-2 text-sm leading-6 text-pretty text-muted-foreground sm:col-start-auto">
              {description}
            </p>
          </li>
        ))}
      </ol>
      <p id="why-it-matters" className="scroll-mt-16 border-t pt-4 text-sm leading-6">
        Recording submission does not prove a broker received the letter. You can record
        what a broker says about your data separately from delivery.
      </p>
    </Section>
  );
}
