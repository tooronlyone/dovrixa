import { NextRequest, NextResponse } from "next/server";
import { and, eq, or } from "drizzle-orm";
import { getCurrentUserId } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { messageReactions, messages, users } from "@/lib/schema";
import { errorResponse, serverError } from "@/lib/api";
import emojiRegex from 'emoji-regex';
import { readJson, sameOrigin } from '@/lib/request';


export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!sameOrigin(request)) return errorResponse('Invalid origin', 403);
    const currentUserId = await getCurrentUserId();
    if (!currentUserId) return errorResponse("Unauthorized", 401);
    const { id: messageId } = await params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(messageId)) {
      return errorResponse("Invalid message.");
    }
    const body = await readJson(request, 1024);
    const emoji = typeof body.emoji === "string" ? body.emoji : "";
    if (emoji.length > 64 || emoji.match(emojiRegex())?.[0] !== emoji) return errorResponse("Unsupported reaction.");

    const db = getDb();
    const message = await db.select({ id: messages.id }).from(messages)
      .where(and(eq(messages.id, messageId), or(eq(messages.senderId, currentUserId), eq(messages.receiverId, currentUserId))))
      .limit(1);
    if (!message[0]) return errorResponse("Message not found.", 404);

    const existing = await db.select().from(messageReactions)
      .where(and(eq(messageReactions.messageId, messageId), eq(messageReactions.userId, currentUserId)))
      .limit(1);

    let action: "added" | "changed" | "removed";
    if (existing[0]?.emoji === emoji && body.action !== 'set') {
      await db.delete(messageReactions).where(eq(messageReactions.id, existing[0].id));
      action = "removed";
    } else if (existing[0]) {
      await db.update(messageReactions).set({ emoji }).where(eq(messageReactions.id, existing[0].id));
      action = "changed";
    } else {
      await db.insert(messageReactions).values({ messageId, userId: currentUserId, emoji }).onConflictDoUpdate({ target: [messageReactions.messageId, messageReactions.userId], set: { emoji } });
      action = "added";
    }

    const now = new Date();
    await db.batch([
      db.update(users).set({ lastActiveAt: now }).where(eq(users.id, currentUserId)).returning({ id: users.id }),
      db.update(messages).set({ updatedAt: now }).where(eq(messages.id, messageId)).returning({ id: messages.id }),
    ]);
    return NextResponse.json({ ok: true, action });
  } catch (error) {
    return serverError(error);
  }
}
