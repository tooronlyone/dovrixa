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
  await sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS custom_ai_limit integer`;
  await sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS custom_people_limit integer`;
  await sql`ALTER TABLE payment_requests ADD COLUMN IF NOT EXISTS custom_ai_limit integer`;
  await sql`ALTER TABLE payment_requests ADD COLUMN IF NOT EXISTS custom_people_limit integer`;
  await sql`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS custom_ai_limit integer`;
  await sql`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS custom_people_limit integer`;
  console.log("Custom agency columns ensured on organizations, payment_requests, subscriptions.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
