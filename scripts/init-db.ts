import { neon } from "@neondatabase/serverless";
import { hash } from "bcryptjs";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is missing. Add it to .env.local or your environment.");
  }

  const sql = neon(connectionString);
  const initialPassword = "ChatBox@123";
  const passwordHash = await hash(initialPassword, 12);

await sql`CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name varchar(120) NOT NULL,
  email varchar(180) NOT NULL UNIQUE,
  password_hash text NOT NULL,
  avatar_color varchar(24) NOT NULL DEFAULT 'green',
  last_active_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at timestamptz`;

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

await sql`CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id)`;
await sql`CREATE INDEX IF NOT EXISTS messages_sender_idx ON messages(sender_id)`;
await sql`CREATE INDEX IF NOT EXISTS messages_receiver_idx ON messages(receiver_id)`;
await sql`CREATE INDEX IF NOT EXISTS messages_created_idx ON messages(created_at)`;
await sql`CREATE UNIQUE INDEX IF NOT EXISTS message_reactions_user_message_idx ON message_reactions(message_id, user_id)`;
await sql`CREATE INDEX IF NOT EXISTS message_reactions_message_idx ON message_reactions(message_id)`;

await sql`INSERT INTO users (display_name, email, password_hash, avatar_color)
  VALUES ('Hassan Azhar', 'hassan@d-hag.com', ${passwordHash}, 'green')
  ON CONFLICT (email) DO NOTHING`;

await sql`INSERT INTO users (display_name, email, password_hash, avatar_color)
  VALUES ('Mansoor Javeed', 'mansoor@d-hag.com', ${passwordHash}, 'coral')
  ON CONFLICT (email) DO NOTHING`;

  console.log("Database is ready.");
  console.log("Profiles: hassan@d-hag.com and mansoor@d-hag.com");
  console.log(`Initial password: ${initialPassword}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
