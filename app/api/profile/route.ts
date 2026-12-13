import { NextRequest, NextResponse } from "next/server";
import { compare, hash } from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { deleteAccount } from "@/lib/account-deletion";
import { recordAudit } from "@/lib/audit";
import { destroySession, getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { users } from "@/lib/schema";
import { errorResponse, serverError } from "@/lib/api";
import { readJson, sameOrigin } from "@/lib/request";
import { checkRateLimit } from "@/lib/rate-limit";
import { verifyAvatarDataUrl } from "@/lib/security";

export async function PATCH(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);
    const rate = checkRateLimit(`profile-patch:${currentUser.id}`, 12, 15 * 60 * 1000);
    if (!rate.allowed) return errorResponse(`Too many profile updates. Wait ${rate.retryAfterSec}s.`, 429);
    const body = await readJson(request, 5_000_000);
    const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
    if (displayName.length < 2 || displayName.length > 120) return errorResponse("Display name must be between 2 and 120 characters.");
    const db = getDb();
    const update: { displayName: string; updatedAt: Date; passwordHash?: string; avatarUrl?: string | null } = { displayName, updatedAt: new Date() };
    if ("avatarUrl" in body) {
      if (body.avatarUrl === null || body.avatarUrl === "") {
        update.avatarUrl = null;
      } else if (typeof body.avatarUrl === "string") {
        const check = verifyAvatarDataUrl(body.avatarUrl);
        if (!check.valid) {
          return errorResponse(check.error || "Invalid profile photo format.");
        }
        update.avatarUrl = body.avatarUrl.trim();
      }
    }
    if (newPassword) {
      if (newPassword.length < 8 || newPassword.length > 72) return errorResponse("New password must be 8–72 characters.");
      const account = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, currentUser.id)).limit(1);
      if (!account[0] || !(await compare(currentPassword, account[0].passwordHash))) return errorResponse("Current password is incorrect.", 403);
      update.passwordHash = await hash(newPassword, 12);
    }
    await db.update(users).set(update).where(eq(users.id, currentUser.id));
    if (update.passwordHash) await recordAudit({ event: "password_changed", actor: currentUser.displayName, request, userId: currentUser.id, organizationId: currentUser.organizationId, email: currentUser.email });
    return NextResponse.json({ ok: true });
  } catch (error) { return serverError(error); }
}

export async function GET() {
  const currentUser = await getCurrentUser();
  if (!currentUser) return errorResponse("Unauthorized", 401);
  const profiles = await getDb()
    .select({ id: users.id, displayName: users.displayName, email: users.email, avatarColor: users.avatarColor, avatarUrl: users.avatarUrl })
    .from(users)
    .where(and(eq(users.organizationId, currentUser.organizationId), eq(users.isActive, true)));
  return NextResponse.json({ profiles }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);
    const rate = checkRateLimit(`profile-delete:${currentUser.id}`, 3, 15 * 60 * 1000);
    if (!rate.allowed) return errorResponse(`Too many deletion attempts. Wait ${rate.retryAfterSec}s.`, 429);
    const body = await readJson(request, 5000);
    const confirmation = typeof body.confirmation === "string" ? body.confirmation.trim().toLowerCase() : "";
    const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
    if (confirmation !== currentUser.email.toLowerCase()) return errorResponse("Type your full email address to confirm account deletion.");

    if (currentUser.authProvider === "password") {
      const account = await getDb().select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, currentUser.id)).limit(1);
      if (!account[0] || !(await compare(currentPassword, account[0].passwordHash))) return errorResponse("Current password is incorrect.", 403);
    }

    await deleteAccount(currentUser, request);
    await destroySession();
    return NextResponse.json({ ok: true });
  } catch (error) { return serverError(error); }
}
