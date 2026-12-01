import { PUBLIC_FAQ_ITEMS } from "@/lib/content/faq";
import { Section } from "@/components/marketing/section";

export function Faq() {
  return (
    <Section
      id="faq"
      title="Questions people ask first"
      description="If something here is unclear, the documentation of the instance goes into more detail."
    >
      <div className="max-w-3xl divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
        {PUBLIC_FAQ_ITEMS.map((item) => (
          <details key={item.id} id={item.id} className="group">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3.5 text-[15px] font-medium text-foreground transition-colors hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
              <span>{item.question}</span>
              <span
                aria-hidden="true"
                className="shrink-0 text-xs text-muted-foreground transition-transform duration-150 group-open:rotate-180"
              >
                ▾
              </span>
            </summary>
            <div className="border-t border-border/70 bg-background/60 px-5 py-4">
              <p className="max-w-prose text-sm leading-6 text-pretty text-muted-foreground">
                {item.answer}
              </p>
            </div>
          </details>
        ))}
      </div>
    </Section>
  );
}
