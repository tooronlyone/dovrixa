import { sql } from 'drizzle-orm';
import { getCurrentUserId } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { readJson, sameOrigin, validId } from '@/lib/request';
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid origin' }, { status: 403 });
  const user = await getCurrentUserId();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  let body;
  try { body = await readJson(request, 32000); } catch { return Response.json({ error: 'Invalid request' }, { status: 400 }); }
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  if (!validId(id) || !content || content.length > 5000) return Response.json({ error: 'Message must be 1–5000 characters.' }, { status: 400 });
  const result = await getDb().execute(sql`UPDATE messages SET content=${content}, edited_at=now(), updated_at=now() WHERE id=${id} AND sender_id=${user} AND kind='text' RETURNING id`);
  if (!result.rows[0]) return Response.json({ error: 'Only your own text messages can be edited.' }, { status: 404 });
  return Response.json({ ok: true });
}
