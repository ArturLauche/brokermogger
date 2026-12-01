/**
 * Why somebody would use this at all, described without pressure: the problem
 * is the repetition and the bookkeeping, not a threat.
 */
import { ArchiveIcon, FileTextIcon, FolderKanbanIcon, Minimize2Icon } from "lucide-react";

const POINTS = [
  {
    icon: FolderKanbanIcon,
    title: "One place for the whole process",
    body: "Which broker was asked what, which deadline is running, what came back. Without that overview the second round of requests is guesswork.",
  },
  {
    icon: FileTextIcon,
    title: "The wording is prepared",
    body: "Each request refers to the legal basis that fits the jurisdiction and the request type, and you see the complete text before it is sent.",
  },
  {
    icon: ArchiveIcon,
    title: "The evidence stays with you",
    body: "Sent messages, broker replies and confirmations are kept together, so you can show later what you asked for and when.",
  },
  {
    icon: Minimize2Icon,
    title: "As little data as possible",
    body: "No date of birth, no identity document by default, no financial data. Every field that is collected explains why it exists.",
  },
];

export function WhyItMatters() {
  return (
    <section
      id="why-it-matters"
      aria-labelledby="why-it-matters-heading"
      className="border-t border-border"
    >
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-14 sm:px-6 md:py-20 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-16">
        <div className="flex flex-col gap-3">
          <h2
            id="why-it-matters-heading"
            className="font-heading text-2xl leading-tight font-semibold tracking-[-0.025em] text-balance md:text-[2rem]"
          >
            Why this is worth doing carefully
          </h2>
          <p className="text-[15.5px] leading-7 text-pretty text-muted-foreground">
            Data brokers collect and resell information about people who never contacted
            them. Many of them answer a properly worded request. The work is in the
            repetition: every broker has its own address, its own format and its own
            deadline.
          </p>
        </div>
        <ul className="divide-y divide-border border-y border-border">
          {POINTS.map((point) => {
            const Icon = point.icon;
            return (
              <li key={point.title} className="flex items-start gap-4 py-5">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-card text-foreground"
                >
                  <Icon className="size-4" />
                </span>
                <div className="flex flex-col gap-1">
                  <h3 className="font-heading text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                    {point.title}
                  </h3>
                  <p className="text-sm leading-6 text-pretty text-muted-foreground">
                    {point.body}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
