import { NextRequest, NextResponse } from "next/server";
import { compare, hash } from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { users } from "@/lib/schema";
import { errorResponse, serverError } from "@/lib/api";
import { readJson, sameOrigin } from '@/lib/request';
import { validAttachment } from '@/lib/attachments';

export async function PATCH(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse('Invalid origin', 403);
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);
    const body = await readJson(request, 400000);
    const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
    if (displayName.length < 2 || displayName.length > 120) return errorResponse("Display name must be between 2 and 120 characters.");
    const db = getDb();
    const update: { displayName: string; updatedAt: Date; passwordHash?: string; avatarUrl?: string | null } = { displayName, updatedAt: new Date() };
    if ('avatarUrl' in body) {
      if (body.avatarUrl === null) update.avatarUrl = null;
      else {
        const avatar = body.avatarUrl;
        if (typeof avatar !== 'string' || avatar.length > 350000 || !avatar.startsWith('data:image/jpeg;base64,')) return errorResponse('Invalid profile photo');
        const encoded = avatar.split(',')[1];
        const size = encoded.length / 4 * 3 - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0);
        if (!validAttachment({ name: 'avatar.jpg', mime: 'image/jpeg', size, data: avatar }, 'image')) return errorResponse('Invalid profile photo');
        update.avatarUrl = avatar;
      }
    }
    if (newPassword) {
      if (newPassword.length < 8 || newPassword.length > 72) return errorResponse("New password must be 8–72 characters.");
      const account = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, currentUser.id)).limit(1);
      if (!account[0] || !(await compare(currentPassword, account[0].passwordHash))) return errorResponse("Current password is incorrect.", 403);
      update.passwordHash = await hash(newPassword, 12);
    }
    await db.update(users).set(update).where(eq(users.id, currentUser.id));
    return NextResponse.json({ ok: true });
  } catch (error) { return serverError(error); }
}

export async function GET() {
  const currentUser = await getCurrentUser();
  if (!currentUser) return errorResponse('Unauthorized', 401);
  const profiles = await getDb()
    .select({ id: users.id, displayName: users.displayName, email: users.email, avatarColor: users.avatarColor, avatarUrl: users.avatarUrl })
    .from(users)
    .where(and(eq(users.organizationId, currentUser.organizationId), eq(users.isActive, true)));
  return NextResponse.json({ profiles }, { headers: { 'Cache-Control': 'no-store' } });
}
