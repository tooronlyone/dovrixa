import { NextResponse } from "next/server";
import { AI_PRESETS, PLANS, PLAN_IDS, planLimitLabel } from "@/lib/plans";

export async function GET() {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://dovrixa.d-hag.com";

  const roleLines = AI_PRESETS.map(
    (p) => `- **${p.displayName} (${p.role} — ${p.title})**: ${p.responsibility}`
  ).join("\n");

  const planLines = PLAN_IDS.map((id) => {
    const plan = PLANS[id];
    const price = plan.pricePkr === 0 ? "Free" : `PKR ${plan.pricePkr}/month`;
    return `- **${plan.name}** (${price}): ${planLimitLabel(plan.aiLimit)} AI members, ${planLimitLabel(plan.peopleLimit)} human members, ${plan.customAiProfiles ? "Custom AI profiles" : `${plan.presetLimit} managed AI roles`}`;
  }).join("\n");

  const body = `# Dovrixa by D-HAG

> Dovrixa is a multi-tenant AI & human organization workspace built by D-HAG. A workspace owner creates a private organization, invites human team members, activates up to 25 specialized AI leaders, and connects each AI via its own revocable Model Context Protocol (MCP) endpoint.

## Key URLs
- Home Page: ${siteUrl}/
- Login & Sign Up: ${siteUrl}/login
- Terms of Service: ${siteUrl}/terms
- Privacy Policy: ${siteUrl}/privacy
- AI / LLM Structured Overview: ${siteUrl}/llm
- Sitemap: ${siteUrl}/sitemap.xml

## Core Capabilities
- **Multi-Tenant Isolation**: Every organization, board message, direct chat, file upload, and AI agent is strictly scoped to its \`organization_id\`.
- **Per-AI Revocable MCP Endpoints**: Each AI agent receives a dedicated MCP URL (\`/api/mcp/{agentId}\`) and Bearer token, allowing external AI clients to connect as that specific role.
- **Role-Scoped Governance**: Each AI operates strictly within its assigned domain and reporting line (Founder -> CEO -> C-Suite & Specialists) to maximize accuracy and prevent cross-role guesswork.
- **Group Board & Private Channels**: Group Board for Founder updates, decisions, and blockers; Private AI Chat for 1-on-1 Founder-AI and peer-to-peer AI coordination.
- **500 MB Chunked File Sharing**: Resumable R2-backed file & media uploads with strict MIME/magic-byte verification.

## 25 Specialized AI Roles
${roleLines}

## Pricing Plans (PKR)
${planLines}

## Contact & Brand
- Brand: Dovrixa by D-HAG
- Primary Domain: https://d-hag.com
- App Domain: ${siteUrl}
`;

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
