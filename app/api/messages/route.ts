import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getCurrentSessionTokenHash, getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse, serverError } from "@/lib/api";
import { validAttachment, LEGACY_FILE_SIZE } from '@/lib/attachments';
import { sameOrigin, validId } from '@/lib/request';
import { checkRateLimit } from '@/lib/rate-limit';
import { decryptText, encryptText } from '@/lib/crypto';
import { getHumanAccessStatus } from '@/lib/subscriptions';

function attachmentIsValid(content: string, kind: "image" | "file") {
  try {
    return validAttachment(JSON.parse(content), kind);
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  try {
    const tokenHash = await getCurrentSessionTokenHash();
    if (!tokenHash) return errorResponse("Unauthorized", 401);
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);
    const humanAccess = await getHumanAccessStatus(
      currentUser.id,
      currentUser.organizationId,
      currentUser.organizationPlan,
      currentUser.organizationDowngradedAt,
    );
    const readOnlyCutoff = humanAccess.isOverLimit ? humanAccess.readOnlyCutoffAt : null;
    const db = getDb();
    const now = new Date();
    const sinceParam = request.nextUrl.searchParams.get("since");
    const pageSize = request.nextUrl.searchParams.get('limit') === '50' ? 50 : 25;
    const beforeId = request.nextUrl.searchParams.get('before');
    const partnerId = request.nextUrl.searchParams.get('partner');
    const fromId = request.nextUrl.searchParams.get('from');
    const afterTime = request.nextUrl.searchParams.get('afterTime');
    const afterId = request.nextUrl.searchParams.get('afterId');
    if ((beforeId && !validId(beforeId)) || (fromId && !validId(fromId)) || (partnerId && !validId(partnerId)) ||
      ((afterTime || afterId) && (!afterTime || !afterId || !validId(afterId) || afterTime.length > 40 || Number.isNaN(Date.parse(afterTime))))) return errorResponse('Invalid message cursor');
    const passive = request.nextUrl.searchParams.get("passive") === "1";
    // Overlap sync windows so writes concurrent with a read (including read receipts)
    // cannot fall between the SQL snapshot and the client's next cursor.
    const since = sinceParam ? new Date(new Date(sinceParam).getTime() - 2000) : null;
    // An empty chat has no window anchor yet. Re-open the latest page in that case
    // so a large first burst still exposes the earlier-history cursor.
    const hasValidSince = !beforeId && !!fromId && since !== null && !Number.isNaN(since.getTime());
    const order = hasValidSince ? sql`m.updated_at ASC, m.id ASC` : sql`m.created_at DESC, m.id DESC`;
    const result = await db.execute(sql`
      WITH session_user_row AS (
        SELECT s.user_id AS id, u.organization_id
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ${tokenHash} AND s.expires_at > ${now}
        LIMIT 1
      ), partner_user_row AS (
        SELECT id FROM users
        WHERE id <> (SELECT id FROM session_user_row)
          AND organization_id = (SELECT organization_id FROM session_user_row)
          AND is_active = true
          AND (${partnerId}::uuid IS NULL OR id = ${partnerId}::uuid)
        ORDER BY created_at
        LIMIT 1
      ), touch_user AS (
        UPDATE users
        SET last_active_at = ${now}
        WHERE id = (SELECT id FROM session_user_row) AND ${!passive}
        RETURNING id
      ), anchor AS (
        SELECT id, created_at FROM messages WHERE id=${beforeId || fromId}::uuid
          AND ((sender_id=(SELECT id FROM session_user_row) AND receiver_id=(SELECT id FROM partner_user_row))
            OR (receiver_id=(SELECT id FROM session_user_row) AND sender_id=(SELECT id FROM partner_user_row)))
          ${readOnlyCutoff ? sql`AND created_at <= ${readOnlyCutoff}` : sql``}
      ), recent_window AS (
        SELECT id, created_at FROM messages
        WHERE ((sender_id=(SELECT id FROM session_user_row) AND receiver_id=(SELECT id FROM partner_user_row))
          OR (receiver_id=(SELECT id FROM session_user_row) AND sender_id=(SELECT id FROM partner_user_row)))
          ${readOnlyCutoff ? sql`AND created_at <= ${readOnlyCutoff}` : sql``}
        ORDER BY created_at DESC,id DESC LIMIT ${pageSize}
      ), candidates AS (
        SELECT m.* FROM messages m
        WHERE ((m.sender_id=(SELECT id FROM session_user_row) AND m.receiver_id=(SELECT id FROM partner_user_row))
          OR (m.receiver_id=(SELECT id FROM session_user_row) AND m.sender_id=(SELECT id FROM partner_user_row)))
          ${readOnlyCutoff ? sql`AND m.created_at <= ${readOnlyCutoff}` : sql``}
          ${beforeId ? sql`AND (m.created_at,m.id)<(SELECT created_at,id FROM anchor)` : sql``}
          ${hasValidSince ? sql`AND m.updated_at > ${since}
            AND (m.created_at,m.id) >= ${fromId ? sql`(SELECT created_at,id FROM anchor)` : sql`(SELECT created_at,id FROM recent_window ORDER BY created_at,id LIMIT 1)`}
            ${afterTime && afterId ? sql`AND (m.updated_at,m.id)>(${afterTime}::timestamptz,${afterId}::uuid)` : sql``}` : sql``}
        ORDER BY ${order} LIMIT ${pageSize + 1}
      ), page_rows AS (
        SELECT m.* FROM candidates m ORDER BY ${order} LIMIT ${pageSize}
      ), mark_read AS (
        UPDATE messages
        SET read_at = ${now}, updated_at = ${now}
        WHERE receiver_id = (SELECT id FROM session_user_row)
          AND read_at IS NULL
          AND ${!passive}
          AND id IN (SELECT id FROM page_rows)
        RETURNING id,read_at,updated_at
      ), message_rows AS (
        SELECT
          m.id,
          m.sender_id AS "senderId",
          m.receiver_id AS "receiverId",
          m.kind,
          m.content,
          m.created_at AS "createdAt",
          COALESCE(r.updated_at,m.updated_at) AS "updatedAt",
          m.edited_at AS "editedAt",
          COALESCE(r.read_at,m.read_at) AS "readAt",
          COALESCE((
            SELECT json_agg(
              json_build_object(
                'id', reaction.id,
                'messageId', reaction.message_id,
                'userId', reaction.user_id,
                'emoji', reaction.emoji
              ) ORDER BY reaction.created_at
            )
            FROM message_reactions reaction
            WHERE reaction.message_id = m.id
          ), '[]'::json) AS reactions
        FROM page_rows m LEFT JOIN mark_read r ON r.id=m.id
      )
      SELECT
        COALESCE(json_agg(message_rows ORDER BY "createdAt",id), '[]'::json) AS messages,
        ((SELECT count(*) FROM candidates)>${pageSize}) AS "hasMore",
        (SELECT id FROM page_rows ORDER BY created_at,id LIMIT 1) AS "oldestId",
        (SELECT json_build_object('time',updated_at,'id',id) FROM page_rows ORDER BY updated_at DESC,id DESC LIMIT 1) AS "changeCursor",
        (SELECT id FROM session_user_row) AS "currentUserId",
        (SELECT organization_id FROM session_user_row) AS "organizationId",
        (SELECT last_active_at FROM users WHERE id = (SELECT id FROM partner_user_row)) AS "lastActiveAt"
      FROM message_rows
    `);
    const row = result.rows[0] as { messages?: unknown; currentUserId?: unknown; organizationId?: unknown; lastActiveAt?: unknown; hasMore: boolean; oldestId: string | null; changeCursor: { time: string; id: string } | null } | undefined;
    if (!row?.currentUserId) return errorResponse("Unauthorized", 401);
    const orgScope = row.organizationId ? `org:${String(row.organizationId)}` : "";
    const rawRows = Array.isArray(row?.messages) ? row.messages : [];
    const rowsWithReactions = orgScope
      ? rawRows.map((m: Record<string, unknown>) => ({
          ...m,
          content: typeof m.content === "string" ? decryptText(m.content, orgScope, "dm") : m.content,
        }))
      : rawRows;
    const lastActiveAt = row?.lastActiveAt ? new Date(String(row.lastActiveAt)) : null;
    const online = lastActiveAt !== null && now.getTime() - lastActiveAt.getTime() < 15_000;
    return NextResponse.json({
      messages: rowsWithReactions,
      full: !hasValidSince && !beforeId,
      pageSize,
      hasMore: !hasValidSince && row.hasMore,
      beforeCursor: row.oldestId,
      nextChanges: hasValidSince && row.hasMore ? row.changeCursor : null,
      syncAt: now.toISOString(),
      presence: { online, lastActiveAt },
    });
  } catch (error) { return serverError(error); }
}

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse('Invalid origin', 403);
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);
    const humanAccess = await getHumanAccessStatus(
      currentUser.id,
      currentUser.organizationId,
      currentUser.organizationPlan,
      currentUser.organizationDowngradedAt,
    );
    if (humanAccess.isOverLimit) {
      return errorResponse("Workspace downgraded to Free. Extra members are in read-only mode until the subscription is renewed.", 403);
    }
    const currentUserId = currentUser.id;
    const rate = checkRateLimit(`dm-post:${currentUserId}`, 40, 60 * 1000);
    if (!rate.allowed) return errorResponse(`Too many messages. Please wait ${rate.retryAfterSec}s.`, 429);
    const reader = request.body?.getReader();
    if (!reader) return errorResponse('Missing request body');
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > Math.ceil(LEGACY_FILE_SIZE / 3) * 4 + 20000) {
        await reader.cancel();
        return errorResponse('Large files must use the chunked upload endpoint.', 413);
      }
      chunks.push(value);
    }
    let body;
    try {
      const bytes = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      body = JSON.parse(new TextDecoder().decode(bytes));
      if (!body || typeof body !== 'object') return errorResponse('Invalid request');
    } catch { return errorResponse('Invalid JSON'); }
    const requestedKind = typeof body.kind === "string" ? body.kind : "text";
    const receiverId = typeof body.receiverId === "string" ? body.receiverId : null;
    if (receiverId && !validId(receiverId)) return errorResponse("Invalid chat partner.");
    const kind = (["text", "audio", "image", "file"] as const).includes(requestedKind as "text" | "audio" | "image" | "file")
      ? requestedKind as "text" | "audio" | "image" | "file"
      : "text";
    let content = typeof body.content === "string" ? body.content.trim() : "";
    if (!content) return errorResponse("Message cannot be empty.");
    if (kind === "text" && content.length > 5000) return errorResponse("Message is too long.");
    if (kind === "audio" && (!content.startsWith("data:audio/") || content.length > 5_000_000)) return errorResponse("Voice note is invalid or too large.");
    if ((kind === "image" || kind === "file") && !attachmentIsValid(content, kind)) return errorResponse("Unsupported or damaged attachment. Maximum size is 500 MB.");
    const db = getDb();
    let fileId: string | null = null;
    if (kind === 'image' || kind === 'file') {
      const payload = JSON.parse(content);
      fileId = payload.fileId || null;
      if (fileId) {
        const uploaded = await db.execute(sql`SELECT name,mime,size FROM chat_uploads WHERE id=${fileId} AND owner_id=${currentUserId} AND status='complete' AND expires_at>now()`);
        const file = uploaded.rows[0];
        if (!file || (kind === 'image' && !String(file.mime).startsWith('image/'))) return errorResponse('Upload unavailable. Please attach the file again.', 400);
        content = JSON.stringify({ fileId, name: file.name, mime: file.mime, size: Number(file.size), data: `/api/files/${fileId}`, caption: payload.caption });
      }
    }
    const storedContent = encryptText(content, `org:${currentUser.organizationId}`, "dm");
    const now = new Date();
    const result = await db.execute(sql`
      WITH touch_user AS (
        UPDATE users SET last_active_at = ${now} WHERE id = ${currentUserId}
      ), upload_claim AS (
        SELECT id FROM chat_uploads WHERE id=${fileId}::uuid AND owner_id=${currentUserId} AND status='complete' FOR UPDATE
      ), partner AS (
        SELECT id FROM users
        WHERE id <> ${currentUserId}
          AND organization_id = (SELECT organization_id FROM users WHERE id = ${currentUserId})
          AND is_active = true
          AND (${receiverId}::uuid IS NULL OR id = ${receiverId}::uuid)
        ORDER BY created_at
        LIMIT 1
      ), inserted AS (
      INSERT INTO messages (sender_id, receiver_id, kind, content, created_at, updated_at)
      SELECT ${currentUserId}, partner.id, ${kind}, ${storedContent}, ${now}, ${now}
      FROM partner
      WHERE ${fileId === null} OR EXISTS (SELECT 1 FROM upload_claim)
      RETURNING
        id,
        sender_id AS "senderId",
        receiver_id AS "receiverId",
        kind,
        content,
        created_at AS "createdAt",
        updated_at AS "updatedAt",
        read_at AS "readAt"
      ), linked AS (
        UPDATE chat_uploads SET status='sent', message_id=(SELECT id FROM inserted) WHERE id IN (SELECT id FROM upload_claim) AND EXISTS (SELECT 1 FROM inserted) RETURNING id
      ) SELECT * FROM inserted
    `);
    const inserted = result.rows[0];
    if (!inserted) return errorResponse("No support contact is available.", 404);
    return NextResponse.json({ message: { ...inserted, content, reactions: [] } }, { status: 201 });
  } catch (error) { return serverError(error); }
}
