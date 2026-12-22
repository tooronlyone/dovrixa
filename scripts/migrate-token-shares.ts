import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");

const sql = neon(connectionString);

console.log("Running token sharing and extra tokens migration...");

// How a workspace divides its AI tokens. Existing workspaces keep one shared pool.
await sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS token_share_mode varchar(12) NOT NULL DEFAULT 'shared'`;
await sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS token_share_max_percent integer NOT NULL DEFAULT 40`;
await sql`ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS token_share_percent integer`;

// Extra tokens: bought once, usable while the subscription they were bought for is active.
await sql`ALTER TABLE payment_requests ADD COLUMN IF NOT EXISTS extra_tokens integer`;
await sql`ALTER TABLE ai_token_usage ADD COLUMN IF NOT EXISTS extra_tokens integer NOT NULL DEFAULT 0`;
await sql`
  CREATE TABLE IF NOT EXISTS token_topups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    payment_request_id uuid UNIQUE REFERENCES payment_requests(id) ON DELETE SET NULL,
    tokens integer NOT NULL CHECK (tokens > 0),
    used integer NOT NULL DEFAULT 0 CHECK (used >= 0 AND used <= tokens),
    created_at timestamptz NOT NULL DEFAULT now()
  )
`;
await sql`CREATE INDEX IF NOT EXISTS token_topups_subscription_idx ON token_topups(subscription_id)`;
await sql`CREATE INDEX IF NOT EXISTS token_topups_org_idx ON token_topups(organization_id)`;

console.log("Token sharing and extra tokens migration complete!");
