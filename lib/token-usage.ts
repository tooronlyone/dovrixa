import { sql } from "drizzle-orm";
import { getDb } from "./db";
import { resolveEffectivePlan, type PlanId } from "./plans";
import { aiTokenUsage } from "./schema";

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
      COALESCE(SUM(CASE WHEN created_at >= ${fiveHoursAgo} THEN tokens ELSE 0 END), 0)::bigint AS five_hour_used,
      MIN(CASE WHEN created_at >= ${fiveHoursAgo} THEN created_at ELSE NULL END) AS five_hour_oldest,
      COALESCE(SUM(tokens), 0)::bigint AS weekly_used,
      MIN(created_at) AS weekly_oldest
    FROM ai_token_usage
    WHERE organization_id = ${organizationId}::uuid
      AND created_at >= ${oneWeekAgo}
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

export async function consumeAiTokensOrReject(input: {
  organizationId: string;
  aiAgentId: string;
  channel: "board" | "private" | "ai_private";
  message: string;
  planId: PlanId;
  customAiLimit?: number | null;
}): Promise<
  | { allowed: true; tokens: number; status: TokenUsageStatus }
  | { allowed: false; reason: "5-hour" | "weekly"; error: string; status: TokenUsageStatus }
> {
  const tokens = countWordTokens(input.message);
  const status = await getOrgTokenUsageStatus(input.organizationId, input.planId, input.customAiLimit);

  if (tokens > 0 && status.fiveHourUsed + tokens > status.fiveHourLimit) {
    const resetLabel = status.fiveHourResetAt ? ` Resets at ${status.fiveHourResetAt}.` : "";
    return {
      allowed: false,
      reason: "5-hour",
      error: `5-hour AI word-token limit reached (${status.fiveHourUsed.toLocaleString()} / ${status.fiveHourLimit.toLocaleString()} tokens used, message needs ${tokens.toLocaleString()}).${resetLabel} Upgrade your plan or wait for the 5-hour window to reset.`,
      status,
    };
  }

  if (tokens > 0 && status.weeklyUsed + tokens > status.weeklyLimit) {
    const resetLabel = status.weeklyResetAt ? ` Resets at ${status.weeklyResetAt}.` : "";
    return {
      allowed: false,
      reason: "weekly",
      error: `Weekly AI word-token limit reached (${status.weeklyUsed.toLocaleString()} / ${status.weeklyLimit.toLocaleString()} tokens used, message needs ${tokens.toLocaleString()}).${resetLabel} Upgrade your plan or wait for the weekly window to reset.`,
      status,
    };
  }

  if (tokens > 0) {
    await getDb().insert(aiTokenUsage).values({
      organizationId: input.organizationId,
      aiAgentId: input.aiAgentId,
      channel: input.channel,
      tokens,
    });
  }

  return {
    allowed: true,
    tokens,
    status: {
      ...status,
      fiveHourUsed: status.fiveHourUsed + tokens,
      weeklyUsed: status.weeklyUsed + tokens,
    },
  };
}
