"use client";

import Link from "next/link";

import { RouteError, type RouteErrorProps } from "@/components/common/route-error";
import { Button } from "@/components/ui/button";

export default function ExportsError({ error }: RouteErrorProps) {
  return (
    <RouteError
      error={error}
      fallbackCode="EXPORTS_LOAD_FAILED"
      title="Account exports could not be loaded"
      description="Check your existing copies before requesting another export. A queued copy can still finish in the background."
      action={
        <Button asChild variant="outline">
          <Link href="/settings/privacy/exports" prefetch={false}>
            Open the first page
          </Link>
        </Button>
      }
    />
  );
}
