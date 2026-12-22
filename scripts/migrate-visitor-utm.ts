import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");

const sql = neon(connectionString);

console.log("Running visitor UTM & traffic source migration...");

await sql`ALTER TABLE visitors ADD COLUMN IF NOT EXISTS last_referrer text`;
await sql`ALTER TABLE visitors ADD COLUMN IF NOT EXISTS last_query_string text`;
await sql`ALTER TABLE visitors ADD COLUMN IF NOT EXISTS last_utm_source varchar(120)`;
await sql`ALTER TABLE visitors ADD COLUMN IF NOT EXISTS last_utm_medium varchar(120)`;
await sql`ALTER TABLE visitors ADD COLUMN IF NOT EXISTS last_utm_campaign varchar(160)`;
await sql`ALTER TABLE visitors ADD COLUMN IF NOT EXISTS is_bot boolean NOT NULL DEFAULT false`;

await sql`ALTER TABLE visitor_profiles ADD COLUMN IF NOT EXISTS first_utm_source varchar(120)`;
await sql`ALTER TABLE visitor_profiles ADD COLUMN IF NOT EXISTS first_utm_medium varchar(120)`;
await sql`ALTER TABLE visitor_profiles ADD COLUMN IF NOT EXISTS first_utm_campaign varchar(160)`;
await sql`ALTER TABLE visitor_profiles ADD COLUMN IF NOT EXISTS last_utm_source varchar(120)`;
await sql`ALTER TABLE visitor_profiles ADD COLUMN IF NOT EXISTS last_utm_medium varchar(120)`;
await sql`ALTER TABLE visitor_profiles ADD COLUMN IF NOT EXISTS last_utm_campaign varchar(160)`;
await sql`ALTER TABLE visitor_profiles ADD COLUMN IF NOT EXISTS last_query_string text`;

await sql`ALTER TABLE visitor_sessions ADD COLUMN IF NOT EXISTS query_string text`;
await sql`ALTER TABLE visitor_sessions ADD COLUMN IF NOT EXISTS utm_source varchar(120)`;
await sql`ALTER TABLE visitor_sessions ADD COLUMN IF NOT EXISTS utm_medium varchar(120)`;
await sql`ALTER TABLE visitor_sessions ADD COLUMN IF NOT EXISTS utm_campaign varchar(160)`;

await sql`ALTER TABLE visitor_requests ADD COLUMN IF NOT EXISTS query_string text`;
await sql`ALTER TABLE visitor_requests ADD COLUMN IF NOT EXISTS utm_source varchar(120)`;
await sql`ALTER TABLE visitor_requests ADD COLUMN IF NOT EXISTS utm_medium varchar(120)`;
await sql`ALTER TABLE visitor_requests ADD COLUMN IF NOT EXISTS utm_campaign varchar(160)`;
await sql`ALTER TABLE visitor_requests ADD COLUMN IF NOT EXISTS is_bot boolean NOT NULL DEFAULT false`;

console.log("Visitor UTM migration complete!");
