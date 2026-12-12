import type { Metadata } from "next";
import Link from "next/link";

import { InstancePublicFooter } from "@/components/layout/instance-public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <>
      <PublicHeader authMode="single" />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 px-4 py-12 focus:outline-none"
      >
        <p className="font-mono text-sm text-muted-foreground">404</p>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          This page does not exist
        </h1>
        <p className="max-w-prose text-sm leading-6 text-muted-foreground">
          Check the address. The page may have moved, or the item may be unavailable to
          this account.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Button asChild>
            <Link href="/">Go to the start page</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/dashboard" prefetch={false}>
              Open dashboard
            </Link>
          </Button>
        </div>
      </main>
      <InstancePublicFooter />
    </>
  );
}
