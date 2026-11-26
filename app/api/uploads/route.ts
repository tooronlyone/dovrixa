import { sql } from 'drizzle-orm';
import { getCurrentUserId } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { attachmentMime, MAX_FILE_SIZE, UPLOAD_PART_SIZE } from '@/lib/attachments';
import { fileBucket } from '@/lib/storage';
import { readJson, sameOrigin } from '@/lib/request';
export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid origin' }, { status: 403 });
  const user = await getCurrentUserId();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  let body;
  try { body = await readJson(request); } catch { return Response.json({ error: 'Invalid request' }, { status: 400 }); }
  const mime = typeof body.name === 'string' && attachmentMime(body.name);
  if (!mime || !Number.isInteger(body.size) || body.size <= 0 || body.size > MAX_FILE_SIZE)
    return Response.json({ error: 'Choose a supported file between 1 byte and 500 MB.' }, { status: 400 });
  const db = getDb();
  const bucket = await fileBucket();
  const expired = await db.execute(sql`SELECT id,upload_id,status FROM chat_uploads WHERE owner_id=${user} AND status IN ('pending','complete') AND expires_at<now() LIMIT 4`);
  for (const item of expired.rows) {
    try {
      if (item.status === 'pending') await bucket.resumeMultipartUpload(String(item.id),String(item.upload_id)).abort();
      await bucket.delete(String(item.id));
      await db.execute(sql`DELETE FROM chat_uploads WHERE id=${item.id} AND message_id IS NULL AND status IN ('pending','complete')`);
    } catch { /* Keep the row so the next upload can retry cleanup. */ }
  }
  const count = await db.execute(sql`SELECT count(*) AS n FROM chat_uploads WHERE owner_id=${user} AND status='pending' AND expires_at>now()`);
  if (Number(count.rows[0]?.n) >= 4) return Response.json({ error: 'Too many unfinished uploads. Cancel an upload or try again later.' }, { status: 429 });
  const id = crypto.randomUUID();
  const upload = await bucket.createMultipartUpload(id);
  try {
    await db.execute(sql`INSERT INTO chat_uploads (id,owner_id,name,mime,size,upload_id,expires_at)
      VALUES (${id},${user},${body.name},${mime},${body.size},${upload.uploadId},now()+interval '7 days')`);
  } catch (error) { await bucket.resumeMultipartUpload(id, upload.uploadId).abort(); throw error; }
  return Response.json({ id, partSize: UPLOAD_PART_SIZE }, { status: 201 });
}
