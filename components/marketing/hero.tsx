/**
 * Landing page hero. Owns the single `h1` of the page.
 *
 * The claims here are limited to what the software actually does: it prepares
 * requests, it shows them to you, and it sends nothing on its own.
 */
import Link from "next/link";
import { CheckIcon, LockIcon, TriangleAlertIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

const FACTS = [
  "Nothing leaves this instance until you have read and approved it.",
  "Every request keeps a record of what was sent, to whom and when.",
  "Free to use, open source, and you can run it on your own server.",
];

export function Hero() {
  return (
    <section aria-labelledby="hero-heading" className="bg-card">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-14 sm:px-6 md:py-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-14 lg:py-24">
        <div className="flex flex-col gap-6">
          <p className="inline-flex w-fit items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-foreground" />
            Open source privacy request desk · Self-hostable · Free
          </p>
          <h1
            id="hero-heading"
            className="font-heading text-[2.25rem] leading-[1.08] font-semibold tracking-[-0.035em] text-balance sm:text-5xl lg:text-[3.35rem]"
          >
            Prepare, approve and track your own privacy requests
          </h1>
          <p className="max-w-xl text-base leading-7 text-pretty text-muted-foreground sm:text-[17px]">
            Brokermogger writes the request a data broker needs, in the wording that fits
            the jurisdiction, and keeps track of the answer. You read the final text and
            decide whether it is sent.
          </p>
          <ul className="flex flex-col gap-2.5">
            {FACTS.map((fact) => (
              <li
                key={fact}
                className="flex items-start gap-2.5 text-sm leading-6 text-foreground/90"
              >
                <CheckIcon
                  aria-hidden="true"
                  className="mt-1 size-4 shrink-0 text-foreground"
                />
                <span>{fact}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button asChild size="lg">
              <Link href="/login">Create an account</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/#how-it-works">See how it works</Link>
            </Button>
          </div>
          <p className="text-[13px] leading-5 text-muted-foreground">
            You sign in with a one time link sent to your email address. There is no
            password to remember and no payment step.
          </p>
        </div>

        {/* Illustrative synthetic dossier preview — clearly labelled, no live data or fabricated outcomes. */}
        <div
          aria-label="Illustrative example of a privacy request awaiting approval"
          className="overflow-hidden rounded-xl border border-border bg-background shadow-[0_1px_3px_0_rgb(0_0_0_/_0.05),0_12px_32px_-12px_rgb(0_0_0_/_0.08)] dark:shadow-none"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/45 px-4 py-2.5 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Request review</span>
            <span className="font-mono text-[11px]">
              Illustrative example · Synthetic data
            </span>
          </div>
          <div className="flex flex-col gap-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-foreground">
                  Example Broker GmbH (demo)
                </p>
                <p className="font-mono text-xs text-muted-foreground">
                  DE · GDPR Art. 17 erasure · Web form
                </p>
              </div>
              <span className="inline-flex h-6 items-center gap-1.5 rounded-md border border-warning/30 bg-warning/10 px-2 text-xs font-medium text-warning">
                <TriangleAlertIcon aria-hidden="true" className="size-3" />
                Awaiting your approval
              </span>
            </div>

            <dl className="divide-y divide-border/80 rounded-lg border border-border bg-card px-3.5 text-xs">
              <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <dt className="text-muted-foreground">Destination</dt>
                <dd className="truncate font-mono text-foreground">
                  https://example.invalid/privacy
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <dt className="text-muted-foreground">Included identifiers</dt>
                <dd className="font-mono text-foreground">
                  A*** S*****, a***@example.org
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <dt className="text-muted-foreground">Exact message</dt>
                <dd className="text-muted-foreground">Concealed until revealed</dd>
              </div>
              <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <dt className="text-muted-foreground">Snapshot envelope</dt>
                <dd className="font-mono text-muted-foreground">sha256:9c4f…a18e</dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <LockIcon
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-foreground"
                />
                Nothing leaves this instance without your confirmation
              </span>
              <span className="rounded-md border border-border bg-card px-2 py-0.5 font-mono text-[11px] font-medium text-foreground">
                Approval required
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
