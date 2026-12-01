import { cn } from "@/lib/utils";

/**
 * Monochrome geometric emblem for Brokermogger: a structured document frame
 * with redacted ledger lines, communicating privacy control without
 * decorative cybersecurity cliches.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className={cn("size-5 shrink-0", className)}
    >
      <rect
        x="2"
        y="2"
        width="16"
        height="16"
        rx="3.5"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M6 7h8M6 10.5h5M6 14h8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <rect x="12.5" y="9.25" width="2" height="2.5" rx="0.5" fill="currentColor" />
    </svg>
  );
}
