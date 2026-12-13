import { NextRequest, NextResponse } from "next/server";
import { and, eq, or, sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { users, workspaceInvitations } from "@/lib/schema";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rate = checkRateLimit(`user-find:${currentUser.id}`, 25, 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { found: false, error: `Search rate limit reached. Please wait ${rate.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("query")?.trim();

    if (!query || query.length < 2 || query.length > 180) {
      return NextResponse.json({ found: false, error: "Please enter an Email or User ID." }, { status: 400 });
    }

    const db = getDb();
    const cleanQuery = query.toLowerCase();

    const foundUsers = await db
      .select({
        id: users.id,
        displayName: users.displayName,
        email: users.email,
        dvaId: users.dvaId,
        avatarColor: users.avatarColor,
        avatarUrl: users.avatarUrl,
        organizationId: users.organizationId,
      })
      .from(users)
      .where(
        and(
          eq(users.isActive, true),
          or(
            sql`lower(${users.email}) = ${cleanQuery}`,
            sql`lower(${users.dvaId}) = ${cleanQuery}`
          )
        )
      )
      .limit(1);

    const user = foundUsers[0];
    if (!user) {
      return NextResponse.json({ found: false });
    }

    const isAlreadyMember = user.organizationId === currentUser.organizationId;

    const pendingInvites = await db
      .select({ id: workspaceInvitations.id })
      .from(workspaceInvitations)
      .where(
        and(
          eq(workspaceInvitations.organizationId, currentUser.organizationId),
          eq(workspaceInvitations.receiverUserId, user.id),
          eq(workspaceInvitations.status, "pending")
        )
      )
      .limit(1);

    const hasPendingInvitation = pendingInvites.length > 0;

    return NextResponse.json({
      found: true,
      user: {
        id: user.id,
        displayName: user.displayName,
        email: user.email,
        dvaId: user.dvaId,
        avatarColor: user.avatarColor,
        avatarUrl: user.avatarUrl,
        isAlreadyMember,
        hasPendingInvitation,
        isSelf: user.id === currentUser.id,
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("User search error:", error);
    return NextResponse.json({ error: "Failed to search user." }, { status: 500 });
  }
}
