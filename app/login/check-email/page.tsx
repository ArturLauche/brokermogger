/**
 * Confirmation screen after a sign in link was requested.
 *
 * The wording is deliberately conditional. This page is shown for a known address, an unknown address and a
 * throttled address alike, so it must never confirm that an account exists. It has one next step: open the
 * latest link. Privacy and rate limit details stay in a native disclosure so the screen reads as a sign in
 * confirmation, not a policy notice.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronDownIcon } from "lucide-react";

import { BrandMark } from "@/components/common/brand-mark";
import { ThemeToggle } from "@/components/common/theme-toggle";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatMagicLinkExpiry } from "@/lib/auth/magicLinkExpiry";
import { readRequestContext } from "@/lib/auth/requestContext";
import { env } from "@/lib/config/env";
import { magicLinkPerEmail, magicLinkPerIp } from "@/lib/rateLimit/policies";

export const metadata: Metadata = {
  title: "Check your email",
  description: "The same confirmation appears whether a sign in link is issued or not.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function CheckEmailPage() {
  const linkDuration = formatMagicLinkExpiry(env.AUTH_MAGIC_LINK_TTL_SECONDS);
  const isDevelopment = env.APP_ENV === "development";
  // When the trusted proxy header yields no single client IP — not configured,
  // missing, or an appending forwarding chain — every caller shares one network
  // bucket, and visitors should see that explained rather than wonder why sign
  // in links stop arriving.
  const context = await readRequestContext();
  const sharedNetworkBucket =
    env.TRUSTED_PROXY_IP_HEADER === "none" || context.ipHash === null;

  return (
    <main
      id="main-content"
      className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center gap-6 px-4 py-12"
    >
      <div className="flex items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex items-center gap-2 font-heading text-sm font-semibold tracking-[-0.02em] text-foreground"
        >
          <BrandMark className="size-[18px]" />
          Brokermogger
        </Link>
        <ThemeToggle />
      </div>

      <div className="space-y-1.5">
        <h1 className="font-heading text-2xl font-semibold tracking-[-0.02em]">
          Check your email
        </h1>
        <p className="text-sm leading-6 text-muted-foreground">
          If a sign in request can be completed, the link is on its way to the address you
          entered.
        </p>
      </div>

      <Card className="shadow-[0_1px_3px_0_rgb(0_0_0_/_0.04)] dark:shadow-none">
        <CardHeader>
          <CardTitle>Open the latest sign in link on this device</CardTitle>
          <CardDescription>
            The link works once and expires after about {linkDuration}. Use the newest
            message if more than one arrives.
          </CardDescription>
        </CardHeader>
        <CardFooter className="text-sm">
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">No email yet?</span>{" "}
            <Link
              href="/login"
              className="rounded-sm font-medium text-foreground underline underline-offset-4 transition-colors hover:text-foreground/80"
            >
              Try another address
            </Link>
          </p>
        </CardFooter>
      </Card>

      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm text-muted-foreground transition-colors hover:text-foreground md:min-h-9 [&::-webkit-details-marker]:hidden">
          <span>Privacy and sign in limits</span>
          <ChevronDownIcon
            aria-hidden="true"
            className="size-4 shrink-0 transition-transform duration-150 group-open:rotate-180"
          />
        </summary>
        <div className="mt-1 space-y-2 text-xs leading-5 text-muted-foreground">
          <p>
            This page looks the same whether an address has an account or whether a link
            was sent. That keeps the sign in form from being used to test addresses.
          </p>
          <p>
            Signing in only opens your account. Nothing is sent to a data broker at this
            point.
          </p>
          <p>
            {magicLinkPerEmail.description} {magicLinkPerIp.description} Requests beyond
            these operational limits show this same page.
          </p>
          {sharedNetworkBucket ? (
            <p>
              This instance counts sign in requests for the whole network together.
              Contact the instance operator if that prevents you from signing in.
            </p>
          ) : null}
        </div>
      </details>

      {isDevelopment ? (
        <p className="text-xs leading-5 text-muted-foreground">
          Development instance: no real email is sent. The mock provider writes each
          message to{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
            {env.MOCK_EMAIL_DIR}
          </code>
          . Open the newest file there for the link.
        </p>
      ) : null}
    </main>
  );
}
