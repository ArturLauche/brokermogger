/**
 * Landing page hero. Owns the single `h1` of the page.
 *
 * Uses an editorial top header bar inside the architectural hairline frame
 * paired directly above the full-width two-pane Request Review workspace.
 */
import Link from "next/link";

import { RequestReviewWorkspace } from "@/components/marketing/request-review-workspace";
import { Button } from "@/components/ui/button";

export function Hero() {
  return (
    <section aria-labelledby="hero-heading" className="bg-background">
      <div className="mx-auto flex w-full max-w-6xl flex-col lg:min-h-[min(calc(100svh-3.5rem),52.5rem)] lg:justify-between lg:border-x lg:border-border">
        <div className="grid gap-6 px-4 py-8 sm:px-6 md:py-10 lg:my-auto lg:grid-cols-[minmax(0,1.32fr)_minmax(0,0.68fr)] lg:items-end lg:gap-12 lg:px-8 lg:py-16">
          <div className="flex min-w-0 flex-col gap-4">
            <h1
              id="hero-heading"
              className="font-heading text-[2.125rem] leading-[1.06] font-semibold tracking-[-0.035em] text-balance text-foreground sm:text-[2.75rem] lg:text-[3.25rem]"
            >
              Take control of your data broker requests
            </h1>
            <p className="max-w-2xl text-[15.5px] leading-7 text-pretty text-muted-foreground sm:text-[17px] sm:leading-[1.6]">
              Data brokers collect and resell personal details without asking you.
              Brokermogger prepares privacy requests for your jurisdiction and helps you
              track deadlines and log broker replies. You inspect and approve the exact
              wording before request details are sent to a broker.
            </p>
          </div>

          <div className="flex flex-col items-start gap-3 lg:items-end lg:text-right">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 lg:justify-end">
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
            <p className="max-w-sm text-[13px] leading-5 text-muted-foreground">
              One-time email link for new and returning users. Free, open source under
              AGPL-3.0, with no password or payment.
            </p>
          </div>
        </div>

        <div className="border-t border-border">
          <RequestReviewWorkspace />
        </div>
      </div>
    </section>
  );
}
