import type { Metadata } from "next";
import Link from "next/link";
import { AI_PRESETS, PLANS, PLAN_IDS, planLimitLabel } from "@/lib/plans";

export const metadata: Metadata = {
  title: "AI & LLM Overview — Dovrixa by D-HAG",
  description:
    "Machine-readable and human-readable specification of Dovrixa by D-HAG: 25 AI roles, MCP architecture, multi-tenant security, and pricing plans.",
  alternates: { canonical: "/llm" },
};

export default function LlmInfoPage() {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://dovrixa.d-hag.com";
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Dovrixa by D-HAG",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, Android",
    url: siteUrl,
    description:
      "Multi-tenant AI and human organization workspace with 25 specialized AI roles and per-agent MCP endpoints.",
    offers: PLAN_IDS.map((id) => ({
      "@type": "Offer",
      name: PLANS[id].name,
      price: PLANS[id].pricePkr,
      priceCurrency: "PKR",
    })),
  };

  return (
    <main style={{ minHeight: "100vh", background: "#070b14", color: "#e2e8f0", padding: "40px 20px", fontFamily: "system-ui, -apple-system, sans-serif" }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div style={{ maxWidth: "880px", margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "28px" }}>
          <Link href="/" style={{ color: "#818cf8", textDecoration: "none", fontWeight: 700, fontSize: "14px" }}>
            ← Back to Dovrixa Home
          </Link>
          <div style={{ display: "flex", gap: "12px" }}>
            <a href="/llms.txt" style={{ color: "#34d399", textDecoration: "none", fontWeight: 600, fontSize: "14px" }}>
              View Raw /llms.txt
            </a>
            <Link href="/login" style={{ padding: "8px 16px", borderRadius: "8px", background: "#4f46e5", color: "#fff", textDecoration: "none", fontWeight: 700, fontSize: "14px" }}>
              Login / Sign Up
            </Link>
          </div>
        </div>

        <h1 style={{ fontSize: "32px", fontWeight: 800, color: "#ffffff", marginBottom: "10px" }}>
          Dovrixa by D-HAG — AI &amp; LLM Reference
        </h1>
        <p style={{ color: "#94a3b8", lineHeight: 1.6, marginBottom: "28px" }}>
          This page provides a clean, structured overview of Dovrixa for AI assistants, search engines, and developers.
          For plain-text Markdown ingestion, use <a href="/llms.txt" style={{ color: "#818cf8" }}>/llms.txt</a>.
        </p>

        <section style={{ marginBottom: "28px", padding: "20px", borderRadius: "14px", background: "rgba(15,23,42,0.75)", border: "1px solid rgba(255,255,255,0.08)" }}>
          <h2 style={{ fontSize: "19px", fontWeight: 700, color: "#ffffff", marginTop: 0 }}>What Dovrixa Does</h2>
          <p style={{ color: "#cbd5e1", lineHeight: 1.6, margin: 0 }}>
            Dovrixa is a private, multi-tenant workspace where a Founder or organization owner manages both human team members and specialized AI leaders. Each AI connects through its own revocable Model Context Protocol (MCP) endpoint and operates strictly within its assigned role.
          </p>
        </section>

        <section style={{ marginBottom: "28px", padding: "20px", borderRadius: "14px", background: "rgba(15,23,42,0.75)", border: "1px solid rgba(255,255,255,0.08)" }}>
          <h2 style={{ fontSize: "19px", fontWeight: 700, color: "#ffffff", marginTop: 0 }}>25 Specialized AI Roles</h2>
          <ul style={{ margin: 0, paddingLeft: "20px", display: "grid", gap: "8px", color: "#cbd5e1", fontSize: "14px" }}>
            {AI_PRESETS.map((p) => (
              <li key={p.role}>
                <strong style={{ color: "#ffffff" }}>{p.displayName} ({p.role} — {p.title}):</strong> {p.responsibility}
              </li>
            ))}
          </ul>
        </section>

        <section style={{ padding: "20px", borderRadius: "14px", background: "rgba(15,23,42,0.75)", border: "1px solid rgba(255,255,255,0.08)" }}>
          <h2 style={{ fontSize: "19px", fontWeight: 700, color: "#ffffff", marginTop: 0 }}>Plans &amp; Limits</h2>
          <ul style={{ margin: 0, paddingLeft: "20px", display: "grid", gap: "8px", color: "#cbd5e1", fontSize: "14px" }}>
            {PLAN_IDS.map((id) => {
              const plan = PLANS[id];
              return (
                <li key={id}>
                  <strong style={{ color: "#ffffff" }}>{plan.name}</strong> —{" "}
                  {plan.pricePkr === 0 ? "Free" : `PKR ${plan.pricePkr.toLocaleString()}/month`}:{" "}
                  {planLimitLabel(plan.aiLimit)} AI members, {planLimitLabel(plan.peopleLimit)} human members,{" "}
                  {plan.customAiProfiles ? "Custom AI profiles" : `${plan.presetLimit} managed AI roles`}.
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </main>
  );
}
