import type { TokenShareMode } from "./plans";

export type AgentTokenUsage = {
  id: string;
  displayName: string;
  role: string;
  /** Share set by the owner for this AI; null when none is set. */
  percent: number | null;
  fiveHourUsed: number;
  weeklyUsed: number;
  extraUsed: number;
};

export type TokenSharing = { mode: TokenShareMode; maxPercent: number; agents: AgentTokenUsage[] };

export type AgentShare = { fraction: number; members: AgentTokenUsage[] } | null;

/**
 * The part of the workspace tokens one AI may use, and the AIs whose usage counts against it.
 * Returns null when the AI has no limit of its own. The same share applies to extra tokens.
 *
 * In "custom" mode, AIs without a share of their own use what is left over together, so they
 * can never take tokens that the owner set aside for another AI.
 */
export function getAgentShare(sharing: TokenSharing, agentId: string, aiLimit: number | null): AgentShare {
  const agent = sharing.agents.find((item) => item.id === agentId);
  if (!agent || sharing.mode === "shared") return null;
  if (sharing.mode === "equal") {
    const seats = aiLimit === null ? sharing.agents.length : Math.min(sharing.agents.length, aiLimit);
    return { fraction: 1 / Math.max(1, seats), members: [agent] };
  }
  if (sharing.mode === "max") return { fraction: sharing.maxPercent / 100, members: [agent] };
  if (agent.percent !== null) return { fraction: agent.percent / 100, members: [agent] };
  const reserved = sharing.agents.reduce((total, item) => total + (item.percent ?? 0), 0);
  return { fraction: Math.max(0, 100 - reserved) / 100, members: sharing.agents.filter((item) => item.percent === null) };
}

/** Whole tokens in a share. The tiny addition keeps fractions such as 1/3 from losing a token to rounding. */
export const tokenPortion = (total: number, fraction: number) => Math.floor(total * fraction + 1e-6);
