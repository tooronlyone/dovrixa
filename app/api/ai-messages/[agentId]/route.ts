import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { readJson, sameOrigin, validId } from "@/lib/request";
import { checkRateLimit } from "@/lib/rate-limit";
import { aiAgents, aiDirectMessages, users } from "@/lib/schema";
import { resolveSignals } from "@/lib/ai-signals";
import { notifyOrgRealtimeHub } from "@/lib/bridge";
import { decryptText, encryptText } from "@/lib/crypto";
import { getHumanAccessStatus } from "@/lib/subscriptions";

async function activeAgent(agentId: string, organizationId: string) {
  const rows = await getDb().select({
    id: aiAgents.id,
    displayName: aiAgents.displayName,
    role: aiAgents.role,
    responsibility: aiAgents.responsibility,
    avatarColor: aiAgents.avatarColor,
    lastActiveAt: aiAgents.lastActiveAt,
  }).from(aiAgents).where(and(eq(aiAgents.id, agentId), eq(aiAgents.organizationId, organizationId), eq(aiAgents.isActive, true))).limit(1);
  return rows[0] ?? null;
}

export async function GET(request: NextRequest, context: { params: Promise<{ agentId: string }> }) {
  try {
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
    const rate = checkRateLimit(`ai-msg-get:${currentUser.id}`, 120, 60 * 1000);
    if (!rate.allowed) return errorResponse(`Slow down. Retry in ${rate.retryAfterSec}s.`, 429);
    const { agentId } = await context.params;
    if (!validId(agentId)) return errorResponse("Invalid AI executive ID.", 400);
    const agent = await activeAgent(agentId, currentUser.organizationId);
    if (!agent) return errorResponse("AI executive not found", 404);

    const db = getDb();
    const latest = await db.select().from(aiDirectMessages).where(and(
      eq(aiDirectMessages.founderUserId, currentUser.id),
      eq(aiDirectMessages.aiAgentId, agent.id),
      ...(humanAccess.isOverLimit && humanAccess.readOnlyCutoffAt ? [lte(aiDirectMessages.createdAt, humanAccess.readOnlyCutoffAt)] : []),
    )).orderBy(desc(aiDirectMessages.createdAt), desc(aiDirectMessages.id)).limit(200);
    const messages = latest.reverse().map((msg) => ({
      ...msg,
      content: decryptText(msg.content, `org:${currentUser.organizationId}`, "ai-direct"),
    }));
    const unreadIds = messages
      .filter((message) => message.senderAiId !== null && message.readAt === null)
      .map((message) => message.id);
    // peek=1: the chat is open but nobody is looking at it, so the messages stay unread.
    const peek = request.nextUrl.searchParams.get("peek") === "1";
    if (unreadIds.length > 0 && !peek) {
      const readAt = new Date();
      await db.update(aiDirectMessages).set({ readAt }).where(and(
        inArray(aiDirectMessages.id, unreadIds),
        isNotNull(aiDirectMessages.senderAiId),
        isNull(aiDirectMessages.readAt),
      ));
      messages.forEach((message) => {
        if (unreadIds.includes(message.id)) message.readAt = readAt;
      });
    }

    const now = Date.now();
    const lastActiveAt = agent.lastActiveAt?.toISOString() ?? null;
    return NextResponse.json({
      agent: { ...agent, lastActiveAt },
      messages,
      presence: {
        online: !!agent.lastActiveAt && now - agent.lastActiveAt.getTime() < 60_000,
        lastActiveAt,
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError(error);
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ agentId: string }> }) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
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
    const rate = checkRateLimit(`ai-msg:${currentUser.id}`, 30, 60 * 1000);
    if (!rate.allowed) return errorResponse(`Slow down. Retry in ${rate.retryAfterSec}s.`, 429);
    const { agentId } = await context.params;
    if (!validId(agentId)) return errorResponse("Invalid AI executive ID.", 400);
    const agent = await activeAgent(agentId, currentUser.organizationId);
    if (!agent) return errorResponse("AI executive not found", 404);
    const body = await readJson(request, 12_000);
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!content) return errorResponse("Message cannot be empty");
    if (content.length > 5000) return errorResponse("Message is too long");

    const encryptedContent = encryptText(content, `org:${currentUser.organizationId}`, "ai-direct");
    const rows = await getDb().insert(aiDirectMessages).values({
      founderUserId: currentUser.id,
      aiAgentId: agent.id,
      senderUserId: currentUser.id,
      content: encryptedContent,
    }).returning();
    await getDb().update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, currentUser.id));
    await resolveSignals(agent.id, { userId: currentUser.id }); // replying answers the AI's raised hand
    await notifyOrgRealtimeHub(currentUser.organizationId, {
      event: "new_message",
      channel: "private",
      organizationId: currentUser.organizationId,
      targetAgentIds: [agent.id],
      senderName: currentUser.displayName,
      senderRole: currentUser.role,
      preview: content.slice(0, 140),
      reason: "direct",
      createdAt: rows[0]?.createdAt?.toISOString?.() ?? new Date().toISOString(),
    });
    return NextResponse.json({ message: { ...rows[0], content } }, { status: 201 });
  } catch (error) {
    return serverError(error);
  }
}
