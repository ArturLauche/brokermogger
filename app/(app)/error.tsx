"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { RouteError, type RouteErrorProps } from "@/components/common/route-error";
import { Button } from "@/components/ui/button";

export default function WorkspaceError({ error }: RouteErrorProps) {
  const path = usePathname();
  return (
    <RouteError
      error={error}
      fallbackCode="WORKSPACE_LOAD_FAILED"
      title="This screen could not be loaded"
      description="If you were sending a request, check its history before trying again. If the problem continues, give the error code below to the instance operator."
      action={
        <>
          <Button asChild variant="outline">
            <Link href="/requests" prefetch={false}>
              Check request history
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={path} prefetch={false}>
              Open without filters
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/dashboard" prefetch={false}>
              Return to dashboard
            </Link>
          </Button>
        </>
      }
    />
  );
}
