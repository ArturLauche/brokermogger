/**
 * Landing page hero. Owns the single `h1` of the page.
 *
 * Answers within five seconds what Brokermogger does, what the user stays in
 * control of, and what happens when they click through to `/login`.
 */
import Link from "next/link";

import { RequestReviewPreview } from "@/components/marketing/request-review-preview";
import { Button } from "@/components/ui/button";

export function Hero() {
  return (
    <section
      aria-labelledby="hero-heading"
      className="bg-background lg:flex lg:min-h-[min(calc(100svh-3.5rem),51rem)] lg:items-center"
    >
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 md:py-16 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)] lg:items-center lg:gap-14 lg:py-20">
        <div className="flex min-w-0 flex-col gap-5">
          <h1
            id="hero-heading"
            className="font-heading text-[2.125rem] leading-[1.08] font-semibold tracking-[-0.035em] text-balance text-foreground sm:text-[2.75rem] lg:text-[3.25rem]"
          >
            Take control of your data broker requests
          </h1>

          <p className="max-w-[33rem] text-[15.5px] leading-7 text-pretty text-muted-foreground sm:text-[17px] sm:leading-[1.65]">
            Data brokers collect and resell personal information without asking you.
            Brokermogger prepares privacy requests for your jurisdiction and tracks every
            reply — you inspect and approve the exact text before anything is sent.
          </p>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
            <Button asChild size="lg">
              <Link href="/login">Sign in with email</Link>
            </Button>
            <Link
              href="/#how-it-works"
              className="inline-flex min-h-11 items-center text-sm font-medium text-foreground underline decoration-border underline-offset-4 transition-colors duration-150 hover:decoration-foreground pointer-fine:md:min-h-9"
            >
              See how it works
            </Link>
          </div>

          <p className="max-w-[33rem] border-t border-border pt-4 text-[13px] leading-5 text-muted-foreground">
            One-time email link for new and returning users. Free, open source under
            AGPL-3.0, with no password or payment step.
          </p>
        </div>

        <RequestReviewPreview />
      </div>
    </section>
  );
}
