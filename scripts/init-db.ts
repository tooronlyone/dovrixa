import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is missing. Add it to .env.local or your environment.");
  }

  const sql = neon(connectionString);
await sql`CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(140) NOT NULL,
  slug varchar(160) NOT NULL UNIQUE,
  plan varchar(32) NOT NULL DEFAULT 'free',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;
await sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan varchar(32) NOT NULL DEFAULT 'free'`;

await sql`CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
  display_name varchar(120) NOT NULL,
  email varchar(180) NOT NULL UNIQUE,
  phone varchar(24) UNIQUE,
  password_hash text NOT NULL,
  auth_provider varchar(24) NOT NULL DEFAULT 'password',
  avatar_color varchar(24) NOT NULL DEFAULT 'green',
  last_active_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at timestamptz`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS phone varchar(24)`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider varchar(24) NOT NULL DEFAULT 'password'`;
await sql`CREATE UNIQUE INDEX IF NOT EXISTS users_phone_idx ON users(phone) WHERE phone IS NOT NULL`;
await sql`CREATE INDEX IF NOT EXISTS users_organization_idx ON users(organization_id)`;

await sql`CREATE TABLE IF NOT EXISTS sessions (
  token_hash varchar(64) PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
)`;

await sql`CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receiver_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind varchar(20) NOT NULL DEFAULT 'text',
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
)`;

await sql`ALTER TABLE messages ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()`;

await sql`CREATE TABLE IF NOT EXISTS message_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji varchar(16) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
)`;

await sql`CREATE TABLE IF NOT EXISTS rate_limits (
  key VARCHAR(200) PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at TIMESTAMPTZ NOT NULL
)`;

await sql`CREATE TABLE IF NOT EXISTS ai_role_playbooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role VARCHAR(60) NOT NULL UNIQUE,
  title VARCHAR(120) NOT NULL,
  reports_to VARCHAR(60) NOT NULL,
  direct_reports TEXT NOT NULL DEFAULT '[]',
  mission TEXT NOT NULL,
  owns TEXT NOT NULL,
  strict_never TEXT NOT NULL,
  sop_steps TEXT NOT NULL,
  accuracy_checklist TEXT NOT NULL,
  deliverable_format TEXT NOT NULL,
  collaboration_matrix TEXT NOT NULL,
  kpis TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;

await sql`CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id)`;
await sql`CREATE INDEX IF NOT EXISTS messages_sender_idx ON messages(sender_id)`;
await sql`CREATE INDEX IF NOT EXISTS messages_receiver_idx ON messages(receiver_id)`;
await sql`CREATE INDEX IF NOT EXISTS messages_created_idx ON messages(created_at)`;
await sql`CREATE UNIQUE INDEX IF NOT EXISTS message_reactions_user_message_idx ON message_reactions(message_id, user_id)`;
await sql`CREATE INDEX IF NOT EXISTS message_reactions_message_idx ON message_reactions(message_id)`;

  console.log("Dovrixa account database is ready. Create the first organization from the public signup page.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
