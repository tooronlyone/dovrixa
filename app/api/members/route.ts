import { NextRequest, NextResponse } from "next/server";
import { hash } from "bcryptjs";
import { and, count, eq, sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { createMcpConfig, createMcpToken, createTemporaryPassword, hashMcpToken } from "@/lib/board";
import { getDb, withTransaction } from "@/lib/db";
import { aiAgents, users } from "@/lib/schema";
import { errorResponse, serverError } from "@/lib/api";
import { readJson, sameOrigin, validId } from "@/lib/request";
import { AI_PRESETS, resolveEffectivePlan } from "@/lib/plans";
import { resolveOrganizationSubscription } from "@/lib/subscriptions";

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
    const subState = await resolveOrganizationSubscription(admin.organizationId);
    const plan = resolveEffectivePlan(subState.planId, { aiLimit: subState.customAiLimit, peopleLimit: subState.customPeopleLimit });

    if (type === "person") {
      const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
      const role = typeof body.role === "string" ? body.role.trim() : "";
      if (displayName.length < 2 || displayName.length > 120) return errorResponse("Name must be 2–120 characters.");
      if (role.length < 2 || role.length > 60) return errorResponse("Role must be 2–60 characters.");
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 180) return errorResponse("Enter a valid email address.");
      const temporaryPassword = createTemporaryPassword();
      const passwordHash = await hash(temporaryPassword, 12);

      const txResult = await withTransaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${admin.organizationId}))`);
        const peopleRows = await tx.select({ value: count() }).from(users).where(and(eq(users.organizationId, admin.organizationId), eq(users.isActive, true)));
        const activePeople = peopleRows[0]?.value ?? 0;
        if (plan.peopleLimit !== null && activePeople >= plan.peopleLimit) {
          return { error: `${plan.name} supports ${plan.peopleLimit} ${plan.peopleLimit === 1 ? "person" : "people"}. Upgrade your plan to add another person.`, status: 403 as const };
        }
        const existing = await tx.select({ id: users.id, organizationId: users.organizationId, isActive: users.isActive }).from(users).where(eq(users.email, email)).limit(1);
        if (existing[0]?.isActive) return { error: "An active account with this email already exists.", status: 409 as const };
        if (existing[0] && existing[0].organizationId !== admin.organizationId) return { error: "This email already belongs to another organization.", status: 409 as const };
        const values = { organizationId: admin.organizationId, displayName, email, passwordHash, authProvider: "password", role, memberType: "person", isAdmin: false, isActive: true, avatarColor: "blue", updatedAt: new Date() };
        const created = existing[0]
          ? await tx.update(users).set(values).where(and(eq(users.id, existing[0].id), eq(users.organizationId, admin.organizationId))).returning({ id: users.id, displayName: users.displayName, email: users.email, role: users.role })
          : await tx.insert(users).values(values).returning({ id: users.id, displayName: users.displayName, email: users.email, role: users.role });
        if (!created[0]) return { error: "Failed to save member.", status: 500 as const };
        return { created: created[0] };
      });

      if (!("created" in txResult) || !txResult.created) {
        return errorResponse("error" in txResult ? txResult.error : "Failed to save member.", "status" in txResult ? txResult.status : 500);
      }
      return NextResponse.json({ member: { ...txResult.created, type: "person" }, credentials: { userId: email, temporaryPassword } }, { status: 201 });
    }

    let displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    let role = typeof body.role === "string" ? body.role.trim() : "";
    let responsibility = typeof body.responsibility === "string" ? body.responsibility.trim() : "";
    if (!plan.customAiProfiles) {
      const presetRole = typeof body.presetRole === "string" ? body.presetRole : role;
      const preset = AI_PRESETS.slice(0, plan.presetLimit).find((item) => item.role === presetRole);
      if (!preset) return errorResponse("Choose one of the available AI team roles.");
      displayName = preset.displayName;
      role = preset.role;
      responsibility = preset.responsibility;
    }
    if (displayName.length < 2 || displayName.length > 120) return errorResponse("Name must be 2–120 characters.");
    if (role.length < 2 || role.length > 60) return errorResponse("Role must be 2–60 characters.");
    if (responsibility.length < 5 || responsibility.length > 1000) return errorResponse("Describe the AI responsibility in 5–1000 characters.");
    const token = createMcpToken();

    const aiTxResult = await withTransaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${admin.organizationId}))`);
      const aiRows = await tx.select({ value: count() }).from(aiAgents).where(and(eq(aiAgents.organizationId, admin.organizationId), eq(aiAgents.isActive, true)));
      const activeAis = aiRows[0]?.value ?? 0;
      if (plan.aiLimit !== null && activeAis >= plan.aiLimit) {
        return { error: `${plan.name} supports ${plan.aiLimit} AI members. Upgrade your plan to add another AI.`, status: 403 as const };
      }
      const existing = await tx.select({ id: aiAgents.id, isActive: aiAgents.isActive }).from(aiAgents).where(and(eq(aiAgents.organizationId, admin.organizationId), eq(aiAgents.role, role))).limit(1);
      if (existing[0]?.isActive) return { error: `${role} seat is already filled. Remove or rotate the existing AI instead.`, status: 409 as const };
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
        ? await tx.update(aiAgents).set(values).where(and(eq(aiAgents.id, existing[0].id), eq(aiAgents.organizationId, admin.organizationId))).returning()
        : await tx.insert(aiAgents).values(values).returning();
      if (!created[0]) return { error: "Failed to save AI member.", status: 500 as const };
      return { created: created[0] };
    });

    if (!("created" in aiTxResult) || !aiTxResult.created) {
      return errorResponse("error" in aiTxResult ? aiTxResult.error : "Failed to save AI member.", "status" in aiTxResult ? aiTxResult.status : 500);
    }
    return NextResponse.json({
      member: { ...aiTxResult.created, type: "ai", hasMcp: true },
      mcpConfig: createMcpConfig(request.nextUrl.origin, aiTxResult.created, token),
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

