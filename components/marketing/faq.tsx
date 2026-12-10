/**
 * Landing page FAQ.
 *
 * Uses native `<details>` / `<summary>` disclosures backed by `PUBLIC_FAQ_ITEMS`
 * so the answers work without JavaScript and stay identical to the FAQPage
 * JSON-LD emitted on `/`.
 */
import { ChevronDownIcon } from "lucide-react";

import { ExternalLink } from "@/components/common/external-link";
import { Section } from "@/components/marketing/section";
import { DEFAULT_DOCUMENTATION_URL } from "@/lib/config/site";
import { PUBLIC_FAQ_ITEMS } from "@/lib/content/faq";

export interface FaqProps {
  documentationUrl?: string;
}

export function Faq({ documentationUrl = DEFAULT_DOCUMENTATION_URL }: FaqProps) {
  return (
    <Section
      id="faq"
      layout="split"
      flush
      title="Questions people ask first"
      description="Plain answers about cost, privacy, household consent, and how the broker directory works."
      aside={
        <p className="text-sm text-muted-foreground">
          Need deployment or policy details?{" "}
          <ExternalLink href={documentationUrl} className="text-foreground">
            Instance documentation
          </ExternalLink>
        </p>
      }
    >
      <div className="divide-y divide-border">
        {PUBLIC_FAQ_ITEMS.map((item) => (
          <details key={item.id} id={item.id} className="group scroll-mt-16">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-4 py-4 text-[15px] font-medium text-foreground transition-colors duration-150 hover:bg-muted/35 sm:px-6 lg:px-8 [&::-webkit-details-marker]:hidden">
              <span>{item.question}</span>
              <ChevronDownIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180"
              />
            </summary>
            <div className="px-4 pr-8 pb-5 sm:px-6 lg:px-8">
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
