import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");

const sql = neon(connectionString);

console.log("Running alerts migration (raised hands, questions, board read markers)...");

await sql`
  CREATE TABLE IF NOT EXISTS ai_signals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    ai_agent_id uuid NOT NULL REFERENCES ai_agents(id) ON DELETE CASCADE,
    kind varchar(16) NOT NULL,
    target_user_id uuid REFERENCES users(id) ON DELETE CASCADE,
    target_ai_id uuid REFERENCES ai_agents(id) ON DELETE CASCADE,
    content text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz,
    CONSTRAINT ai_signals_one_target CHECK ((target_user_id IS NULL) <> (target_ai_id IS NULL))
  )
`;
await sql`CREATE INDEX IF NOT EXISTS ai_signals_user_open_idx ON ai_signals(target_user_id, created_at) WHERE resolved_at IS NULL`;
await sql`CREATE INDEX IF NOT EXISTS ai_signals_ai_open_idx ON ai_signals(target_ai_id, created_at) WHERE resolved_at IS NULL`;
await sql`CREATE INDEX IF NOT EXISTS ai_signals_agent_idx ON ai_signals(ai_agent_id, created_at)`;

await sql`
  CREATE TABLE IF NOT EXISTS board_read_markers (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    last_read_at timestamptz NOT NULL DEFAULT now()
  )
`;

console.log("Alerts migration complete!");
