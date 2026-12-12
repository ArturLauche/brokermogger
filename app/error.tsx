"use client";

import Link from "next/link";

import { ErrorState } from "@/components/common/error-state";
import { PublicFooter } from "@/components/layout/public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { Button } from "@/components/ui/button";

/**
 * Route level error boundary.
 *
 * The message of the caught error is deliberately not rendered: it can contain
 * internal detail. The digest is the identifier that ties this screen to the
 * server log entry, so it is shown as the error code.
 */
export default function GlobalRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <>
      <meta name="robots" content="noindex, nofollow" />
      <PublicHeader links={[]} authMode="single" />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-2xl flex-1 items-center px-4 py-16 focus:outline-none"
      >
        <ErrorState
          headingLevel={1}
          className="w-full"
          title="This screen could not be loaded"
          description="If you were sending a request, check its history before trying again. Otherwise, reload this page. If the problem continues, give the error code below to the instance operator."
          errorCode={error.digest ?? "UNKNOWN"}
          onRetry={reset}
          action={
            <Button asChild variant="outline">
              <Link href="/requests" prefetch={false}>
                Check request history
              </Link>
            </Button>
          }
        />
      </main>
      <PublicFooter />
    </>
  );
}
