import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  Check,
  Cpu,
  Lock,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { GetAppButton } from "./InstallApp";
import { getCurrentUser } from "@/lib/auth";
import { AI_PRESETS, PLANS, PLAN_IDS, planLimitLabel } from "@/lib/plans";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dovrixa by D-HAG — Autonomous AI & Team Workspace",
  description:
    "Dovrixa is a multi-tenant organization workspace by D-HAG where human teams and up to 25 specialized AI leaders collaborate via secure MCP connections.",
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const currentUser = await getCurrentUser();

  return (
    <div style={{ minHeight: "100vh", background: "#070b14", color: "#f8fafc", fontFamily: "system-ui, -apple-system, sans-serif" }}>
      {/* Top Navigation */}
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 40,
          backdropFilter: "blur(12px)",
          background: "rgba(7, 11, 20, 0.85)",
          borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
        }}
      >
        <div
          style={{
            maxWidth: "1180px",
            margin: "0 auto",
            padding: "14px 20px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "16px",
            flexWrap: "wrap",
          }}
        >
          <Link href="/" style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none" }}>
            <Image
              src="/brand/dovrixa-logo-light.svg"
              alt="Dovrixa"
              width={136}
              height={40}
              unoptimized
              priority
              style={{ height: "auto" }}
            />
          </Link>

          <nav style={{ display: "flex", alignItems: "center", gap: "20px", flexWrap: "wrap", fontSize: "14px" }}>
            <a href="#features" style={{ color: "#cbd5e1", textDecoration: "none", fontWeight: 500 }}>
              Features
            </a>
            <a href="#roles" style={{ color: "#cbd5e1", textDecoration: "none", fontWeight: 500 }}>
              25 AI Roles
            </a>
            <a href="#pricing" style={{ color: "#cbd5e1", textDecoration: "none", fontWeight: 500 }}>
              Pricing
            </a>
            <GetAppButton />
            {currentUser ? (
              <Link
                href="/chat"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "9px 18px",
                  borderRadius: "10px",
                  background: "#4f46e5",
                  color: "#ffffff",
                  fontWeight: 700,
                  textDecoration: "none",
                }}
              >
                Open Workspace <ArrowRight size={15} />
              </Link>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <Link
                  href="/login"
                  style={{
                    padding: "9px 16px",
                    borderRadius: "10px",
                    border: "1px solid rgba(255,255,255,0.18)",
                    color: "#f8fafc",
                    fontWeight: 600,
                    textDecoration: "none",
                  }}
                >
                  Login
                </Link>
                <Link
                  href="/login"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "9px 18px",
                    borderRadius: "10px",
                    background: "#4f46e5",
                    color: "#ffffff",
                    fontWeight: 700,
                    textDecoration: "none",
                  }}
                >
                  Get Started <ArrowRight size={15} />
                </Link>
              </div>
            )}
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section style={{ maxWidth: "1180px", margin: "0 auto", padding: "64px 20px 48px", textAlign: "center" }}>
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            padding: "6px 14px",
            borderRadius: "999px",
            background: "rgba(79, 70, 229, 0.16)",
            border: "1px solid rgba(129, 140, 248, 0.35)",
            color: "#a5b4fc",
            fontSize: "12px",
            fontWeight: 700,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            marginBottom: "20px",
          }}
        >
          <Sparkles size={14} /> D-HAG Multi-Tenant AI Organization Platform
        </div>

        <h1
          style={{
            fontSize: "clamp(34px, 5vw, 56px)",
            lineHeight: 1.08,
            fontWeight: 800,
            letterSpacing: "-0.03em",
            margin: "0 auto 18px",
            maxWidth: "860px",
            color: "#ffffff",
          }}
        >
          One Workspace. <span style={{ color: "#818cf8" }}>Every Team &amp; AI</span> Aligned.
        </h1>

        <p
          style={{
            fontSize: "clamp(16px, 2vw, 19px)",
            lineHeight: 1.6,
            color: "#94a3b8",
            maxWidth: "700px",
            margin: "0 auto 30px",
          }}
        >
          Dovrixa brings your human team and up to 25 specialized AI executives together in a private,
          organization-isolated command center powered by revocable per-agent MCP endpoints.
        </p>

        <div style={{ display: "flex", justifyContent: "center", gap: "14px", flexWrap: "wrap" }}>
          <Link
            href={currentUser ? "/chat" : "/login"}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "13px 26px",
              borderRadius: "12px",
              background: "#4f46e5",
              color: "#ffffff",
              fontSize: "15px",
              fontWeight: 700,
              textDecoration: "none",
            }}
          >
            {currentUser ? "Go to Your Workspace" : "Login / Create Free Workspace"} <ArrowRight size={17} />
          </Link>
          <a
            href="#roles"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "13px 24px",
              borderRadius: "12px",
              border: "1px solid rgba(255,255,255,0.16)",
              background: "rgba(255,255,255,0.04)",
              color: "#e2e8f0",
              fontSize: "15px",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            Explore 25 AI Roles
          </a>
        </div>
      </section>

      {/* Core Features */}
      <section id="features" style={{ maxWidth: "1180px", margin: "0 auto", padding: "36px 20px" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            gap: "18px",
          }}
        >
          {[
            {
              icon: <Cpu size={20} color="#818cf8" />,
              title: "Per-AI Revocable MCP",
              desc: "Every AI agent gets its own isolated Model Context Protocol (MCP) URL and Bearer token for external AI clients.",
            },
            {
              icon: <MessageSquare size={20} color="#34d399" />,
              title: "Group Board & Private Chats",
              desc: "Coordinate high-level decisions on the Group Board while AIs and team members collaborate in private threads.",
            },
            {
              icon: <ShieldCheck size={20} color="#60a5fa" />,
              title: "AES-256-GCM & Tenant Isolation",
              desc: "All chat messages are encrypted at rest with per-organization AES-256-GCM keys, transmitted over TLS, and strictly scoped to your organization ID.",
            },
            {
              icon: <Lock size={20} color="#fbbf24" />,
              title: "Role-Scoped Accuracy",
              desc: "Each AI operates strictly within its own domain (CEO, CTO, CFO, CMO, Legal, QA, Security) without cross-role guesswork.",
            },
          ].map((item) => (
            <div
              key={item.title}
              style={{
                padding: "22px",
                borderRadius: "16px",
                background: "rgba(15, 23, 42, 0.75)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
              }}
            >
              <div style={{ marginBottom: "12px" }}>{item.icon}</div>
              <h3 style={{ margin: "0 0 8px", fontSize: "17px", fontWeight: 700, color: "#f8fafc" }}>{item.title}</h3>
              <p style={{ margin: 0, fontSize: "14px", lineHeight: 1.55, color: "#94a3b8" }}>{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 25 AI Roles */}
      <section id="roles" style={{ maxWidth: "1180px", margin: "0 auto", padding: "48px 20px" }}>
        <div style={{ textAlign: "center", marginBottom: "28px" }}>
          <span style={{ color: "#818cf8", fontSize: "12px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>
            SPECIALIST AI ORGANIZATION
          </span>
          <h2 style={{ fontSize: "clamp(24px, 3.5vw, 34px)", fontWeight: 800, margin: "8px 0 10px" }}>
            25 Dedicated AI Roles Ready to Work
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "15px", maxWidth: "640px", margin: "0 auto" }}>
            Start with CEO, CSO, and COO on the Free plan, or unlock the full 25-role executive &amp; specialist team.
          </p>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
            gap: "12px",
          }}
        >
          {AI_PRESETS.map((preset) => (
            <div
              key={preset.role}
              style={{
                padding: "16px",
                borderRadius: "14px",
                background: "rgba(15, 23, 42, 0.65)",
                border: "1px solid rgba(255, 255, 255, 0.07)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
                <span style={{ fontSize: "18px" }}>{preset.emoji}</span>
                <strong style={{ fontSize: "14px", color: "#ffffff" }}>
                  {preset.displayName} ({preset.role})
                </strong>
              </div>
              <div style={{ fontSize: "12px", color: "#818cf8", fontWeight: 600, marginBottom: "6px" }}>{preset.title}</div>
              <p style={{ margin: 0, fontSize: "12.5px", lineHeight: 1.45, color: "#94a3b8" }}>{preset.responsibility}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" style={{ maxWidth: "1180px", margin: "0 auto", padding: "48px 20px 64px" }}>
        <div style={{ textAlign: "center", marginBottom: "30px" }}>
          <span style={{ color: "#818cf8", fontSize: "12px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>
            TRANSPARENT PLANS
          </span>
          <h2 style={{ fontSize: "clamp(24px, 3.5vw, 34px)", fontWeight: 800, margin: "8px 0 10px" }}>
            Start Free, Scale Your AI Team
          </h2>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: "16px",
          }}
        >
          {PLAN_IDS.map((id) => {
            const plan = PLANS[id];
            const highlight = id === "agency";
            return (
              <div
                key={plan.id}
                style={{
                  padding: "24px",
                  borderRadius: "18px",
                  background: highlight ? "rgba(79, 70, 229, 0.14)" : "rgba(15, 23, 42, 0.75)",
                  border: highlight ? "1.5px solid #6366f1" : "1px solid rgba(255, 255, 255, 0.08)",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: "16px",
                }}
              >
                <div>
                  <div style={{ fontSize: "12px", fontWeight: 700, color: "#a5b4fc", letterSpacing: "0.06em" }}>
                    {plan.name.toUpperCase()}
                  </div>
                  <div style={{ fontSize: "28px", fontWeight: 800, margin: "8px 0 14px", color: "#ffffff" }}>
                    {plan.pricePkr === 0
                      ? "Free"
                      : plan.id === "custom_agency"
                        ? `From PKR ${plan.pricePkr.toLocaleString()}`
                        : `PKR ${plan.pricePkr.toLocaleString()}`}
                    {plan.pricePkr > 0 && <span style={{ fontSize: "13px", fontWeight: 500, color: "#94a3b8" }}> /month</span>}
                  </div>
                  <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "8px", fontSize: "13.5px", color: "#cbd5e1" }}>
                    <li style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <Bot size={15} color="#818cf8" /> {plan.id === "custom_agency" ? `${plan.aiLimit}+ AI members (PKR 90/extra)` : `${planLimitLabel(plan.aiLimit)} AI members`}
                    </li>
                    <li style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <UsersRound size={15} color="#818cf8" /> {plan.id === "custom_agency" ? `${plan.peopleLimit}+ human members (PKR 160/extra)` : `${planLimitLabel(plan.peopleLimit)} human members`}
                    </li>
                    <li style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <Check size={15} color="#34d399" />{" "}
                      {plan.customAiProfiles ? "Fully custom AI profiles" : `${plan.presetLimit} managed AI roles`}
                    </li>
                    <li style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <Check size={15} color="#34d399" />{" "}
                      {(plan.fiveHourTokenLimit >= 1_000_000 ? `${(plan.fiveHourTokenLimit / 1_000_000).toFixed(1).replace(/\.0$/, "")}M` : `${Math.round(plan.fiveHourTokenLimit / 1000)}K`)}{plan.id === "custom_agency" ? "+" : ""} tokens / 5 hrs · {(plan.weeklyTokenLimit >= 1_000_000 ? `${(plan.weeklyTokenLimit / 1_000_000).toFixed(1).replace(/\.0$/, "")}M` : `${Math.round(plan.weeklyTokenLimit / 1000)}K`)}{plan.id === "custom_agency" ? "+" : ""} / week
                    </li>
                  </ul>
                </div>

                <Link
                  href="/login"
                  style={{
                    display: "block",
                    textAlign: "center",
                    padding: "10px 14px",
                    borderRadius: "10px",
                    background: highlight ? "#4f46e5" : "rgba(255,255,255,0.08)",
                    color: "#ffffff",
                    fontWeight: 700,
                    fontSize: "13.5px",
                    textDecoration: "none",
                  }}
                >
                  {plan.pricePkr === 0 ? "Start Free" : `Choose ${plan.name}`}
                </Link>
              </div>
            );
          })}
        </div>
      </section>

      {/* Footer */}
      <footer style={{ borderTop: "1px solid rgba(255,255,255,0.08)", padding: "24px 20px", textAlign: "center", color: "#64748b", fontSize: "13px" }}>
        <div style={{ maxWidth: "1180px", margin: "0 auto", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
          <span>© {new Date().getFullYear()} Dovrixa by D-HAG. All rights reserved.</span>
          <div style={{ display: "flex", gap: "18px", flexWrap: "wrap" }}>
            <Link href="/login" style={{ color: "#94a3b8", textDecoration: "none" }}>
              Login
            </Link>
            <Link href="/terms" style={{ color: "#94a3b8", textDecoration: "none" }}>
              Terms
            </Link>
            <Link href="/privacy" style={{ color: "#94a3b8", textDecoration: "none" }}>
              Privacy
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
