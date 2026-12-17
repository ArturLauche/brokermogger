import { ImageResponse } from "next/og";

import { brandMarkArtwork } from "@/components/common/brand-mark";

// Keep the dark document legible against dark browser chrome as well.
export function renderBrandIcon(size: { width: number; height: number }) {
  return new ImageResponse(
    <svg width={size.width} height={size.height} viewBox="0 0 20 20">
      <rect width="20" height="20" rx="4" fill="#fafafa" />
      {brandMarkArtwork("#0a0a0a", "#fafafa")}
    </svg>,
    size
  );
}
