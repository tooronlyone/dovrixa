import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");

const sql = neon(connectionString);

console.log("Running rate_limits migration...");

// Shared counters for login / OTP / password-reset limits across all Cloudflare isolates.
await sql`
  CREATE TABLE IF NOT EXISTS rate_limits (
    key varchar(200) PRIMARY KEY,
    count integer NOT NULL DEFAULT 0,
    reset_at timestamptz NOT NULL
  )
`;
await sql`CREATE INDEX IF NOT EXISTS rate_limits_reset_idx ON rate_limits(reset_at)`;
await sql`DELETE FROM rate_limits WHERE reset_at < now() - interval '1 day'`;

console.log("rate_limits table is ready.");
