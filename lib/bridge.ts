import { createHmac, timingSafeEqual } from "crypto";

export type BridgePushEvent = {
  event: "new_message";
  channel: "board" | "private" | "ai_private";
  organizationId: string;
  targetAgentIds: string[];
  senderName: string;
  senderRole?: string;
  preview: string;
  reason: "direct" | "mention" | "broadcast" | "coordinator_default";
  createdAt: string;
};

type BridgeTokenPayload = {
  orgId: string;
  uid: string;
  iat: number;
  /** Fingerprint of the AI's MCP token hash when the bridge token was issued to an AI (uid = "mcp-<agentId>"). */
  tv?: string;
};

/**
 * Tokens issued before revocation fingerprints existed carry no `tv` and cannot be revoked.
 * They keep working until this date so customers have time to re-copy their MCP config / reconnect
 * the bridge; after it they are rejected.
 */
export const LEGACY_BRIDGE_TOKEN_CUTOFF_MS = Date.UTC(2027, 0, 15);

export function legacyBridgeTokensAllowed() {
  return Date.now() < LEGACY_BRIDGE_TOKEN_CUTOFF_MS;
}

function bridgeSecret() {
  const secret = (process.env.SESSION_SECRET || "").trim();
  if (process.env.NODE_ENV === "production" && !secret) {
    throw new Error("SESSION_SECRET must be configured in production");
  }
  return secret || "orvexa-local-mcp";
}

function signPayload(payloadB64: string) {
  return createHmac("sha256", bridgeSecret())
    .update(`dovrixa-bridge.${payloadB64}`)
    .digest("base64url");
}

/** Short, non-reversible fingerprint of an AI's stored MCP token hash. Changes whenever the AI token is regenerated. */
export function mcpTokenFingerprint(tokenHash: string | null | undefined) {
  return tokenHash ? tokenHash.slice(0, 16) : "";
}

function decodeSigned(token: string, prefix: string, signedPrefix: string): Record<string, unknown> | null {
  if (!token || !token.startsWith(prefix)) return null;
  const raw = token.slice(prefix.length);
  const dotIdx = raw.indexOf(".");
  if (dotIdx <= 0) return null;
  const payloadB64 = raw.slice(0, dotIdx);
  const sig = raw.slice(dotIdx + 1);
  if (!payloadB64 || !sig) return null;

  const expected = signPayload(`${signedPrefix}${payloadB64}`);
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof parsed.exp === "number" && parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function createBridgeToken(organizationId: string, userId: string, agentTokenFingerprint?: string) {
  const payload: BridgeTokenPayload = {
    orgId: organizationId,
    uid: userId,
    iat: Date.now(),
    ...(agentTokenFingerprint ? { tv: agentTokenFingerprint } : {}),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(payloadB64);
  return `dvx_br_${payloadB64}.${sig}`;
}

/**
 * Verifies the signature only. Callers must use `verifyActiveBridgeToken` (lib/bridge-auth.ts),
 * which also confirms the holder still has access, so removed admins and regenerated AI tokens are revoked.
 */
export function verifyBridgeToken(token: string): { organizationId: string; userId: string; tokenVersion: string | null } | null {
  const parsed = decodeSigned(token, "dvx_br_", "");
  if (!parsed || typeof parsed.orgId !== "string" || typeof parsed.uid !== "string") return null;
  return {
    organizationId: parsed.orgId,
    userId: parsed.uid,
    tokenVersion: typeof parsed.tv === "string" && parsed.tv ? parsed.tv : null,
  };
}

type BridgeMcpTokenPayload = {
  orgId: string;
  aid: string;
  iat: number;
  /** Fingerprint of the AI's MCP token hash; regenerating or deactivating the AI revokes every bridge MCP token. */
  tv: string;
};

export function createBridgeMcpToken(organizationId: string, agentId: string, agentTokenFingerprint: string) {
  const payload: BridgeMcpTokenPayload = {
    orgId: organizationId,
    aid: agentId,
    iat: Date.now(),
    tv: agentTokenFingerprint,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(`mcp.${payloadB64}`);
  return `dvx_bm_${payloadB64}.${sig}`;
}

/** Signature check only; `tokenVersion` is null for legacy tokens and must be compared with the AI's current fingerprint. */
export function verifyBridgeMcpToken(token: string): { organizationId: string; agentId: string; tokenVersion: string | null } | null {
  const parsed = decodeSigned(token, "dvx_bm_", "mcp.");
  if (!parsed || typeof parsed.orgId !== "string" || typeof parsed.aid !== "string") return null;
  return {
    organizationId: parsed.orgId,
    agentId: parsed.aid,
    tokenVersion: typeof parsed.tv === "string" && parsed.tv ? parsed.tv : null,
  };
}

export function resolveBoardTargets(
  content: string,
  agents: Array<{ id: string; displayName: string; role: string }>,
  excludeAgentId?: string,
): { targetAgentIds: string[]; reason: BridgePushEvent["reason"] } {
  const eligible = agents.filter((agent) => agent.id !== excludeAgentId);
  if (eligible.length === 0) {
    return { targetAgentIds: [], reason: "broadcast" };
  }

  const lower = content.toLowerCase();
  if (/\B@(all|everyone|team)\b/.test(lower)) {
    return { targetAgentIds: eligible.map((a) => a.id), reason: "broadcast" };
  }

  const mentionedIds: string[] = [];
  for (const agent of eligible) {
    const roleLower = agent.role.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const nameSlug = agent.displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    const slug = `${agent.role}-${agent.displayName}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    const firstWord = agent.displayName.toLowerCase().split(/\s+/)[0]?.replace(/[^a-z0-9]+/g, "") ?? "";

    const candidates = [roleLower, nameSlug, slug, firstWord].filter(Boolean);
    const matched = candidates.some((token) => {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`\\B@${escaped}\\b`, "i").test(lower);
    });
    if (matched) {
      mentionedIds.push(agent.id);
    }
  }

  if (mentionedIds.length > 0) {
    return { targetAgentIds: mentionedIds, reason: "mention" };
  }

  // Default to CEO / Coordinator if no explicit @mention so all 10 agents don't burn tokens on every message
  const coordinator = eligible.find((a) => a.role.toUpperCase() === "CEO") ?? eligible[0];
  return { targetAgentIds: [coordinator.id], reason: "coordinator_default" };
}

type RealtimeHubBinding = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
};

export async function notifyOrgRealtimeHub(organizationId: string, event: BridgePushEvent) {
  if (!event.targetAgentIds.length) return;
  try {
    const { env } = await import("cloudflare:workers");
    const hub = (env as unknown as { REALTIME_HUB?: RealtimeHubBinding }).REALTIME_HUB;
    if (!hub) return;
    const stub = hub.get(hub.idFromName(organizationId));
    const res = await stub.fetch("https://realtime-hub/emit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
    });
    if (!res.ok) {
      console.error(`[bridge] realtime hub emit failed (${res.status}) for org ${organizationId}`);
    }
  } catch (error) {
    // Non-fatal in local next dev when cloudflare:workers binding is unavailable
    if (error instanceof Error && !error.message.includes("cloudflare:workers")) {
      console.error("[bridge] notifyOrgRealtimeHub error:", error.message);
    }
  }
}

export async function getOrgBridgeStatus(organizationId: string): Promise<{ connectedBridges: number }> {
  try {
    const { env } = await import("cloudflare:workers");
    const hub = (env as unknown as { REALTIME_HUB?: RealtimeHubBinding }).REALTIME_HUB;
    if (!hub) return { connectedBridges: 0 };
    const stub = hub.get(hub.idFromName(organizationId));
    const res = await stub.fetch("https://realtime-hub/status");
    if (!res.ok) return { connectedBridges: 0 };
    return (await res.json()) as { connectedBridges: number };
  } catch {
    return { connectedBridges: 0 };
  }
}
