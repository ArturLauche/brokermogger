"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { useLinkStatus } from "next/link";
import { LoaderCircleIcon } from "lucide-react";

const BeginAnnouncement = createContext<(() => () => void) | null>(null);

/** Keep the live region outside links so modal dialogs can hide background navigation. */
export function LinkPendingProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  const begin = useCallback(() => {
    setCount((current) => current + 1);
    return () => setCount((current) => current - 1);
  }, []);
  return (
    <BeginAnnouncement.Provider value={begin}>
      {children}
      <span
        data-slot="navigation-announcement"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {count > 0 ? "Loading screen" : null}
      </span>
    </BeginAnnouncement.Provider>
  );
}

/** Link-local feedback preserves real HTTP redirects and not-found responses. */
export function LinkPending({ children }: { children?: ReactNode }) {
  const { pending } = useLinkStatus();
  const begin = useContext(BeginAnnouncement);
  useEffect(() => {
    if (pending) return begin?.();
  }, [begin, pending]);
  const icon = (
    <LoaderCircleIcon
      aria-hidden="true"
      data-slot="link-pending-indicator"
      className="size-4 motion-safe:animate-spin"
    />
  );
  if (children === undefined)
    return pending ? <span className="ml-auto inline-flex shrink-0">{icon}</span> : null;
  // Keep the original label in the accessibility tree and reserve its exact width.
  return (
    <span className="relative inline-grid min-w-0 place-items-center">
      <span className={pending ? "opacity-0" : undefined}>{children}</span>
      {pending ? (
        <span className="pointer-events-none absolute inset-0 grid place-items-center">
          {icon}
        </span>
      ) : null}
    </span>
  );
}
