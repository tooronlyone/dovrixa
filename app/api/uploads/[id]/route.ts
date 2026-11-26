import { sql } from 'drizzle-orm';
import { getCurrentUserId } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { UPLOAD_PART_SIZE, validSignature } from '@/lib/attachments';
import { fileBucket } from '@/lib/storage';
import { readBytes, sameOrigin, validId } from '@/lib/request';
type Upload = { id: string; name: string; mime: string; size: number; upload_id: string; status: string; parts: Record<string, { partNumber: number; etag: string }> };
async function owned(request: Request, id: string) {
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid origin' }, { status: 403 });
  const user = await getCurrentUserId();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (!validId(id)) return Response.json({ error: 'Invalid upload' }, { status: 400 });
  const result = await getDb().execute(sql`SELECT * FROM chat_uploads WHERE id=${id} AND owner_id=${user} AND expires_at>now() AND status IN ('pending','complete')`);
  return (result.rows[0] as unknown as Upload) || Response.json({ error: 'Upload expired or unavailable' }, { status: 404 });
}
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const upload = await owned(request, id);
  if (upload instanceof Response) return upload;
  return Response.json({
    id,
    name: upload.name,
    mime: upload.mime,
    size: Number(upload.size),
    status: upload.status,
    partSize: UPLOAD_PART_SIZE,
    receivedParts: Object.keys(upload.parts).map(Number).filter(Number.isInteger).sort((a,b) => a-b),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const upload = await owned(request, id);
  if (upload instanceof Response) return upload;
  if (upload.status !== 'pending') return Response.json({ error: 'Already completed' }, { status: 409 });
  const part = Number(new URL(request.url).searchParams.get('part'));
  const total = Math.ceil(Number(upload.size) / UPLOAD_PART_SIZE);
  if (!Number.isInteger(part) || part < 1 || part > total) return Response.json({ error: 'Invalid part' }, { status: 400 });
  const expected = Math.min(UPLOAD_PART_SIZE, Number(upload.size) - (part - 1) * UPLOAD_PART_SIZE);
  let bytes;
  try { bytes = await readBytes(request, expected); } catch { return Response.json({ error: 'Chunk too large' }, { status: 413 }); }
  if (bytes.length !== expected || (part === 1 && !validSignature(upload.name, String.fromCharCode(...bytes.slice(0, 24)))))
    return Response.json({ error: 'File is incomplete or does not match its extension' }, { status: 400 });
  const bucket = await fileBucket();
  const saved = await bucket.resumeMultipartUpload(id, upload.upload_id).uploadPart(part, bytes);
  await getDb().execute(sql`UPDATE chat_uploads SET parts=parts || ${JSON.stringify({ [part]: saved })}::jsonb,
    expires_at=now()+interval '7 days' WHERE id=${id} AND status='pending'`);
  return Response.json({ ok: true });
}
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const upload = await owned(request, id);
  if (upload instanceof Response) return upload;
  const parts = Object.values(upload.parts).sort((a,b) => a.partNumber-b.partNumber);
  if (parts.length !== Math.ceil(Number(upload.size)/UPLOAD_PART_SIZE)) return Response.json({ error: 'Some upload parts are missing' }, { status: 400 });
  const bucket = await fileBucket();
  if (upload.status !== 'complete') {
    // A retry after a lost completion response can use the existing object.
    const object = await bucket.head(id) || await bucket.resumeMultipartUpload(id, upload.upload_id).complete(parts);
    if (object.size !== Number(upload.size)) return Response.json({ error: 'File size mismatch' }, { status: 400 });
    await getDb().execute(sql`UPDATE chat_uploads SET status='complete',expires_at=now()+interval '7 days' WHERE id=${id}`);
  }
  return Response.json({ fileId: id, name: upload.name, mime: upload.mime, size: Number(upload.size), data: `/api/files/${id}` });
}
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const upload = await owned(request, id);
  if (upload instanceof Response) return upload;
  const removed = await getDb().execute(sql`DELETE FROM chat_uploads WHERE id=${id} AND message_id IS NULL AND status IN ('pending','complete') RETURNING id`);
  if (!removed.rows[0]) return Response.json({ error: 'File already sent' }, { status: 409 });
  const bucket = await fileBucket();
  if (upload.status === 'pending') await bucket.resumeMultipartUpload(id, upload.upload_id).abort();
  else await bucket.delete(id);
  return Response.json({ ok: true });
}
