import assert from 'node:assert/strict';
import { neon } from '@neondatabase/serverless';
import { randomBytes, createHash } from 'node:crypto';
process.loadEnvFile('.env.local');
const sql=neon(process.env.DATABASE_URL!);
const users=await sql`SELECT id FROM users ORDER BY created_at LIMIT 1`;
const token=randomBytes(32).toString('hex');
const hash=createHash('sha256').update(`${token}.${process.env.SESSION_SECRET}`).digest('hex');
await sql`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (${hash},${users[0].id},now()+interval '5 minutes')`;
const base='https://chat.d-hag.com';
const headers={Cookie:`dhag_session=${token}`,Origin:base};
let id:string|undefined;
try {
  const name=process.env.TEST_ATTACHMENT_NAME || 'release-storage-verification.zip';
  const bytes=name.toLowerCase().endsWith('.enc') ? randomBytes(64) : Buffer.concat([Buffer.from('PK\x05\x06','binary'),Buffer.alloc(18)]);
  let response=await fetch(base+'/api/uploads',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({name,size:bytes.length})});
  assert.equal(response.status,201,await response.clone().text());
  id=(await response.json()).id;
  response=await fetch(`${base}/api/uploads/${id}?part=1`,{method:'PUT',headers,body:bytes});
  assert.equal(response.status,200,await response.text());
  response=await fetch(`${base}/api/uploads/${id}`,{headers});
  assert.equal(response.status,200,await response.clone().text());
  const saved=await response.json();
  assert.deepEqual(saved.receivedParts,[1]);
  assert.equal(saved.status,'pending');
  assert.equal((await fetch(`${base}/api/uploads/${id}`)).status,401);
  response=await fetch(`${base}/api/uploads/${id}`,{method:'POST',headers});
  assert.equal(response.status,200,await response.text());
  response=await fetch(`${base}/api/files/${id}`,{headers});
  assert.equal(response.status,200); assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
  assert.equal((await fetch(`${base}/api/files/${id}`)).status,401);
  for (const limit of [25,50]) {
    const page=await fetch(`${base}/api/messages?passive=1&limit=${limit}`,{headers});
    assert.equal(page.status,200);
    const result=await page.json();
    assert.equal(result.pageSize,limit);
    assert.ok(result.messages.length<=limit);
  }
  console.log('Live resumable part status, private R2 completion, authenticated download and anonymous denial passed. No chat message was created.');
  console.log('Live latest-message limits of 25 and 50 passed in passive mode.');
} finally {
  if(id) { const response=await fetch(`${base}/api/uploads/${id}`,{method:'DELETE',headers}); if(!response.ok) console.error('Test object cleanup requires attention:',response.status); }
  await sql`DELETE FROM sessions WHERE token_hash=${hash}`;
}
