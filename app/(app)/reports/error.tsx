"use client";

import Link from "next/link";

import { RouteError, type RouteErrorProps } from "@/components/common/route-error";
import { Button } from "@/components/ui/button";

export default function ReportsError({ error }: RouteErrorProps) {
  return (
    <RouteError
      error={error}
      fallbackCode="REPORTS_LOAD_FAILED"
      title="Reports could not be loaded"
      description="Check the report list before creating another report. Queued reports can still finish in the background."
      action={
        <Button asChild variant="outline">
          <Link href="/reports" prefetch={false}>
            Open the first page
          </Link>
        </Button>
      }
    />
  );
}
