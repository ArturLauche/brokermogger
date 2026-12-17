"use client";

import type { ReactNode } from "react";
import { useLinkStatus } from "next/link";
import { LoaderCircleIcon } from "lucide-react";

/** Link-local feedback preserves real HTTP redirects and not-found responses. */
export function LinkPending({ children }: { children?: ReactNode }) {
  const { pending } = useLinkStatus();
  const icon = (
    <LoaderCircleIcon
      aria-hidden="true"
      data-slot="link-pending-indicator"
      className="size-4 motion-safe:animate-spin"
    />
  );
  // Announce link activity without giving every idle link a page-status role.
  const announcement = (
    <span aria-live="polite" aria-atomic="true" className="sr-only">
      {pending ? "Loading screen" : null}
    </span>
  );
  if (children === undefined)
    return (
      <>
        {pending ? <span className="ml-auto inline-flex shrink-0">{icon}</span> : null}
        {announcement}
      </>
    );
  // Keep the original label in the accessibility tree and reserve its exact width.
  return (
    <span className="relative inline-grid min-w-0 place-items-center">
      <span className={pending ? "opacity-0" : undefined}>{children}</span>
      {pending ? (
        <span className="pointer-events-none absolute inset-0 grid place-items-center">
          {icon}
        </span>
      ) : null}
      {announcement}
    </span>
  );
}
