import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { RequestReviewWorkspace } from "@/components/marketing/request-review-workspace";
import { Button } from "@/components/ui/button";

export function Hero() {
  return (
    <section
      aria-labelledby="hero-heading"
      className="mx-auto grid w-full max-w-6xl items-center gap-8 px-4 py-9 sm:px-6 sm:py-12 lg:grid-cols-[minmax(0,0.86fr)_minmax(0,1.14fr)] lg:gap-14 lg:py-16"
    >
      <div className="min-w-0">
        <h1
          id="hero-heading"
          className="max-w-[17ch] font-heading text-[2.4rem] leading-[1.035] font-semibold tracking-[-0.049em] text-balance sm:text-[3.25rem] lg:text-[3.6rem]"
        >
          Manage your data broker requests.
        </h1>
        <p className="mt-5 max-w-[48ch] text-base leading-[1.65] text-pretty text-muted-foreground">
          Ask what data a broker holds or request deletion. Brokermogger helps you prepare
          a letter, track deadlines and log broker replies.
        </p>
        <p className="mt-3 max-w-[46ch] text-[15px] leading-6 text-pretty">
          You review the wording and recipient before request details are sent to a
          broker.
        </p>
        <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2">
          <Button asChild size="lg">
            <Link href="/availability" prefetch={false}>
              Check request options <ArrowRightIcon aria-hidden="true" />
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link href="/login">
              Sign in with email <ArrowRightIcon aria-hidden="true" />
            </Link>
          </Button>
          <Link
            href="/#how-it-works"
            className="inline-flex min-h-11 items-center text-sm font-medium underline decoration-muted-foreground/60 underline-offset-4 hover:decoration-foreground"
          >
            See how it works
          </Link>
        </div>
        <p className="mt-3 text-[13px] leading-5 text-muted-foreground">
          Free and open source. One email link for new and returning users.
        </p>
      </div>
      <RequestReviewWorkspace />
    </section>
  );
}
