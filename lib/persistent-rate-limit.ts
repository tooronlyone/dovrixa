import { sql } from "drizzle-orm";
import { getDb } from "./db";
import { checkRateLimit, type RateLimitResult } from "./rate-limit";

let warnedMissingTable = false;

/**
 * Rate limit shared by every Cloudflare isolate, backed by the `rate_limits` table
 * (create it with `npm run db:ratelimits`). Use it for security-sensitive endpoints
 * (logins, OTP, password reset), where an in-memory per-isolate counter is too easy to spread out.
 * The in-memory limiter is always checked first, so a flood from one isolate never hits the database,
 * and it stays the fallback if the table is missing or the database is unreachable.
 */
export async function checkPersistentRateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const local = checkRateLimit(`p:${key}`, limit, windowMs);
  if (!local.allowed) return local;

  try {
    const safeKey = key.slice(0, 200);
    const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));
    const result = await getDb().execute(sql`
      INSERT INTO rate_limits (key, count, reset_at)
      VALUES (${safeKey}, 1, now() + make_interval(secs => ${windowSeconds}))
      ON CONFLICT (key) DO UPDATE SET
        count = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.count + 1 END,
        reset_at = CASE WHEN rate_limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
      RETURNING count, reset_at
    `);
    const row = result.rows[0] as { count: number | string; reset_at: string | Date } | undefined;
    if (!row) return local;
    const count = Number(row.count);
    const resetAtMs = new Date(row.reset_at).getTime();
    const retryAfterSec = Math.max(1, Math.ceil((resetAtMs - Date.now()) / 1000));
    if (count > limit) return { allowed: false, remaining: 0, retryAfterSec };
    return { allowed: true, remaining: Math.max(0, limit - count), retryAfterSec };
  } catch (error) {
    if (!warnedMissingTable) {
      warnedMissingTable = true;
      console.error("[rate-limit] persistent limiter unavailable, using in-memory fallback:", error instanceof Error ? error.message : error);
    }
    return local;
  }
}
