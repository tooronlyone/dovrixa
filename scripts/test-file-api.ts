import assert from 'node:assert/strict';
import { neon } from '@neondatabase/serverless';
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:4173';
const db = neon(process.env.DATABASE_URL!);
const ids: string[] = [];
const cookies: string[] = [];
async function login(email: string) {
  const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: process.env.TEST_PASSWORD || 'ChatBox@123' }) });
  assert.equal(response.status, 200, 'Test account login');
  const cookie = response.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  cookies.push(cookie);
  return cookie;
}
try {
  const sender = await login('hassan@d-hag.com');
  const receiver = await login('Mansoor@d-hag.com');
  const bytes = Buffer.concat([Buffer.from('PK\x05\x06', 'binary'), Buffer.alloc(18)]);
  const file = { name: 'compatibility-test.zip', mime: 'application/zip', size: bytes.length, data: `data:application/zip;base64,${bytes.toString('base64')}` };
  const send = (payload: unknown, cookie = sender, origin = new URL(base).origin) => fetch(`${base}/api/messages`, { method: 'POST', headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'file', content: JSON.stringify(payload) }) });
  assert.equal((await send(file, '')).status, 401);
  assert.equal((await send(file, sender, 'https://untrusted.example')).status, 403);
  assert.equal((await send({ ...file, name: 'run.exe' })).status, 400);
  assert.equal((await send({ ...file, size: 1 })).status, 400);
  const posted = await send(file);
  assert.equal(posted.status, 201);
  const { message } = await posted.json();
  ids.push(message.id);
  const received = await fetch(`${base}/api/messages?passive=1`, { headers: { Cookie: receiver } });
  assert.equal(received.status, 200);
  const found = (await received.json()).messages.find((m: { id: string }) => m.id === message.id);
  assert.ok(found, 'Other account receives ZIP');
  assert.deepEqual(JSON.parse(found.content), file, 'Attachment bytes and filename survive roundtrip');
  console.log('File API passed: authentication, origin protection, blocked executable, size mismatch, ZIP send/receive byte equality');
} finally {
  for (const id of ids) await db`DELETE FROM messages WHERE id = ${id} AND content LIKE '%compatibility-test.zip%'`;
  for (const cookie of cookies) await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookie } });
  console.log(`Removed only ${ids.length} temporary test message(s)`);
}
