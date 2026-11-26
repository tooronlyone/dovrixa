import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { readJson, sameOrigin } from "@/lib/request";
import { aiAgents, aiDirectMessages, users } from "@/lib/schema";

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

export async function GET(_request: NextRequest, context: { params: Promise<{ agentId: string }> }) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);
    if (!currentUser.isAdmin) return errorResponse("Workspace owner access only", 403);
    const { agentId } = await context.params;
    const agent = await activeAgent(agentId, currentUser.organizationId);
    if (!agent) return errorResponse("AI executive not found", 404);

    const db = getDb();
    const latest = await db.select().from(aiDirectMessages).where(and(
      eq(aiDirectMessages.founderUserId, currentUser.id),
      eq(aiDirectMessages.aiAgentId, agent.id),
    )).orderBy(desc(aiDirectMessages.createdAt), desc(aiDirectMessages.id)).limit(200);
    const messages = latest.reverse();
    const unreadIds = messages
      .filter((message) => message.senderAiId !== null && message.readAt === null)
      .map((message) => message.id);
    if (unreadIds.length > 0) {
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
    if (!currentUser.isAdmin) return errorResponse("Workspace owner access only", 403);
    const { agentId } = await context.params;
    const agent = await activeAgent(agentId, currentUser.organizationId);
    if (!agent) return errorResponse("AI executive not found", 404);
    const body = await readJson(request, 12_000);
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!content) return errorResponse("Message cannot be empty");
    if (content.length > 5000) return errorResponse("Message is too long");

    const rows = await getDb().insert(aiDirectMessages).values({
      founderUserId: currentUser.id,
      aiAgentId: agent.id,
      senderUserId: currentUser.id,
      content,
    }).returning();
    await getDb().update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, currentUser.id));
    return NextResponse.json({ message: rows[0] }, { status: 201 });
  } catch (error) {
    return serverError(error);
  }
}
