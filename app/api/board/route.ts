import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { aiAgents, boardMessages, users } from "@/lib/schema";
import { errorResponse, serverError } from "@/lib/api";
import { readJson, sameOrigin } from "@/lib/request";

export async function GET() {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);
    const db = getDb();
    const [people, agents, latestMessages] = await Promise.all([
      db.select({
        id: users.id,
        displayName: users.displayName,
        email: users.email,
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
        hasMcp: sql<boolean>`${aiAgents.tokenHash} is not null`,
      }).from(aiAgents).where(and(eq(aiAgents.organizationId, currentUser.organizationId), eq(aiAgents.isActive, true))),
      db.select().from(boardMessages).where(eq(boardMessages.organizationId, currentUser.organizationId)).orderBy(desc(boardMessages.createdAt), desc(boardMessages.id)).limit(120),
    ]);
    return NextResponse.json({
      currentUser,
      members: [
        ...people.map((person) => ({ ...person, type: "person" as const })),
        ...agents.map((agent) => ({ ...agent, type: "ai" as const })),
      ],
      messages: latestMessages.reverse(),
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
    const body = await readJson(request, 12_000);
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!content) return errorResponse("Message cannot be empty.");
    if (content.length > 5000) return errorResponse("Message is too long.");
    const rows = await getDb().insert(boardMessages).values({
      organizationId: currentUser.organizationId,
      senderUserId: currentUser.id,
      content,
    }).returning();
    await getDb().update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, currentUser.id));
    return NextResponse.json({ message: rows[0] }, { status: 201 });
  } catch (error) {
    return serverError(error);
  }
}

