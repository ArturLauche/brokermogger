/**
 * Closing call to action. Both buttons lead to the same sign in screen: the
 * one time link works for a new account and for an existing one.
 */
import Link from "next/link";

import { Button } from "@/components/ui/button";

export function ClosingCta() {
  return (
    <section
      id="get-started"
      aria-labelledby="get-started-heading"
      className="border-t border-border bg-card"
    >
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 md:py-20">
        <div className="flex flex-col justify-between gap-6 rounded-xl border border-border bg-background p-7 md:flex-row md:items-center md:p-10">
          <div className="flex max-w-xl flex-col gap-2">
            <h2
              id="get-started-heading"
              className="font-heading text-2xl leading-tight font-semibold tracking-[-0.025em] text-balance md:text-[1.75rem]"
            >
              Start with one request
            </h2>
            <p className="text-sm leading-6 text-pretty text-muted-foreground">
              Create an account, describe one profile and prepare a single request. You
              can look at everything the product would send before you approve it, and you
              can stop at any point.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <Button asChild size="lg">
              <Link href="/login">Create an account</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/login">Log in</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
