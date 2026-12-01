import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#0a0a0a",
        color: "#fafafa",
        borderRadius: 36,
        fontSize: 104,
        fontWeight: 600,
        fontFamily: "ui-sans-serif, system-ui, -apple-system, sans-serif",
        letterSpacing: "-0.04em",
      }}
    >
      B
    </div>,
    size
  );
}
