import { neon } from '@neondatabase/serverless';
import { randomBytes, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
process.loadEnvFile('.env.local');
const admin = neon(process.env.DATABASE_URL!);
const database = `chatbox_test_${Date.now()}`;
await admin.query(`CREATE DATABASE ${database}`);
const url = new URL(process.env.DATABASE_URL!); url.pathname = `/${database}`;
const sql = neon(url.toString());
const init = await readFile('scripts/init-db.ts','utf8');
const migration = await readFile('scripts/migrate-features.ts','utf8');
const historyMigration = await readFile('scripts/migrate-history.ts','utf8');
for (const source of [init,migration,historyMigration]) {
  for (const match of source.matchAll(/await sql`((?:CREATE|ALTER)[\s\S]*?)`;/g)) await sql.query(match[1]);
}
const users = await sql`INSERT INTO users(display_name,email,password_hash) VALUES ('Feature Test One','test-one@example.invalid','disabled'),('Feature Test Two','test-two@example.invalid','disabled') RETURNING id`;
const secret = randomBytes(32).toString('hex');
const tokens = [randomBytes(32).toString('hex'),randomBytes(32).toString('hex')];
for (let i=0;i<2;i++) await sql`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (${createHash('sha256').update(`${tokens[i]}.${secret}`).digest('hex')},${users[i].id},now()+interval '2 hours')`;
await mkdir('.tooling', { recursive:true });
await writeFile('.tooling/feature-test.json',JSON.stringify({database,url:url.toString(),tokens,users:users.map(u=>u.id)}));
await writeFile('dist/server/.dev.vars',`DATABASE_URL=${JSON.stringify(url.toString())}\nSESSION_SECRET=${JSON.stringify(secret)}\n`);
console.log('Isolated feature test database and temporary sessions ready. Production chats are not used.');
