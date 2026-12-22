import { sql } from "drizzle-orm";
import { getDb, withTransaction } from "./db";
import { normalizeTokenShareMode, resolveEffectivePlan, type PlanId } from "./plans";
import { aiTokenUsage } from "./schema";
import { getAgentShare, tokenPortion, type AgentShare, type TokenSharing } from "./token-shares";

export const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
export const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 1 word = 1 token. Counts whitespace-delimited words written by an AI.
 */
export function countWordTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export type TokenUsageStatus = {
  fiveHourUsed: number;
  fiveHourLimit: number;
  fiveHourResetAt: string | null;
  weeklyUsed: number;
  weeklyLimit: number;
  weeklyResetAt: string | null;
};

/** Plan tokens used by the whole workspace. Extra (bought) tokens are counted separately. */
export async function getOrgTokenUsageStatus(
  organizationId: string,
  planId: PlanId,
  customAiLimit?: number | null,
): Promise<TokenUsageStatus> {
  const plan = resolveEffectivePlan(planId, { aiLimit: customAiLimit });
  const now = Date.now();
  const fiveHoursAgo = new Date(now - FIVE_HOURS_MS);
  const oneWeekAgo = new Date(now - ONE_WEEK_MS);

  const res = await getDb().execute(sql`
    SELECT
      COALESCE(SUM(CASE WHEN created_at >= ${fiveHoursAgo} THEN tokens - extra_tokens ELSE 0 END), 0)::bigint AS five_hour_used,
      MIN(CASE WHEN created_at >= ${fiveHoursAgo} THEN created_at ELSE NULL END) AS five_hour_oldest,
      COALESCE(SUM(tokens - extra_tokens), 0)::bigint AS weekly_used,
      MIN(created_at) AS weekly_oldest
    FROM ai_token_usage
    WHERE organization_id = ${organizationId}::uuid
      AND created_at >= ${oneWeekAgo}
      AND tokens > extra_tokens
  `);

  const row = (res.rows[0] ?? {}) as {
    five_hour_used?: string | number;
    five_hour_oldest?: string | Date | null;
    weekly_used?: string | number;
    weekly_oldest?: string | Date | null;
  };

  const fiveHourUsed = Number(row.five_hour_used ?? 0);
  const weeklyUsed = Number(row.weekly_used ?? 0);
  const fiveHourOldest = row.five_hour_oldest ? new Date(row.five_hour_oldest) : null;
  const weeklyOldest = row.weekly_oldest ? new Date(row.weekly_oldest) : null;

  return {
    fiveHourUsed,
    fiveHourLimit: plan.fiveHourTokenLimit,
    fiveHourResetAt: fiveHourOldest ? new Date(fiveHourOldest.getTime() + FIVE_HOURS_MS).toISOString() : null,
    weeklyUsed,
    weeklyLimit: plan.weeklyTokenLimit,
    weeklyResetAt: weeklyOldest ? new Date(weeklyOldest.getTime() + ONE_WEEK_MS).toISOString() : null,
  };
}

export type ExtraTokens = { purchased: number; used: number; remaining: number };

/** Extra tokens that are valid now: those bought for the subscription that is active at this moment. */
export async function getExtraTokens(organizationId: string): Promise<ExtraTokens> {
  const res = await getDb().execute(sql`
    SELECT COALESCE(SUM(t.tokens), 0)::bigint AS purchased, COALESCE(SUM(t.used), 0)::bigint AS used
    FROM token_topups t
    JOIN subscriptions s ON s.id = t.subscription_id
    WHERE t.organization_id = ${organizationId}::uuid AND s.status = 'active' AND s.ends_at > now()
  `);
  const row = (res.rows[0] ?? {}) as { purchased?: string | number; used?: string | number };
  const purchased = Number(row.purchased ?? 0);
  const used = Number(row.used ?? 0);
  return { purchased, used, remaining: Math.max(0, purchased - used) };
}

export async function getTokenSharing(organizationId: string): Promise<TokenSharing> {
  const now = Date.now();
  const fiveHoursAgo = new Date(now - FIVE_HOURS_MS);
  const oneWeekAgo = new Date(now - ONE_WEEK_MS);
  const db = getDb();
  const [orgResult, agentResult] = await Promise.all([
    db.execute(sql`SELECT token_share_mode, token_share_max_percent FROM organizations WHERE id = ${organizationId}::uuid`),
    db.execute(sql`
      WITH valid_topups AS (
        SELECT MIN(t.created_at) AS since
        FROM token_topups t
        JOIN subscriptions s ON s.id = t.subscription_id
        WHERE t.organization_id = ${organizationId}::uuid AND s.status = 'active' AND s.ends_at > now()
      ), recent AS (
        SELECT ai_agent_id,
          SUM(CASE WHEN created_at >= ${fiveHoursAgo} THEN tokens - extra_tokens ELSE 0 END) AS five_hour_used,
          SUM(tokens - extra_tokens) AS weekly_used
        FROM ai_token_usage
        WHERE organization_id = ${organizationId}::uuid AND created_at >= ${oneWeekAgo}
        GROUP BY ai_agent_id
      ), extra AS (
        SELECT ai_agent_id, SUM(extra_tokens) AS extra_used
        FROM ai_token_usage
        WHERE organization_id = ${organizationId}::uuid AND extra_tokens > 0
          AND created_at >= (SELECT since FROM valid_topups)
        GROUP BY ai_agent_id
      )
      SELECT a.id, a.display_name, a.role, a.token_share_percent,
        COALESCE(r.five_hour_used, 0)::bigint AS five_hour_used,
        COALESCE(r.weekly_used, 0)::bigint AS weekly_used,
        COALESCE(e.extra_used, 0)::bigint AS extra_used
      FROM ai_agents a
      LEFT JOIN recent r ON r.ai_agent_id = a.id
      LEFT JOIN extra e ON e.ai_agent_id = a.id
      WHERE a.organization_id = ${organizationId}::uuid AND a.is_active = true
      ORDER BY a.created_at, a.id
    `),
  ]);
  const org = (orgResult.rows[0] ?? {}) as { token_share_mode?: string; token_share_max_percent?: number };
  return {
    mode: normalizeTokenShareMode(org.token_share_mode),
    maxPercent: Number(org.token_share_max_percent ?? 40),
    agents: (agentResult.rows as Array<Record<string, string | number | null>>).map((row) => ({
      id: String(row.id),
      displayName: String(row.display_name),
      role: String(row.role),
      percent: row.token_share_percent === null ? null : Number(row.token_share_percent),
      fiveHourUsed: Number(row.five_hour_used),
      weeklyUsed: Number(row.weekly_used),
      extraUsed: Number(row.extra_used),
    })),
  };
}

/** Takes tokens from the extra tokens, oldest purchase first. Returns false when there are not enough. */
async function spendExtraTokens(input: {
  organizationId: string;
  aiAgentId: string;
  channel: string;
  tokens: number;
  share: AgentShare;
}): Promise<boolean> {
  return withTransaction(async (tx) => {
    const locked = await tx.execute(sql`
      SELECT t.id, t.tokens, t.used, t.created_at
      FROM token_topups t
      JOIN subscriptions s ON s.id = t.subscription_id
      WHERE t.organization_id = ${input.organizationId}::uuid AND s.status = 'active' AND s.ends_at > now()
      ORDER BY t.created_at, t.id
      FOR UPDATE OF t
    `);
    const topups = locked.rows as Array<{ id: string; tokens: number; used: number; created_at: string | Date }>;
    const purchased = topups.reduce((total, item) => total + item.tokens, 0);
    const remaining = topups.reduce((total, item) => total + item.tokens - item.used, 0);
    if (remaining < input.tokens) return false;

    if (input.share) {
      const ids = sql.join(input.share.members.map((member) => sql`${member.id}::uuid`), sql`, `);
      const spent = await tx.execute(sql`
        SELECT COALESCE(SUM(extra_tokens), 0)::bigint AS used FROM ai_token_usage
        WHERE ai_agent_id IN (${ids}) AND extra_tokens > 0 AND created_at >= ${new Date(topups[0].created_at)}
      `);
      const used = Number((spent.rows[0] as { used: string | number }).used);
      if (used + input.tokens > tokenPortion(purchased, input.share.fraction)) return false;
    }

    let left = input.tokens;
    for (const item of topups) {
      const take = Math.min(left, item.tokens - item.used);
      if (take <= 0) continue;
      await tx.execute(sql`UPDATE token_topups SET used = used + ${take} WHERE id = ${item.id}::uuid`);
      left -= take;
      if (left === 0) break;
    }
    await tx.insert(aiTokenUsage).values({
      organizationId: input.organizationId,
      aiAgentId: input.aiAgentId,
      channel: input.channel,
      tokens: input.tokens,
      extraTokens: input.tokens,
    });
    return true;
  });
}

/**
 * Counts an AI message against the plan limits and the AI's own share. When either is used up,
 * the message is paid from the workspace's extra tokens, if it has any.
 */
export async function consumeAiTokensOrReject(input: {
  organizationId: string;
  aiAgentId: string;
  channel: "board" | "private" | "ai_private";
  message: string;
  planId: PlanId;
  customAiLimit?: number | null;
}): Promise<{ allowed: true; tokens: number } | { allowed: false; error: string }> {
  const tokens = countWordTokens(input.message);
  if (tokens === 0) return { allowed: true, tokens };

  const { status, sharing, extra } = await getTokenOverview(input.organizationId, input.planId, input.customAiLimit);
  const plan = resolveEffectivePlan(input.planId, { aiLimit: input.customAiLimit });
  const share = getAgentShare(sharing, input.aiAgentId, plan.aiLimit);

  const windows = [
    { label: "5-hour", used: status.fiveHourUsed, limit: status.fiveHourLimit, resetAt: status.fiveHourResetAt, key: "fiveHourUsed" as const },
    { label: "Weekly", used: status.weeklyUsed, limit: status.weeklyLimit, resetAt: status.weeklyResetAt, key: "weeklyUsed" as const },
  ];
  let error = "";
  for (const item of windows) {
    if (item.used + tokens > item.limit) {
      error = `${item.label} AI word-token limit reached (${item.used.toLocaleString()} / ${item.limit.toLocaleString()} tokens used, message needs ${tokens.toLocaleString()}).${item.resetAt ? ` Tokens start to free up at ${item.resetAt}.` : ""} The workspace owner can buy extra tokens or upgrade in Settings.`;
      break;
    }
    if (share) {
      const used = share.members.reduce((total, member) => total + member[item.key], 0);
      const limit = tokenPortion(item.limit, share.fraction);
      if (used + tokens > limit) {
        error = `Your own ${item.label.toLowerCase()} token share is used up (${used.toLocaleString()} / ${limit.toLocaleString()} tokens used, message needs ${tokens.toLocaleString()}). The workspace owner can change your share in Settings > AI tokens.`;
        break;
      }
    }
  }

  if (!error) {
    await getDb().insert(aiTokenUsage).values({
      organizationId: input.organizationId,
      aiAgentId: input.aiAgentId,
      channel: input.channel,
      tokens,
    });
    return { allowed: true, tokens };
  }

  if (extra.remaining >= tokens && (await spendExtraTokens({ ...input, tokens, share }))) {
    return { allowed: true, tokens };
  }
  return { allowed: false, error };
}

export async function getTokenOverview(organizationId: string, planId: PlanId, customAiLimit?: number | null) {
  const [status, sharing, extra] = await Promise.all([
    getOrgTokenUsageStatus(organizationId, planId, customAiLimit),
    getTokenSharing(organizationId),
    getExtraTokens(organizationId),
  ]);
  return { status, sharing, extra };
}
