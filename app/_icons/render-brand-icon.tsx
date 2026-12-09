import { ImageResponse } from "next/og";

// The 16px and 32px frames in favicon.ico use this same artwork.
export function renderBrandIcon(size: { width: number; height: number }) {
  return new ImageResponse(
    <svg width={size.width} height={size.height} viewBox="0 0 32 32">
      <rect width="32" height="32" rx="7" fill="#fafafa" />
      <rect x="2" y="2" width="28" height="28" rx="5" fill="#0a0a0a" />
      <g fill="#fafafa">
        <rect x="8" y="8" width="16" height="2" rx="1" />
        <rect x="8" y="14" width="10" height="2" rx="1" />
        <rect x="20" y="14" width="4" height="4" rx="1" />
        <rect x="8" y="22" width="16" height="2" rx="1" />
      </g>
    </svg>,
    size
  );
}
