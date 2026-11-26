import { neon } from '@neondatabase/serverless';
process.loadEnvFile('.env.local');
const sql = neon(process.env.DATABASE_URL!);
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text`;
await sql`ALTER TABLE messages ADD COLUMN IF NOT EXISTS edited_at timestamptz`;
await sql`ALTER TABLE message_reactions ALTER COLUMN emoji TYPE varchar(64)`;
await sql`CREATE TABLE IF NOT EXISTS chat_uploads (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id), name varchar(180) NOT NULL,
  mime text NOT NULL, size bigint NOT NULL CHECK (size > 0 AND size <= 524288000),
  upload_id text NOT NULL, parts jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'pending',
  message_id uuid REFERENCES messages(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours'
)`;
await sql`CREATE INDEX IF NOT EXISTS chat_uploads_owner_idx ON chat_uploads(owner_id)`;
await sql`ALTER TABLE chat_uploads ALTER COLUMN expires_at SET DEFAULT now() + interval '7 days'`;
console.log('Feature migrations applied; existing chats and passwords preserved.');
