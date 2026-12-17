"use client";

import Link from "next/link";

import { RouteError, type RouteErrorProps } from "@/components/common/route-error";
import { Button } from "@/components/ui/button";

export default function AdminError({ error }: RouteErrorProps) {
  return (
    <RouteError
      error={error}
      fallbackCode="ADMIN_LOAD_FAILED"
      title="Administration could not be loaded"
      description="Reload to see the current configuration. Check the saved values or the audit log before repeating a change."
      action={
        <Button asChild variant="outline">
          <Link href="/admin" prefetch={false}>
            Return to administration
          </Link>
        </Button>
      }
    />
  );
}
