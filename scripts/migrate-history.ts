import { neon } from '@neondatabase/serverless';
process.loadEnvFile('.env.local');
const sql=neon(process.env.DATABASE_URL!);
await sql`CREATE INDEX IF NOT EXISTS messages_history_cursor_idx ON messages(created_at,id)`;
await sql`CREATE INDEX IF NOT EXISTS messages_change_cursor_idx ON messages(updated_at,id)`;
console.log('Message history and change cursor indexes ready.');
