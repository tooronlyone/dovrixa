import { neon } from "@neondatabase/serverless";
import * as fs from "fs";
import * as path from "path";

function loadEnvLocal() {
  if (process.env.DATABASE_URL) return;
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
    }
  }
}

loadEnvLocal();

const sql = neon(process.env.DATABASE_URL!);

async function main() {
  await sql`
    CREATE TABLE IF NOT EXISTS ai_token_usage (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      ai_agent_id uuid NOT NULL REFERENCES ai_agents(id) ON DELETE CASCADE,
      channel varchar(24) NOT NULL,
      tokens integer NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS ai_token_usage_org_created_idx ON ai_token_usage (organization_id, created_at)`;
  await sql`CREATE INDEX IF NOT EXISTS ai_token_usage_agent_created_idx ON ai_token_usage (ai_agent_id, created_at)`;
  console.log("ai_token_usage table and indexes created.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
