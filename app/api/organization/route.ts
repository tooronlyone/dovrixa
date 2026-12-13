import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { organizations } from "@/lib/schema";
import { errorResponse, serverError } from "@/lib/api";
import { readJson, sameOrigin } from "@/lib/request";
import { verifyAvatarDataUrl } from "@/lib/security";

export async function PATCH(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);
    if (!currentUser.isAdmin) return errorResponse("Only workspace owners can edit workspace settings.", 403);

    const body = await readJson(request, 5_000_000);
    const update: { name?: string; avatarUrl?: string | null; updatedAt: Date } = {
      updatedAt: new Date(),
    };

    if ("name" in body) {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (name.length < 2 || name.length > 140) {
        return errorResponse("Workspace name must be between 2 and 140 characters.");
      }
      update.name = name;
    }

    if ("avatarUrl" in body) {
      if (body.avatarUrl === null || body.avatarUrl === "") {
        update.avatarUrl = null;
      } else if (typeof body.avatarUrl === "string") {
        const check = verifyAvatarDataUrl(body.avatarUrl);
        if (!check.valid) {
          return errorResponse(check.error || "Invalid workspace photo format.");
        }
        update.avatarUrl = body.avatarUrl.trim();
      }
    }

    if (!("name" in update) && !("avatarUrl" in update)) {
      return errorResponse("No workspace changes provided.");
    }

    const updated = await getDb()
      .update(organizations)
      .set(update)
      .where(eq(organizations.id, currentUser.organizationId))
      .returning({
        id: organizations.id,
        name: organizations.name,
        avatarUrl: organizations.avatarUrl,
      });

    return NextResponse.json({ ok: true, organization: updated[0] });
  } catch (error) {
    return serverError(error);
  }
}
