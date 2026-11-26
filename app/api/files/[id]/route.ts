import { sql } from 'drizzle-orm';
import { getCurrentUserId } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { fileBucket } from '@/lib/storage';
import { validId } from '@/lib/request';
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUserId();
  if (!user) return new Response('Unauthorized', { status: 401 });
  const { id } = await params;
  if (!validId(id)) return new Response('Not found', { status: 404 });
  const result = await getDb().execute(sql`SELECT u.name,u.mime,u.size FROM chat_uploads u
    LEFT JOIN messages m ON m.id=u.message_id WHERE u.id=${id} AND u.status IN ('complete','sent')
    AND (u.owner_id=${user} OR m.receiver_id=${user} OR m.sender_id=${user})`);
  const file = result.rows[0];
  if (!file) return new Response('Not found', { status: 404 });
  const size = Number(file.size);
  const range = request.headers.get('range');
  let offset = 0, length = size;
  if (range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range);
    if (!match) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    offset = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), size-1) : size-1;
    if (offset > end || offset >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    length = end-offset+1;
  }
  const object = await (await fileBucket()).get(id, range ? { range: { offset, length } } : undefined);
  if (!object) return new Response('Not found', { status: 404 });
  const inline = String(file.mime).startsWith('image/') && !new URL(request.url).searchParams.has('download');
  const headers = new Headers({
    'Content-Type': inline ? String(file.mime) : 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="attachment"; filename*=UTF-8''${encodeURIComponent(String(file.name))}`,
    'Content-Length': String(length), 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  if (range) headers.set('Content-Range', `bytes ${offset}-${offset+length-1}/${size}`);
  return new Response(object.body, { status: range ? 206 : 200, headers });
}
