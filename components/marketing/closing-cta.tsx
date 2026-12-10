/**
 * Closing call to action inside the continuous architectural rail.
 *
 * One clear action to `/login` matching the passwordless email-link flow used
 * for both new and returning accounts.
 */
import Link from "next/link";

import { Button } from "@/components/ui/button";

export function ClosingCta() {
  return (
    <section
      id="get-started"
      aria-labelledby="get-started-heading"
      className="scroll-mt-16 border-t border-border bg-muted/40"
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-12 sm:px-6 md:flex-row md:items-center md:justify-between md:py-14 lg:border-x lg:border-border lg:px-8">
        <div className="flex max-w-xl flex-col gap-2">
          <h2
            id="get-started-heading"
            className="font-heading text-2xl leading-tight font-semibold tracking-[-0.025em] text-balance md:text-[1.75rem]"
          >
            Start with one request
          </h2>
          <p className="text-sm leading-6 text-pretty text-muted-foreground">
            Sign in with a one-time email link, prepare a draft for a single broker, and
            read every word before deciding whether to submit it. You can stop or delete
            your data at any point.
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-2 md:items-end">
          <Button asChild size="lg">
            <Link href="/login">Sign in with email</Link>
          </Button>
          <p className="text-xs text-muted-foreground">
            Same one-time email link for new and returning users. No password or payment.
          </p>
        </div>
      </div>
    </section>
  );
}
