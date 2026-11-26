import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { neon } from '@neondatabase/serverless';
const config=JSON.parse(await readFile('.tooling/feature-test.json','utf8'));
const sql=neon(config.url);
const base=process.env.TEST_BASE_URL || 'http://127.0.0.1:4173';
const max=500*1024*1024, partSize=8*1024*1024;
async function request(path:string, method='GET', body?:unknown, actor=0, expected=200) {
  const response=await fetch(base+path,{method,headers:{Cookie:`dhag_session=${config.tokens[actor]}`,'Content-Type':'application/json',Origin:base},body:body===undefined?undefined:JSON.stringify(body)});
  if (response.status !== expected) assert.fail(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response;
}
assert.equal((await fetch(base+'/api/uploads',{method:'POST',body:'{}'})).status,401);
assert.equal((await fetch(base+'/api/uploads',{method:'POST',headers:{Origin:'https://evil.example'},body:'{}'})).status,403);
await request('/api/uploads','POST',{name:'too-large.zip',size:max+1},0,400);
await request('/api/uploads','POST',{name:'run.exe',size:4},0,400);
await request('/api/uploads','POST',{name:'../file.txt',size:4},0,400);
await request('/api/uploads','POST',{name:'empty.txt',size:0},0,400);
console.log('Authorization, origin, unsafe extensions and size boundaries passed.');
if (!process.env.TEST_SKIP_TRANSFER) {
const existing=process.env.TEST_RESUME ? (await sql`SELECT id,message_id FROM chat_uploads WHERE name='boundary-500mb.txt' AND status='sent' ORDER BY created_at DESC LIMIT 1`)[0] : null;
const upload=existing || await (await request('/api/uploads','POST',{name:'boundary-500mb.txt',size:max},0,201)).json();
if (!existing) {
await request(`/api/uploads/${upload.id}`,'POST',undefined,0,400);
await request(`/api/uploads/${upload.id}`,'DELETE',undefined,1,404);
await request(`/api/files/${upload.id}`,'GET',undefined,1,404);
const bytes=Buffer.alloc(partSize,97);
for(let offset=0,part=1;offset<max;offset+=partSize,part++) {
  const body=bytes.subarray(0,Math.min(partSize,max-offset));
  const response=await fetch(`${base}/api/uploads/${upload.id}?part=${part}`,{method:'PUT',headers:{Cookie:`dhag_session=${config.tokens[0]}`,Origin:base},body});
  assert.equal(response.status,200,await response.text());
  if(part%16===0) console.log(`500 MB test upload: ${Math.round((offset+body.length)/max*100)}%`);
}
const payload=await (await request(`/api/uploads/${upload.id}`,'POST')).json();
assert.equal(payload.size,max);
const repeated=await (await request(`/api/uploads/${upload.id}`,'POST')).json(); assert.equal(repeated.fileId,payload.fileId);
const sent=await (await request('/api/messages','POST',{kind:'file',content:JSON.stringify(payload)},0,201)).json();
upload.message_id=sent.message.id;
}
const payload={fileId:upload.id};
const file=await request(`/api/files/${payload.fileId}`,'GET',undefined,1);
if (file.headers.has('content-length')) assert.equal(Number(file.headers.get('content-length')),max);
let received=0; const reader=file.body!.getReader();
while(true) {const {value,done}=await reader.read();if(done)break;received+=value.length;assert.equal(value[0],97);assert.equal(value[value.length-1],97);}
assert.equal(received,max);
assert.equal((await fetch(`${base}/api/files/${payload.fileId}`)).status,401);
const range=await fetch(`${base}/api/files/${payload.fileId}`,{headers:{Cookie:`dhag_session=${config.tokens[1]}`,Range:'bytes=500-999'}});
assert.equal(range.status,206); assert.equal((await range.arrayBuffer()).byteLength,500);
await request(`/api/uploads/${upload.id}`,'DELETE',undefined,0,404);
const stored=await sql`SELECT length(content) AS length FROM messages WHERE id=${upload.message_id}`;
assert.ok(Number(stored[0].length)<1000);
console.log('Exactly 500 MB uploaded, finalized, sent and downloaded by recipient; range downloads and private access passed. Database holds only metadata.');
}
const message=await (await request('/api/messages','POST',{kind:'text',content:'Feature test original'},0,201)).json();
await request(`/api/messages/${message.message.id}`,'PATCH',{content:'Feature test edited'},1,404);
await request(`/api/messages/${message.message.id}`,'PATCH',{content:'Feature test edited'});
await request(`/api/messages/${message.message.id}/reactions`,'POST',{emoji:'👨‍👩‍👧‍👦',action:'set'},1);
await request(`/api/messages/${message.message.id}/reactions`,'POST',{emoji:'👨‍👩‍👧‍👦',action:'set'},1);
await request(`/api/messages/${message.message.id}/reactions`,'POST',{emoji:'<script>'},1,400);
const reaction=await sql`SELECT emoji FROM message_reactions WHERE message_id=${message.message.id}`;
assert.equal(reaction.length,1);assert.equal(reaction[0].emoji,'👨‍👩‍👧‍👦');
const edited=await sql`SELECT content,edited_at FROM messages WHERE id=${message.message.id}`;
assert.equal(edited[0].content,'Feature test edited');assert.ok(edited[0].edited_at);
const cursor=new Date().toISOString();
await request('/api/messages');
await request('/api/messages','GET',undefined,1);
const synced=await (await request(`/api/messages?since=${encodeURIComponent(cursor)}`)).json();
assert.ok(synced.messages.find((m: {id:string; readAt:string|null})=>m.id===message.message.id)?.readAt,'Read receipt must reach sender through incremental sync');
const damaged=await (await request('/api/uploads','POST',{name:'broken.zip',size:4},0,201)).json();
const bad=await fetch(`${base}/api/uploads/${damaged.id}?part=1`,{method:'PUT',headers:{Cookie:`dhag_session=${config.tokens[0]}`,Origin:base},body:'oops'});
assert.equal(bad.status,400);
await request(`/api/uploads/${damaged.id}`,'DELETE');
await request('/api/profile','PATCH',{displayName:'Feature Test One',avatarUrl:'data:image/svg+xml;base64,PHN2Zz4='},0,400);
console.log('Edit ownership, incremental read receipts, emoji validation, idempotent quick reaction, profile validation and damaged archive rejection passed.');
// Seed enough rows to test opening at the bottom without touching the real inbox.
await sql`INSERT INTO messages(sender_id,receiver_id,content) SELECT ${config.users[0]},${config.users[1]},'Scroll test message '||n FROM generate_series(1,70) n`;
console.log('Feature API integration checks passed.');
