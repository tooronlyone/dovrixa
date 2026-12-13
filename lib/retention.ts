import { sql } from "drizzle-orm";
import { getDb } from "./db";

/** Keeps the promise made in the Terms: visit and sign-in logs are removed after 12 months. */
export async function removeExpiredLogs(): Promise<void> {
  const db = getDb();
  await db.execute(sql`DELETE FROM visitor_requests WHERE created_at < now() - interval '12 months'`);
  await db.execute(sql`DELETE FROM visitor_sessions WHERE last_activity_at < now() - interval '12 months'`);
  await db.execute(sql`DELETE FROM visitor_profiles WHERE last_seen_at < now() - interval '12 months'`);
  await db.execute(sql`DELETE FROM visitors WHERE last_seen_at < now() - interval '12 months'`);
  await db.execute(sql`DELETE FROM audit_events WHERE created_at < now() - interval '12 months' AND event IN ('login', 'login_failed', 'bridge_login', 'admin_login', 'admin_login_failed')`);
  await db.execute(sql`DELETE FROM sessions WHERE expires_at < now()`);
  await db.execute(sql`DELETE FROM email_otps WHERE created_at < now() - interval '7 days'`);
  await db.execute(sql`DELETE FROM rate_limits WHERE reset_at < now() - interval '1 day'`);
}
