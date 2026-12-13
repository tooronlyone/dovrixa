import { ImageResponse } from "next/og";

// Same mark as app/icon.svg, inlined because this image is rendered without file access.
const LOGO = `data:image/svg+xml;base64,${btoa(`<svg width="64" height="64" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="dovrixaIconGrad" x1="7" y1="7" x2="64" y2="66" gradientUnits="userSpaceOnUse">
      <stop stop-color="#7C5CFF"/>
      <stop offset="1" stop-color="#4525C7"/>
    </linearGradient>
  </defs>
  <rect width="72" height="72" rx="18" fill="#0F172A"/>
  <path d="M36 9.5C51.1 9.5 63.5 21.7 63.5 36.5S51.1 63.5 36 63.5 8.5 51.3 8.5 36.5 20.9 9.5 36 9.5Z" stroke="url(#dovrixaIconGrad)" stroke-width="5" stroke-dasharray="23 8"/>
  <path d="M18 23.5 35.7 13 54 24M57.5 45 36 59 15.5 46" stroke="#7C5CFF" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="36" cy="12.5" r="7" fill="#724FFF"/>
  <circle cx="57.5" cy="24.5" r="7" fill="#5432D6"/>
  <circle cx="56.5" cy="47" r="7" fill="#6845EC"/>
  <circle cx="36" cy="59" r="7" fill="#4525C7"/>
  <circle cx="15" cy="47" r="7" fill="#5A38DB"/>
  <circle cx="15.5" cy="24" r="7" fill="#805FFF"/>
  <circle cx="36" cy="36" r="8.5" fill="url(#dovrixaIconGrad)"/>
</svg>`)}`;

export const alt = "Dovrixa — Team & AI Workspace by D-HAG";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "linear-gradient(135deg, #0b0f17 0%, #131c31 60%, #1e1b4b 100%)",
          color: "#f8fafc",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- next/image does not work inside ImageResponse */}
          <img src={LOGO} width={64} height={64} alt="" />
          <div style={{ fontSize: "34px", fontWeight: 800, letterSpacing: "-0.03em" }}>
            Dovrixa
          </div>
          <div
            style={{
              marginLeft: "12px",
              padding: "6px 14px",
              borderRadius: "999px",
              background: "rgba(99, 102, 241, 0.22)",
              border: "1px solid rgba(165, 180, 252, 0.35)",
              color: "#c7d2fe",
              fontSize: "16px",
              fontWeight: 700,
            }}
          >
            Built by D-HAG
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px", maxWidth: "900px" }}>
          <div style={{ fontSize: "62px", fontWeight: 800, lineHeight: 1.08, letterSpacing: "-0.04em" }}>
            One workspace. Every team &amp; AI aligned.
          </div>
          <div style={{ fontSize: "26px", color: "#94a3b8", lineHeight: 1.4 }}>
            Private organization messaging, role-based MCP AI leaders, and secure team collaboration.
          </div>
        </div>

        <div style={{ display: "flex", gap: "20px", fontSize: "18px", color: "#cbd5e1" }}>
          <span>Organization Controlled</span>
          <span>•</span>
          <span>Role-Based AI MCP</span>
          <span>•</span>
          <span>End-to-End Workspace Privacy</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
