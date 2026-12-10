/**
 * Four-step privacy request workflow and plain-English boundaries between
 * drafting, submission, recorded logs, and confirmed outcomes.
 */
import { Section } from "@/components/marketing/section";

interface Step {
  number: string;
  title: string;
  body: string;
}

const STEPS: readonly Step[] = [
  {
    number: "01",
    title: "Add minimal profile details",
    body: "Enter only what a broker needs to locate a record — such as your name, reply address, or past cities. No date of birth, government ID, or biometrics by default; every field explains why it is asked.",
  },
  {
    number: "02",
    title: "Choose your brokers",
    body: "Pick brokers from the instance directory. Each entry distinguishes practice brokers, reviewed manual web-form or postal routes, and operator-verified email routes.",
  },
  {
    number: "03",
    title: "Review and approve text",
    body: "Read the rendered letter, destination, legal basis, and included identifiers. No request details are sent to a broker until you confirm it, locking an immutable approval snapshot.",
  },
  {
    number: "04",
    title: "Submit and log replies",
    body: "Send via an enabled email route or submit manually through the broker's web form or post. Log submission dates, store replies as evidence, and follow statutory deadlines.",
  },
];

const STAGE_DISTINCTIONS = [
  {
    title: "Drafting stays local",
    body: "Preparing a request builds wording for your jurisdiction and saves a draft. No broker is contacted while you edit or review.",
  },
  {
    title: "Manual or approved email",
    body: "Web forms, postal letters, and California DROP are submitted by you and logged here. Email dispatch only runs when you approve an eligible broker and both instance sending switches are enabled.",
  },
  {
    title: "Recorded submissions, not guaranteed outcomes",
    body: "Brokermogger logs what was prepared, when you say you submitted it, and any receipt or broker reply you attach — it does not prove a broker received the full approved text. Whether a broker confirms deletion or refuses is tracked separately.",
  },
] as const;

export function HowItWorks() {
  return (
    <Section
      id="how-it-works"
      title="How a request moves from draft to record"
      description="Every broker has its own address, format, and deadline. Brokermogger keeps preparation, approval, and follow-up in one auditable ledger."
      flush
      className="bg-card"
    >
      <ol className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((step) => (
          <li
            key={step.title}
            className="flex flex-col gap-2.5 bg-background px-4 py-6 sm:px-6 lg:px-7 lg:py-7"
          >
            <span
              aria-hidden="true"
              className="font-mono text-xs font-medium text-muted-foreground tabular-nums"
            >
              {step.number}
            </span>
            <h3 className="font-heading text-[15px] font-semibold tracking-[-0.01em] text-foreground">
              <span className="sr-only">Step {Number(step.number)}: </span>
              {step.title}
            </h3>
            <p className="text-sm leading-6 text-pretty text-muted-foreground">
              {step.body}
            </p>
          </li>
        ))}
      </ol>

      <div
        id="why-it-matters"
        className="grid scroll-mt-16 gap-px border-t border-border bg-border md:grid-cols-3"
      >
        {STAGE_DISTINCTIONS.map((item) => (
          <div
            key={item.title}
            className="flex flex-col gap-1.5 bg-card px-4 py-5 sm:px-6 lg:px-7 lg:py-6"
          >
            <h3 className="font-heading text-sm font-semibold tracking-[-0.01em] text-foreground">
              {item.title}
            </h3>
            <p className="text-sm leading-6 text-pretty text-muted-foreground">
              {item.body}
            </p>
          </div>
        ))}
      </div>
    </Section>
  );
}
