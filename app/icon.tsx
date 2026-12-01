import { ImageResponse } from "next/og";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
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
        borderRadius: 6,
        border: "1px solid #262626",
        fontSize: 18,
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
