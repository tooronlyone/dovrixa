import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { sameOrigin } from "@/lib/request";
import { users } from "@/lib/schema";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);

    await getDb()
      .update(users)
      .set({ adminNoticeReadAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, currentUser.id));

    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverError(error);
  }
}
