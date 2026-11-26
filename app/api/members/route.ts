import { NextRequest, NextResponse } from "next/server";
import { hash } from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { createMcpConfig, createMcpToken, createTemporaryPassword, hashMcpToken } from "@/lib/board";
import { getDb } from "@/lib/db";
import { aiAgents, users } from "@/lib/schema";
import { errorResponse, serverError } from "@/lib/api";
import { readJson, sameOrigin, validId } from "@/lib/request";

async function requireAdmin() {
  const currentUser = await getCurrentUser();
  return currentUser?.isAdmin ? currentUser : null;
}

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const admin = await requireAdmin();
    if (!admin) return errorResponse("Admin access required.", 403);
    const body = await readJson(request, 20_000);
    const type = body.type === "ai" ? "ai" : "person";
    const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    const role = typeof body.role === "string" ? body.role.trim() : "";
    const responsibility = typeof body.responsibility === "string" ? body.responsibility.trim() : "";
    if (displayName.length < 2 || displayName.length > 120) return errorResponse("Name must be 2–120 characters.");
    if (role.length < 2 || role.length > 60) return errorResponse("Role must be 2–60 characters.");

    if (type === "person") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 180) return errorResponse("Enter a valid email address.");
      const temporaryPassword = createTemporaryPassword();
      const db = getDb();
      const existing = await db.select({ id: users.id, organizationId: users.organizationId, isActive: users.isActive }).from(users).where(eq(users.email, email)).limit(1);
      if (existing[0]?.isActive) return errorResponse("An active account with this email already exists.", 409);
      if (existing[0] && existing[0].organizationId !== admin.organizationId) return errorResponse("This email already belongs to another organization.", 409);
      const values = { organizationId: admin.organizationId, displayName, email, passwordHash: await hash(temporaryPassword, 12), authProvider: "password", role, memberType: "person", isAdmin: false, isActive: true, avatarColor: "blue", updatedAt: new Date() };
      const created = existing[0]
        ? await db.update(users).set(values).where(and(eq(users.id, existing[0].id), eq(users.organizationId, admin.organizationId))).returning({ id: users.id, displayName: users.displayName, email: users.email, role: users.role })
        : await db.insert(users).values(values).returning({ id: users.id, displayName: users.displayName, email: users.email, role: users.role });
      return NextResponse.json({ member: { ...created[0], type: "person" }, credentials: { userId: email, temporaryPassword } }, { status: 201 });
    }

    if (responsibility.length < 5 || responsibility.length > 1000) return errorResponse("Describe the AI responsibility in 5–1000 characters.");
    const token = createMcpToken();
    const db = getDb();
    const existing = await db.select({ id: aiAgents.id, isActive: aiAgents.isActive }).from(aiAgents).where(and(eq(aiAgents.organizationId, admin.organizationId), eq(aiAgents.role, role))).limit(1);
    if (existing[0]?.isActive) return errorResponse(`${role} seat is already filled. Remove or rotate the existing AI instead.`, 409);
    const values = {
      organizationId: admin.organizationId,
      displayName,
      role,
      responsibility,
      tokenHash: hashMcpToken(token),
      isActive: true,
      createdBy: admin.id,
      updatedAt: new Date(),
    };
    const created = existing[0]
      ? await db.update(aiAgents).set(values).where(and(eq(aiAgents.id, existing[0].id), eq(aiAgents.organizationId, admin.organizationId))).returning()
      : await db.insert(aiAgents).values(values).returning();
    return NextResponse.json({
      member: { ...created[0], type: "ai", hasMcp: true },
      mcpConfig: createMcpConfig(request.nextUrl.origin, created[0], token),
    }, { status: 201 });
  } catch (error) {
    return serverError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const admin = await requireAdmin();
    if (!admin) return errorResponse("Admin access required.", 403);
    const body = await readJson(request, 4000);
    const id = typeof body.id === "string" ? body.id : "";
    if (!validId(id) || body.type !== "ai") return errorResponse("Invalid AI member.");
    const token = createMcpToken();
    const updated = await getDb().update(aiAgents).set({ tokenHash: hashMcpToken(token), updatedAt: new Date() })
      .where(and(eq(aiAgents.id, id), eq(aiAgents.organizationId, admin.organizationId), eq(aiAgents.isActive, true)))
      .returning({ id: aiAgents.id, displayName: aiAgents.displayName, role: aiAgents.role });
    if (!updated[0]) return errorResponse("AI member not found.", 404);
    return NextResponse.json({ mcpConfig: createMcpConfig(request.nextUrl.origin, updated[0], token) });
  } catch (error) {
    return serverError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const admin = await requireAdmin();
    if (!admin) return errorResponse("Admin access required.", 403);
    const body = await readJson(request, 4000);
    const id = typeof body.id === "string" ? body.id : "";
    if (!validId(id)) return errorResponse("Invalid member.");
    if (body.type === "ai") {
      await getDb().update(aiAgents).set({ isActive: false, tokenHash: null, updatedAt: new Date() }).where(and(eq(aiAgents.id, id), eq(aiAgents.organizationId, admin.organizationId)));
    } else {
      const target = await getDb().select({ isAdmin: users.isAdmin }).from(users).where(and(eq(users.id, id), eq(users.organizationId, admin.organizationId))).limit(1);
      if (!target[0]) return errorResponse("Member not found.", 404);
      if (target[0].isAdmin) return errorResponse("Workspace owners cannot be removed.", 400);
      await getDb().update(users).set({ isActive: false, updatedAt: new Date() }).where(and(eq(users.id, id), eq(users.organizationId, admin.organizationId)));
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverError(error);
  }
}

