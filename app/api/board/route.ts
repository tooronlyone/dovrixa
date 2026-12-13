import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, lte, sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { aiAgents, boardMessages, users } from "@/lib/schema";
import { errorResponse, serverError } from "@/lib/api";
import { readJson, sameOrigin } from "@/lib/request";
import { checkRateLimit } from "@/lib/rate-limit";
import { notifyOrgRealtimeHub, resolveBoardTargets } from "@/lib/bridge";
import { decryptText, encryptText } from "@/lib/crypto";
import { getEligibleAiIds, getHumanAccessStatus } from "@/lib/subscriptions";

export async function GET() {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);
    const db = getDb();
    const humanAccess = await getHumanAccessStatus(
      currentUser.id,
      currentUser.organizationId,
      currentUser.organizationPlan,
      currentUser.organizationDowngradedAt,
    );

    const [people, agents, latestMessages] = await Promise.all([
      db.select({
        id: users.id,
        displayName: users.displayName,
        email: users.email,
        dvaId: users.dvaId,
        role: users.role,
        isAdmin: users.isAdmin,
        avatarColor: users.avatarColor,
        avatarUrl: users.avatarUrl,
        lastActiveAt: users.lastActiveAt,
      }).from(users).where(and(eq(users.organizationId, currentUser.organizationId), eq(users.isActive, true))),
      db.select({
        id: aiAgents.id,
        displayName: aiAgents.displayName,
        role: aiAgents.role,
        responsibility: aiAgents.responsibility,
        avatarColor: aiAgents.avatarColor,
        lastActiveAt: aiAgents.lastActiveAt,
        createdAt: aiAgents.createdAt,
        hasMcp: sql<boolean>`${aiAgents.tokenHash} is not null`,
      }).from(aiAgents).where(and(eq(aiAgents.organizationId, currentUser.organizationId), eq(aiAgents.isActive, true))),
      db.select().from(boardMessages)
        .where(
          humanAccess.isOverLimit && humanAccess.readOnlyCutoffAt
            ? and(eq(boardMessages.organizationId, currentUser.organizationId), lte(boardMessages.createdAt, humanAccess.readOnlyCutoffAt))
            : eq(boardMessages.organizationId, currentUser.organizationId),
        )
        .orderBy(desc(boardMessages.createdAt), desc(boardMessages.id))
        .limit(120),
    ]);
    const eligibleAiIds = getEligibleAiIds(agents, currentUser.organizationPlan, currentUser.organizationCustomAiLimit);
    return NextResponse.json({
      currentUser,
      readOnly: humanAccess.isOverLimit,
      members: [
        ...people.map((person) => ({ ...person, type: "person" as const })),
        ...agents.map((agent) => ({ ...agent, type: "ai" as const, isPlanRestricted: !eligibleAiIds.has(agent.id) })),
      ],
      messages: latestMessages.reverse().map((msg) => ({
        ...msg,
        content: decryptText(msg.content, `org:${currentUser.organizationId}`, "board"),
      })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError(error);
  }
}

export async function POST(request: NextRequest) {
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
    const rate = checkRateLimit(`board-post:${currentUser.id}`, 30, 60 * 1000);
    if (!rate.allowed) return errorResponse(`Too many messages. Wait ${rate.retryAfterSec}s.`, 429);
    const body = await readJson(request, 12_000);
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!content) return errorResponse("Message cannot be empty.");
    if (content.length > 5000) return errorResponse("Message is too long.");
    const encryptedContent = encryptText(content, `org:${currentUser.organizationId}`, "board");
    const rows = await getDb().insert(boardMessages).values({
      organizationId: currentUser.organizationId,
      senderUserId: currentUser.id,
      content: encryptedContent,
    }).returning();
    await getDb().update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, currentUser.id));
    const orgAgents = await getDb()
      .select({ id: aiAgents.id, displayName: aiAgents.displayName, role: aiAgents.role, createdAt: aiAgents.createdAt })
      .from(aiAgents)
      .where(and(eq(aiAgents.organizationId, currentUser.organizationId), eq(aiAgents.isActive, true)));
    const eligibleIds = getEligibleAiIds(orgAgents, currentUser.organizationPlan, currentUser.organizationCustomAiLimit);
    const routing = resolveBoardTargets(content, orgAgents.filter((a) => eligibleIds.has(a.id)));
    await notifyOrgRealtimeHub(currentUser.organizationId, {
      event: "new_message",
      channel: "board",
      organizationId: currentUser.organizationId,
      targetAgentIds: routing.targetAgentIds,
      senderName: currentUser.displayName,
      senderRole: currentUser.role,
      preview: content.slice(0, 140),
      reason: routing.reason,
      createdAt: rows[0]?.createdAt?.toISOString?.() ?? new Date().toISOString(),
    });
    return NextResponse.json({ message: { ...rows[0], content } }, { status: 201 });
  } catch (error) {
    return serverError(error);
  }
}

