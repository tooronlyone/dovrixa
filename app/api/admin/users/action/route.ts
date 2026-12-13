import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getMasterAdminIdentity } from "@/lib/admin-auth";
import { recordAudit } from "@/lib/audit";
import { invalidateSessionCache } from "@/lib/auth";
import { getDb, withTransaction } from "@/lib/db";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { readJson, sameOrigin, validId } from "@/lib/request";
import { sessions, users } from "@/lib/schema";

const ALLOWED_ACTIONS = ["suspend", "block", "under_review", "restore", "revoke_sessions", "send_notice", "clear_notice"] as const;
type ModerationAction = (typeof ALLOWED_ACTIONS)[number];

const MODERATION_STATUS_MAP: Record<"suspend" | "block" | "under_review", { status: string; defaultReason: string; label: string }> = {
  suspend: {
    status: "suspended",
    defaultReason: "Account suspended by administration.",
    label: "suspended",
  },
  block: {
    status: "blocked",
    defaultReason: "Account blocked by administration.",
    label: "blocked",
  },
  under_review: {
    status: "under_review",
    defaultReason: "Account placed under review by administration.",
    label: "placed under review",
  },
};

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    }

    const ip = getClientIp(request);
    const rate = checkRateLimit(`admin-user-action:${ip}`, 30, 60 * 1000);
    if (!rate.allowed) {
      return rateLimitResponse(rate.retryAfterSec, "Too many admin actions. Please slow down.");
    }

    const admin = await getMasterAdminIdentity();
    if (!admin) {
      return NextResponse.json({ error: "Access denied. Master administration session required." }, { status: 403 });
    }

    const body = await readJson(request, 8_000);
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const action = body.action as ModerationAction;
    const message = typeof body.message === "string" ? body.message.trim().slice(0, 1000) : "";

    if (!validId(userId) || !ALLOWED_ACTIONS.includes(action)) {
      return NextResponse.json({ error: "Invalid user ID or action." }, { status: 400 });
    }

    const db = getDb();
    const existing = await db
      .select({ id: users.id, displayName: users.displayName, email: users.email, organizationId: users.organizationId })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!existing[0]) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    const now = new Date();
    const audit = () => recordAudit({
      event: `user_${action}`, actor: admin, request, userId, organizationId: existing[0].organizationId,
      email: existing[0].email, detail: message || null,
    });

    if (action === "suspend" || action === "block" || action === "under_review") {
      const config = MODERATION_STATUS_MAP[action];
      const deletedTokens = await withTransaction(async (tx) => {
        await tx
          .update(users)
          .set({
            accountStatus: config.status,
            isActive: false,
            moderationReason: message || config.defaultReason,
            moderatedAt: now,
            updatedAt: now,
          })
          .where(eq(users.id, userId));

        return tx
          .delete(sessions)
          .where(eq(sessions.userId, userId))
          .returning({ tokenHash: sessions.tokenHash });
      });

      for (const row of deletedTokens) {
        invalidateSessionCache(row.tokenHash);
      }
      await audit();

      return NextResponse.json({
        ok: true,
        message: `${existing[0].displayName} has been ${config.label} and signed out from ${deletedTokens.length} active session(s).`,
      });
    }

    if (action === "restore") {
      await db
        .update(users)
        .set({
          accountStatus: "active",
          isActive: true,
          moderationReason: null,
          moderatedAt: null,
          updatedAt: now,
        })
        .where(eq(users.id, userId));

      await audit();
      return NextResponse.json({
        ok: true,
        message: `${existing[0].displayName}'s account has been restored to active.`,
      });
    }

    if (action === "revoke_sessions") {
      const deletedTokens = await db
        .delete(sessions)
        .where(eq(sessions.userId, userId))
        .returning({ tokenHash: sessions.tokenHash });

      for (const row of deletedTokens) {
        invalidateSessionCache(row.tokenHash);
      }

      await audit();
      return NextResponse.json({
        ok: true,
        message: `Revoked ${deletedTokens.length} active session(s) for ${existing[0].displayName}.`,
      });
    }

    if (action === "send_notice") {
      if (!message) {
        return NextResponse.json({ error: "Notice message cannot be empty." }, { status: 400 });
      }
      await db
        .update(users)
        .set({
          adminNotice: message,
          adminNoticeAt: now,
          adminNoticeReadAt: null,
          updatedAt: now,
        })
        .where(eq(users.id, userId));

      await audit();
      return NextResponse.json({
        ok: true,
        message: `Notice sent to ${existing[0].displayName}.`,
      });
    }

    // clear_notice
    await db
      .update(users)
      .set({
        adminNotice: null,
        adminNoticeAt: null,
        adminNoticeReadAt: null,
        updatedAt: now,
      })
      .where(eq(users.id, userId));

    await audit();
    return NextResponse.json({
      ok: true,
      message: `Notice cleared for ${existing[0].displayName}.`,
    });
  } catch (error) {
    console.error("Admin user action error:", error);
    return NextResponse.json({ error: "Failed to process user action." }, { status: 500 });
  }
}
