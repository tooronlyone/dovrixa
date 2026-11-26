import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");
const sql = neon(connectionString);

await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS role varchar(40) NOT NULL DEFAULT 'Member'`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS member_type varchar(20) NOT NULL DEFAULT 'person'`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true`;
await sql`UPDATE users SET role='Founder', is_admin=true WHERE lower(email) IN ('hassan@d-hag.com','mansoor@d-hag.com')`;
await sql`UPDATE users SET display_name='Hassan Azhar' WHERE lower(email)='hassan@d-hag.com'`;
await sql`UPDATE users SET display_name='Mansoor Javeed' WHERE lower(email)='mansoor@d-hag.com'`;

await sql`CREATE TABLE IF NOT EXISTS ai_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name varchar(120) NOT NULL,
  role varchar(40) NOT NULL UNIQUE,
  responsibility text NOT NULL,
  token_hash varchar(64),
  avatar_color varchar(24) NOT NULL DEFAULT 'violet',
  is_active boolean NOT NULL DEFAULT true,
  last_active_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

await sql`CREATE TABLE IF NOT EXISTS board_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  sender_ai_id uuid REFERENCES ai_agents(id) ON DELETE SET NULL,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((sender_user_id IS NOT NULL)::int + (sender_ai_id IS NOT NULL)::int = 1)
)`;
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

const agents = [
  ["Apex", "CEO", "Overall leadership, executive coordination aur final recommendations", "gold"],
  ["Atlas", "CSO", "Business planning, decisions aur expansion", "violet"],
  ["Orbit", "COO", "Daily tasks, management aur execution", "amber"],
  ["Nova", "CTO", "Coding, software architecture aur infrastructure", "blue"],
  ["Echo", "CMO", "Branding, advertising aur customer acquisition", "pink"],
  ["Ledger", "CFO", "Budget, revenue aur financial analysis", "emerald"],
  ["Pixel", "CPO", "Product planning, features aur UI/UX", "orange"],
  ["Neuron", "CAIO", "AI models, training aur research", "cyan"],
  ["Scale", "CRO", "Sales, market research aur revenue growth", "rose"],
] as const;

for (const [name, role, responsibility, color] of agents) {
  await sql`INSERT INTO ai_agents (display_name,role,responsibility,avatar_color)
    VALUES (${name},${role},${responsibility},${color})
    ON CONFLICT (role) DO UPDATE SET responsibility=excluded.responsibility`;
}

console.log("Boardroom schema is ready with 2 founders and 9 AI executive seats.");

