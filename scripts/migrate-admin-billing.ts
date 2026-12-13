import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");

const sql = neon(connectionString);

console.log("Running migration for visitors and payment_requests...");

await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_ip varchar(64)`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS registration_ip varchar(64)`;

await sql`CREATE TABLE IF NOT EXISTS visitors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address varchar(64) NOT NULL,
  visit_count integer NOT NULL DEFAULT 1,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  user_agent text,
  last_path varchar(255),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
)`;

await sql`CREATE INDEX IF NOT EXISTS visitors_ip_idx ON visitors(ip_address)`;
await sql`CREATE INDEX IF NOT EXISTS visitors_user_idx ON visitors(user_id)`;
await sql`CREATE INDEX IF NOT EXISTS visitors_last_seen_idx ON visitors(last_seen_at)`;

await sql`CREATE TABLE IF NOT EXISTS payment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan_id varchar(32) NOT NULL,
  amount_pkr integer NOT NULL,
  transaction_id varchar(120) NOT NULL,
  slip_url text NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'pending',
  admin_note text,
  user_ip varchar(64),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

await sql`CREATE INDEX IF NOT EXISTS payment_requests_user_idx ON payment_requests(user_id)`;
await sql`CREATE INDEX IF NOT EXISTS payment_requests_org_idx ON payment_requests(organization_id)`;
await sql`CREATE INDEX IF NOT EXISTS payment_requests_status_idx ON payment_requests(status)`;
await sql`CREATE INDEX IF NOT EXISTS payment_requests_created_idx ON payment_requests(created_at)`;

console.log("Migration completed successfully!");
