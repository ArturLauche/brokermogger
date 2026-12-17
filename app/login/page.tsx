/**
 * Sign in screen.
 *
 * One email field, one server action, no password. The form posts directly to
 * the action, so the flow also works with JavaScript disabled. Validation
 * errors come back as `?error=` because a redirect is the only way to report a
 * problem without client side state.
 */
import Link from "next/link";
import type { Metadata } from "next";

import { SignInFrame } from "@/components/layout/sign-in";
import { SubmitButton } from "@/components/common/submit-button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatMagicLinkExpiry } from "@/lib/auth/magicLinkExpiry";
import { env } from "@/lib/config/env";
import { safeNextPath } from "@/lib/auth/redirect";

import { requestMagicLink } from "./actions";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to Brokermogger with a one time link sent to your email address.",
  robots: { index: false, follow: false },
};

// The Content-Security-Policy nonce is created per request, so this page must
// never be served from the static shell.
export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[]; next?: string | string[] }>;
}) {
  const { error, next } = await searchParams;
  const nextPath = safeNextPath(next);
  const errorMessage =
    error === "missing_email"
      ? "Enter the email address you want to sign in with."
      : error
        ? "Enter an email address in the format name@example.org."
        : null;
  const linkDuration = formatMagicLinkExpiry(env.AUTH_MAGIC_LINK_TTL_SECONDS);

  return (
    <SignInFrame
      title="Sign in to Brokermogger"
      description={
        <>
          We’ll email you a link to sign in or create an account. It works once and
          expires after about {linkDuration}.
        </>
      }
    >
      <p className="mb-4 text-sm">
        <Link
          href="/availability"
          prefetch={false}
          className="underline underline-offset-4"
        >
          Check request options without signing in
        </Link>
      </p>
      <form action={requestMagicLink} className="flex flex-col gap-4" noValidate>
        {nextPath ? <input type="hidden" name="next" value={nextPath} /> : null}
        <Field data-invalid={errorMessage !== null}>
          <FieldLabel htmlFor="email">Your email address</FieldLabel>
          <Input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            placeholder="name@example.org"
            aria-invalid={errorMessage !== null}
            aria-describedby={
              errorMessage ? "email-error email-privacy" : "email-privacy"
            }
          />
          {errorMessage ? <FieldError id="email-error">{errorMessage}</FieldError> : null}
          <FieldDescription id="email-privacy">
            We use this address for sign-in links and account notifications. Signing in
            does not contact any broker.
          </FieldDescription>
        </Field>

        <SubmitButton className="w-full" pendingText="Sending sign in link…">
          Send me a sign in link
        </SubmitButton>
      </form>
    </SignInFrame>
  );
}
