import { NextRequest, NextResponse } from "next/server";
import { and, count, desc, eq, gt, isNotNull, isNull, ne, or } from "drizzle-orm";
import { listOpenSignals } from "@/lib/ai-signals";
import { errorResponse, serverError } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { decryptText } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { readJson, sameOrigin, validId } from "@/lib/request";
import { aiAgents, aiDirectMessages, aiSignals, boardMessages, boardReadMarkers, messages, users } from "@/lib/schema";
import { getHumanAccessStatus } from "@/lib/subscriptions";

const PREVIEW_CHARS = 140;

/** Everything the signed-in person has not seen yet: unread counts per chat, raised hands, questions. */
export async function GET() {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);
    const rate = checkRateLimit(`alerts-get:${currentUser.id}`, 90, 60 * 1000);
    if (!rate.allowed) return errorResponse(`Slow down. Retry in ${rate.retryAfterSec}s.`, 429);
    const organizationId = currentUser.organizationId;
    const empty = { board: 0, ai: {}, people: {}, signals: [], latest: [] };
    const humanAccess = await getHumanAccessStatus(
      currentUser.id,
      organizationId,
      currentUser.organizationPlan,
      currentUser.organizationDowngradedAt,
    );
    if (humanAccess.isOverLimit) return NextResponse.json(empty, { headers: { "Cache-Control": "no-store" } });

    const db = getDb();
    const marker = await db.select({ lastReadAt: boardReadMarkers.lastReadAt })
      .from(boardReadMarkers).where(eq(boardReadMarkers.userId, currentUser.id)).limit(1);
    // First visit: old history counts as read, so nobody starts with a huge badge.
    if (!marker[0]) await db.insert(boardReadMarkers).values({ userId: currentUser.id }).onConflictDoNothing();
    const boardReadAt = marker[0]?.lastReadAt ?? new Date();

    const boardUnread = and(
      eq(boardMessages.organizationId, organizationId),
      gt(boardMessages.createdAt, boardReadAt),
      or(isNull(boardMessages.senderUserId), ne(boardMessages.senderUserId, currentUser.id)),
    );
    const aiUnread = and(
      eq(aiDirectMessages.founderUserId, currentUser.id),
      isNotNull(aiDirectMessages.senderAiId),
      isNull(aiDirectMessages.readAt),
      eq(aiAgents.organizationId, organizationId),
      eq(aiAgents.isActive, true),
    );
    const [boardRows, aiRows, peopleRows, signals, latestBoard, latestDirect] = await Promise.all([
      db.select({ value: count() }).from(boardMessages).where(boardUnread),
      db.select({ id: aiDirectMessages.aiAgentId, value: count() }).from(aiDirectMessages)
        .innerJoin(aiAgents, eq(aiDirectMessages.aiAgentId, aiAgents.id))
        .where(aiUnread).groupBy(aiDirectMessages.aiAgentId),
      db.select({ id: messages.senderId, value: count() }).from(messages)
        .innerJoin(users, eq(messages.senderId, users.id))
        .where(and(eq(messages.receiverId, currentUser.id), isNull(messages.readAt), eq(users.organizationId, organizationId)))
        .groupBy(messages.senderId),
      listOpenSignals(organizationId, { userId: currentUser.id }),
      db.select({
        id: boardMessages.id,
        agentId: aiAgents.id,
        name: aiAgents.displayName,
        role: aiAgents.role,
        content: boardMessages.content,
        createdAt: boardMessages.createdAt,
      }).from(boardMessages).innerJoin(aiAgents, eq(boardMessages.senderAiId, aiAgents.id))
        .where(boardUnread).orderBy(desc(boardMessages.createdAt)).limit(5),
      db.select({
        id: aiDirectMessages.id,
        agentId: aiAgents.id,
        name: aiAgents.displayName,
        role: aiAgents.role,
        content: aiDirectMessages.content,
        createdAt: aiDirectMessages.createdAt,
      }).from(aiDirectMessages).innerJoin(aiAgents, eq(aiDirectMessages.aiAgentId, aiAgents.id))
        .where(aiUnread).orderBy(desc(aiDirectMessages.createdAt)).limit(10),
    ]);

    const preview = (content: string, tag: string) =>
      decryptText(content, `org:${organizationId}`, tag).replace(/\s+/g, " ").trim().slice(0, PREVIEW_CHARS);
    const latest = [
      ...latestBoard.map(({ content, ...row }) => ({ ...row, channel: "board" as const, preview: preview(content, "board") })),
      ...latestDirect.map(({ content, ...row }) => ({ ...row, channel: "private" as const, preview: preview(content, "ai-direct") })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return NextResponse.json({
      board: boardRows[0]?.value ?? 0,
      ai: Object.fromEntries(aiRows.map((row) => [row.id, row.value])),
      people: Object.fromEntries(peopleRows.map((row) => [row.id, row.value])),
      signals,
      latest,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);
    const rate = checkRateLimit(`alerts-patch:${currentUser.id}`, 60, 60 * 1000);
    if (!rate.allowed) return errorResponse(`Slow down. Retry in ${rate.retryAfterSec}s.`, 429);
    const body = await readJson(request, 2_000);
    const db = getDb();
    if (body.action === "read_board") {
      const lastReadAt = new Date();
      await db.insert(boardReadMarkers).values({ userId: currentUser.id, lastReadAt })
        .onConflictDoUpdate({ target: boardReadMarkers.userId, set: { lastReadAt } });
      return NextResponse.json({ ok: true });
    }
    if (body.action === "dismiss" && typeof body.id === "string" && validId(body.id)) {
      await db.update(aiSignals).set({ resolvedAt: new Date() }).where(and(
        eq(aiSignals.id, body.id),
        eq(aiSignals.targetUserId, currentUser.id),
        isNull(aiSignals.resolvedAt),
      ));
      return NextResponse.json({ ok: true });
    }
    return errorResponse("Unknown action.", 400);
  } catch (error) {
    return serverError(error);
  }
}
