import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gt, ne } from "drizzle-orm";
import { destroySession, getCurrentSessionTokenHash, getCurrentUser, invalidateSessionCache } from "@/lib/auth";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { readJson, sameOrigin, validId } from "@/lib/request";
import { sessions } from "@/lib/schema";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);

    const currentTokenHash = await getCurrentSessionTokenHash();
    const now = new Date();
    const rows = await getDb()
      .select({
        id: sessions.id,
        tokenHash: sessions.tokenHash,
        deviceType: sessions.deviceType,
        browser: sessions.browser,
        os: sessions.os,
        ipAddress: sessions.ipAddress,
        lastSeenAt: sessions.lastSeenAt,
        createdAt: sessions.createdAt,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .where(and(eq(sessions.userId, currentUser.id), gt(sessions.expiresAt, now)))
      .orderBy(desc(sessions.lastSeenAt), desc(sessions.createdAt));

    return NextResponse.json(
      {
        sessions: rows.map((row) => ({
          id: row.id,
          deviceType: row.deviceType,
          browser: row.browser || "Unknown browser",
          os: row.os || "Unknown OS",
          ipAddress: row.ipAddress || "Unknown IP",
          lastSeenAt: row.lastSeenAt,
          createdAt: row.createdAt,
          expiresAt: row.expiresAt,
          isCurrent: Boolean(currentTokenHash && row.tokenHash === currentTokenHash),
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return serverError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);

    const currentTokenHash = await getCurrentSessionTokenHash();
    const body = await readJson(request, 4_000);
    const sessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : "";
    const revokeOthers = body.revokeOthers === true;
    const revokeAll = body.revokeAll === true;

    const db = getDb();

    if (revokeAll) {
      const deleted = await db
        .delete(sessions)
        .where(eq(sessions.userId, currentUser.id))
        .returning({ tokenHash: sessions.tokenHash });
      for (const row of deleted) {
        invalidateSessionCache(row.tokenHash);
      }
      await destroySession();
      return NextResponse.json({ ok: true, revokedCount: deleted.length, signedOutCurrent: true });
    }

    if (revokeOthers) {
      if (!currentTokenHash) return errorResponse("Unauthorized", 401);
      const deleted = await db
        .delete(sessions)
        .where(and(eq(sessions.userId, currentUser.id), ne(sessions.tokenHash, currentTokenHash)))
        .returning({ tokenHash: sessions.tokenHash });
      for (const row of deleted) {
        invalidateSessionCache(row.tokenHash);
      }
      return NextResponse.json({ ok: true, revokedCount: deleted.length, signedOutCurrent: false });
    }

    if (!validId(sessionId)) {
      return errorResponse("Valid sessionId, revokeOthers, or revokeAll is required.", 400);
    }

    const deleted = await db
      .delete(sessions)
      .where(and(eq(sessions.id, sessionId), eq(sessions.userId, currentUser.id)))
      .returning({ tokenHash: sessions.tokenHash });

    if (!deleted[0]) {
      return errorResponse("Session not found.", 404);
    }

    invalidateSessionCache(deleted[0].tokenHash);
    const signedOutCurrent = Boolean(currentTokenHash && deleted[0].tokenHash === currentTokenHash);
    if (signedOutCurrent) {
      await destroySession();
    }

    return NextResponse.json({ ok: true, revokedCount: 1, signedOutCurrent });
  } catch (error) {
    return serverError(error);
  }
}
