import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");

const sql = neon(connectionString);

console.log("Running admin user moderation & notice migration...");

await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS account_status varchar(24) NOT NULL DEFAULT 'active'`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS moderation_reason text`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS moderated_at timestamptz`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_notice text`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_notice_at timestamptz`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_notice_read_at timestamptz`;

console.log("Admin user moderation & notice migration complete!");
