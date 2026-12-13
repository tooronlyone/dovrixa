import { NextRequest, NextResponse } from "next/server";
import { compare } from "bcryptjs";
import { eq, or } from "drizzle-orm";
import { normalizeEmail, normalizePhone } from "@/lib/accounts";
import { errorResponse, serverError } from "@/lib/api";
import { recordAudit } from "@/lib/audit";
import { createBridgeToken } from "@/lib/bridge";
import { getDb } from "@/lib/db";
import { checkPersistentRateLimit } from "@/lib/persistent-rate-limit";
import { readJson } from "@/lib/request";
import { organizations, users } from "@/lib/schema";
import { getIpAddress } from "@/lib/visitors";

export async function POST(request: NextRequest) {
  try {
    const clientIp = getIpAddress(request);
    const ipRate = await checkPersistentRateLimit(`bridge-login-ip:${clientIp}`, 15, 15 * 60 * 1000);
    if (!ipRate.allowed) {
      return errorResponse(`Too many sign-in attempts. Try again in ${ipRate.retryAfterSec}s.`, 429);
    }

    const body = await readJson(request, 16_000);
    const identifier =
      typeof body.identifier === "string"
        ? body.identifier.trim()
        : typeof body.email === "string"
          ? body.email.trim()
          : "";
    const email = normalizeEmail(identifier);
    const phone = normalizePhone(identifier);
    const password = typeof body.password === "string" ? body.password : "";
    if ((!email && !phone) || !password) {
      return errorResponse("Email or phone and password are required.", 400);
    }

    const accountRate = await checkPersistentRateLimit(`bridge-login-acct:${email || phone}`, 8, 15 * 60 * 1000);
    if (!accountRate.allowed) {
      return errorResponse(`Too many attempts for this account. Try again in ${accountRate.retryAfterSec}s.`, 429);
    }

    const conditions = [];
    if (email && email.includes("@")) conditions.push(eq(users.email, email));
    if (phone) conditions.push(eq(users.phone, phone));
    if (conditions.length === 0) {
      return errorResponse("Email, phone or password is incorrect.", 401);
    }

    const db = getDb();
    const found = await db
      .select()
      .from(users)
      .where(conditions.length === 1 ? conditions[0] : or(...conditions))
      .limit(1);

    const user = found[0];
    if (!user || !(await compare(password, user.passwordHash))) {
      if (user) await recordAudit({ event: "login_failed", actor: user.displayName, request, userId: user.id, organizationId: user.organizationId, email: user.email, detail: "Bridge app" });
      return errorResponse("Email, phone or password is incorrect.", 401);
    }
    if (user.accountStatus === "suspended" || user.accountStatus === "blocked" || user.accountStatus === "under_review") {
      const statusLabel = user.accountStatus === "under_review" ? "placed under review" : user.accountStatus;
      const reasonSuffix = user.moderationReason ? ` Reason: ${user.moderationReason}` : "";
      return errorResponse(`Your account has been ${statusLabel} by Dovrixa administration.${reasonSuffix}`, 403);
    }
    if (!user.isActive) {
      return errorResponse("This account is inactive. Contact your workspace owner.", 403);
    }
    if (!user.organizationId) {
      return errorResponse("This account is not linked to a workspace.", 403);
    }
    // Bridge tokens unlock every AI in the workspace, so only workspace admins may sign in to the bridge.
    if (!user.isAdmin) {
      return errorResponse("Only workspace admins can connect the AI bridge.", 403);
    }

    const orgRows = await db
      .select({ id: organizations.id, name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, user.organizationId))
      .limit(1);

    const bridgeToken = createBridgeToken(user.organizationId, user.id);
    await recordAudit({ event: "bridge_login", actor: user.displayName, request, userId: user.id, organizationId: user.organizationId, email: user.email });

    return NextResponse.json(
      {
        ok: true,
        bridgeToken,
        organizationId: user.organizationId,
        organizationName: orgRows[0]?.name || "Dovrixa Workspace",
        user: {
          id: user.id,
          displayName: user.displayName,
          email: user.email,
          role: user.role,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return serverError(error);
  }
}
