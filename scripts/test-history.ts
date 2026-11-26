import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { neon } from '@neondatabase/serverless';
import { historyPageSize, compareMessages } from '../lib/chat-history';
assert.equal(historyPageSize(),25);
assert.equal(historyPageSize({effectiveType:'3g',downlink:.5},100),25);
assert.equal(historyPageSize({effectiveType:'4g',downlink:10}),50);
assert.equal(historyPageSize({effectiveType:'4g',downlink:10,saveData:true}),25);
assert.equal(historyPageSize(undefined,500),50);
assert.equal(historyPageSize({effectiveType:'4g',downlink:10},6000),25);
assert.ok(compareMessages({id:'z',createdAt:'2026-11-03T00:00:00.123001Z'},{id:'a',createdAt:'2026-11-03T00:00:00.123002Z'})<0);
const config=JSON.parse(await readFile('.tooling/feature-test.json','utf8'));
const sql=neon(config.url); const base='http://127.0.0.1:4173';
await sql`INSERT INTO messages(sender_id,receiver_id,content,created_at) SELECT ${config.users[0]},${config.users[1]},'History test '||n,date_trunc('second',now())-interval '1 day'+(n/3)*interval '1 microsecond' FROM generate_series(1,135) n`;
const expected=await sql`SELECT id,created_at AS "createdAt" FROM messages ORDER BY created_at,id`;
async function page(params:Record<string,string>={}) {
  const response=await fetch(`${base}/api/messages?${new URLSearchParams({passive:'1',...params})}`,{headers:{Cookie:`dhag_session=${config.tokens[0]}`}});
  assert.equal(response.status,200,await response.clone().text()); return response.json();
}
const first=await page(); assert.equal(first.messages.length,25); assert.equal(first.hasMore,true);
assert.deepEqual(first.messages.map((m:{id:string})=>m.id),expected.slice(-25).map(m=>m.id));
const fast=await page({limit:'50'}); assert.equal(fast.messages.length,50);
assert.equal((await page({limit:'9999'})).messages.length,25);
let current=first; let ids=first.messages.map((m:{id:string})=>m.id); let pages=1;
while(current.hasMore) { current=await page({before:current.beforeCursor,limit:'25'}); assert.ok(current.messages.length<=25);ids=[...current.messages.map((m:{id:string})=>m.id),...ids];pages++;assert.ok(pages<10); }
assert.deepEqual(ids,expected.map(m=>m.id));assert.equal(new Set(ids).size,135);
await sql`UPDATE messages SET content='An unloaded old message was edited',updated_at=now() WHERE id=${expected[0].id}`;
const added=await sql`INSERT INTO messages(sender_id,receiver_id,content) SELECT ${config.users[1]},${config.users[0]},'New batch '||n FROM generate_series(1,70) n RETURNING id`;
const seen=new Set<string>(); let cursor:{time:string;id:string}|null=null;
for(let attempt=0;attempt<10;attempt++) {
  const response=await page({since:first.syncAt,from:first.beforeCursor,limit:'25',...(cursor?{afterTime:cursor.time,afterId:cursor.id}:{})});
  assert.ok(response.messages.length<=25); response.messages.forEach((m:{id:string})=>seen.add(m.id));
  cursor=response.nextChanges;if(!cursor)break;assert.ok(attempt<9);
}
assert.ok(!seen.has(expected[0].id),'Unloaded history must not be pulled in by an edit');
added.forEach(m=>assert.ok(seen.has(m.id),'Sync batching must not skip incoming messages'));
assert.equal((await fetch(base+'/api/messages?before=bad',{headers:{Cookie:`dhag_session=${config.tokens[0]}`}})).status,400);
console.log('Adaptive 25/50 sizing, microsecond ordering, 135-message history without gaps/duplicates, and 70-message incremental batching passed.');
