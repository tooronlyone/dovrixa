import { createHash, randomBytes } from "crypto";

export const EXECUTIVE_ROLES = [
  { role: "CEO", title: "Chief Executive", emoji: "👑", responsibility: "Overall leadership, executive coordination aur final recommendations" },
  { role: "CSO", title: "Strategy", emoji: "🧠", responsibility: "Business planning, decisions aur expansion" },
  { role: "COO", title: "Operations", emoji: "⚙️", responsibility: "Daily tasks, management aur execution" },
  { role: "CTO", title: "Technology", emoji: "💻", responsibility: "Coding, software architecture aur infrastructure" },
  { role: "CMO", title: "Marketing", emoji: "📢", responsibility: "Branding, advertising aur customer acquisition" },
  { role: "CFO", title: "Finance", emoji: "💰", responsibility: "Budget, revenue aur financial analysis" },
  { role: "CPO", title: "Product", emoji: "📦", responsibility: "Product planning, features aur UI/UX" },
  { role: "CAIO", title: "AI Research", emoji: "🔬", responsibility: "AI models, training aur research" },
  { role: "CRO", title: "Revenue", emoji: "📊", responsibility: "Sales, market research aur revenue growth" },
] as const;

export function createTemporaryPassword() {
  return `Board@${randomBytes(6).toString("base64url")}`;
}

export function createMcpToken() {
  return `bai_${randomBytes(30).toString("base64url")}`;
}

export function hashMcpToken(token: string) {
  return createHash("sha256")
    .update(`${token}.${process.env.SESSION_SECRET ?? "boardroom-local-mcp"}`)
    .digest("hex");
}

export function mcpServerName(role: string, name: string) {
  const value = `${role}-${name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  return value || "boardroom-ai";
}

export function createMcpConfig(origin: string, agent: { id: string; role: string; displayName: string }, token: string) {
  return JSON.stringify({
    mcpServers: {
      [mcpServerName(agent.role, agent.displayName)]: {
        type: "http",
        url: `${origin}/api/mcp/${agent.id}`,
        headers: { Authorization: `Bearer ${token}` },
      },
    },
  }, null, 2);
}

