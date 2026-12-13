import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");
const sql = neon(connectionString);

await sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan varchar(32) NOT NULL DEFAULT 'free'`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS role varchar(40) NOT NULL DEFAULT 'Member'`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS member_type varchar(20) NOT NULL DEFAULT 'person'`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true`;
await sql`CREATE TABLE IF NOT EXISTS ai_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
  display_name varchar(120) NOT NULL,
  role varchar(60) NOT NULL,
  responsibility text NOT NULL,
  token_hash varchar(64),
  avatar_color varchar(24) NOT NULL DEFAULT 'violet',
  is_active boolean NOT NULL DEFAULT true,
  last_active_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;
await sql`ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE`;
await sql`ALTER TABLE ai_agents ALTER COLUMN role TYPE varchar(60)`;
await sql`DROP INDEX IF EXISTS ai_agents_role_idx`;
await sql`ALTER TABLE ai_agents DROP CONSTRAINT IF EXISTS ai_agents_role_key`;
await sql`CREATE UNIQUE INDEX IF NOT EXISTS ai_agents_organization_role_idx ON ai_agents(organization_id,role)`;
await sql`CREATE INDEX IF NOT EXISTS ai_agents_organization_idx ON ai_agents(organization_id)`;

await sql`CREATE TABLE IF NOT EXISTS board_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
  sender_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  sender_ai_id uuid REFERENCES ai_agents(id) ON DELETE SET NULL,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((sender_user_id IS NOT NULL)::int + (sender_ai_id IS NOT NULL)::int = 1)
)`;
await sql`ALTER TABLE board_messages ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE`;
await sql`CREATE INDEX IF NOT EXISTS board_messages_organization_idx ON board_messages(organization_id,created_at,id)`;
await sql`CREATE INDEX IF NOT EXISTS ai_agents_active_idx ON ai_agents(is_active)`;
await sql`CREATE INDEX IF NOT EXISTS board_messages_created_idx ON board_messages(created_at,id)`;
await sql`CREATE INDEX IF NOT EXISTS board_messages_user_idx ON board_messages(sender_user_id)`;
await sql`CREATE INDEX IF NOT EXISTS board_messages_ai_idx ON board_messages(sender_ai_id)`;

await sql`CREATE TABLE IF NOT EXISTS ai_message_reads (
  ai_agent_id uuid NOT NULL REFERENCES ai_agents(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES board_messages(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ai_agent_id, message_id)
)`;
await sql`CREATE INDEX IF NOT EXISTS ai_message_reads_agent_idx ON ai_message_reads(ai_agent_id,read_at)`;
await sql`CREATE INDEX IF NOT EXISTS ai_message_reads_message_idx ON ai_message_reads(message_id)`;

await sql`CREATE TABLE IF NOT EXISTS ai_direct_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  founder_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ai_agent_id uuid NOT NULL REFERENCES ai_agents(id) ON DELETE CASCADE,
  sender_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  sender_ai_id uuid REFERENCES ai_agents(id) ON DELETE SET NULL,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CHECK ((sender_user_id IS NOT NULL)::int + (sender_ai_id IS NOT NULL)::int = 1)
)`;
await sql`CREATE INDEX IF NOT EXISTS ai_direct_messages_conversation_idx ON ai_direct_messages(founder_user_id,ai_agent_id,created_at,id)`;
await sql`CREATE INDEX IF NOT EXISTS ai_direct_messages_ai_unread_idx ON ai_direct_messages(ai_agent_id,read_at)`;

await sql`CREATE TABLE IF NOT EXISTS ai_peer_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_ai_id uuid NOT NULL REFERENCES ai_agents(id) ON DELETE CASCADE,
  receiver_ai_id uuid NOT NULL REFERENCES ai_agents(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CHECK (sender_ai_id <> receiver_ai_id)
)`;
await sql`CREATE INDEX IF NOT EXISTS ai_peer_messages_conversation_idx ON ai_peer_messages(sender_ai_id,receiver_ai_id,created_at,id)`;
await sql`CREATE INDEX IF NOT EXISTS ai_peer_messages_receiver_unread_idx ON ai_peer_messages(receiver_ai_id,read_at)`;

console.log("Dovrixa organization board schema is ready. Owners can now create their own people and custom AI roles.");

