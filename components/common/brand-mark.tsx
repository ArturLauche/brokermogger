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
      {brandMarkArtwork()}
    </svg>
  );
}

// ImageResponse serializes SVG children directly, without CSS or nested components.
export function brandMarkArtwork(ink = "currentColor", paper?: string) {
  return (
    <g fill="none">
      <path
        d="M4.25 1.5h8.5L18 6.75v9.5A2.25 2.25 0 0 1 15.75 18.5H4.25A2.25 2.25 0 0 1 2 16.25V3.75A2.25 2.25 0 0 1 4.25 1.5Z"
        fill={ink}
      />
      <path
        d="M12.5 1.5v4A1.5 1.5 0 0 0 14 7h4"
        stroke={paper}
        className={paper ? undefined : "stroke-background"}
        strokeWidth="1.25"
      />
      <path
        d="M5.5 7h3M5.5 10.5H14M5.5 14h5.25"
        stroke={paper}
        className={paper ? undefined : "stroke-background"}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </g>
  );
}
