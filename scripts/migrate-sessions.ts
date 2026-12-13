import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");

const sql = neon(connectionString);

console.log("Running session device-tracking migration...");

await sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid()`;
await sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS device_type varchar(32) NOT NULL DEFAULT 'desktop'`;
await sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS browser varchar(64)`;
await sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS os varchar(64)`;
await sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS ip_address varchar(64)`;
await sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_agent text`;
await sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_seen_at timestamptz NOT NULL DEFAULT now()`;
await sql`CREATE UNIQUE INDEX IF NOT EXISTS sessions_id_idx ON sessions(id)`;

console.log("Session device-tracking migration complete!");
