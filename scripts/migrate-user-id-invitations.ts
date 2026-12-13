import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");

const sql = neon(connectionString);

console.log("Running migration for dva_id and workspace_invitations...");

await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS dva_id varchar(32) UNIQUE`;

await sql`CREATE TABLE IF NOT EXISTS workspace_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receiver_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role varchar(60) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

await sql`CREATE INDEX IF NOT EXISTS invitations_receiver_idx ON workspace_invitations(receiver_user_id, status)`;
await sql`CREATE INDEX IF NOT EXISTS invitations_org_idx ON workspace_invitations(organization_id)`;

// Backfill dva_id for existing users
const existingUsers = await sql`SELECT id, email, dva_id FROM users WHERE dva_id IS NULL`;
console.log(`Found ${existingUsers.length} users needing unique User IDs...`);

for (const u of existingUsers) {
  let unique = false;
  let code = "";
  while (!unique) {
    const randomNum = Math.floor(100 + Math.random() * 9900); // 3-4 digits e.g. 032 -> 8973
    code = `DVA_${randomNum}`;
    const check = await sql`SELECT id FROM users WHERE dva_id = ${code}`;
    if (check.length === 0) {
      unique = true;
    }
  }
  await sql`UPDATE users SET dva_id = ${code} WHERE id = ${u.id}`;
  console.log(`Assigned User ID: ${code} to ${u.email}`);
}

console.log("User IDs & Invitations migration finished successfully!");
