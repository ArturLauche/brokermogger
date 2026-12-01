import { ImageResponse } from "next/og";

export const alt = "Brokermogger — prepare, approve and track privacy requests";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: "#0a0a0a",
        color: "#ededed",
        padding: "72px 80px",
        fontFamily: "ui-sans-serif, system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottom: "1px solid #262626",
          paddingBottom: 24,
        }}
      >
        <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em" }}>
          Brokermogger
        </div>
        <div style={{ fontSize: 18, color: "#a3a3a3" }}>
          Open-source privacy request desk
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div
          style={{
            fontSize: 60,
            fontWeight: 600,
            lineHeight: 1.08,
            letterSpacing: "-0.03em",
            maxWidth: 960,
          }}
        >
          Prepare, approve, and track your own privacy requests.
        </div>
        <div style={{ fontSize: 26, color: "#a3a3a3", maxWidth: 880, lineHeight: 1.4 }}>
          Transparent request preparation, exact-message approval, and self-hostable case
          tracking. Nothing leaves without your confirmation.
        </div>
      </div>
      <div style={{ display: "flex", gap: 32, fontSize: 18, color: "#737373" }}>
        <span>Free &amp; open source</span>
        <span>Data minimised</span>
        <span>Explicit approval</span>
      </div>
    </div>,
    size
  );
}
