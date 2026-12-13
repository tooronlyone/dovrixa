import { NextRequest, NextResponse } from "next/server";
import { compare } from "bcryptjs";
import { eq, or } from "drizzle-orm";
import { recordAudit } from "@/lib/audit";
import { createSession } from "@/lib/auth";
import { normalizeEmail, normalizePhone } from "@/lib/accounts";
import { getDb } from "@/lib/db";
import { checkPersistentRateLimit } from "@/lib/persistent-rate-limit";
import { users } from "@/lib/schema";
import { errorResponse, serverError } from "@/lib/api";
import { readJson, sameOrigin } from "@/lib/request";
import { VISITOR_COOKIE_NAME, linkVisitorToUser } from "@/lib/visitor-intelligence";
import { getIpAddress, recordVisitorVisit } from "@/lib/visitors";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);

    const clientIp = getIpAddress(request);
    const ipRate = await checkPersistentRateLimit(`login-ip:${clientIp}`, 15, 15 * 60 * 1000);
    if (!ipRate.allowed) {
      return errorResponse(`Too many sign-in attempts. Try again in ${ipRate.retryAfterSec}s.`, 429);
    }

    const body = await readJson(request, 16_000);
    const identifier = typeof body.identifier === "string" ? body.identifier.trim() : typeof body.email === "string" ? body.email.trim() : "";
    const email = normalizeEmail(identifier);
    const phone = normalizePhone(identifier);
    const password = typeof body.password === "string" ? body.password : "";
    if ((!email && !phone) || !password) return errorResponse("Email or phone and password are required.");

    const accountRate = await checkPersistentRateLimit(`login-acct:${email || phone}`, 8, 15 * 60 * 1000);
    if (!accountRate.allowed) {
      return errorResponse(`Too many attempts for this account. Try again in ${accountRate.retryAfterSec}s.`, 429);
    }

    const conditions = [];
    if (email && email.includes("@")) conditions.push(eq(users.email, email));
    if (phone) conditions.push(eq(users.phone, phone));
    if (conditions.length === 0) {
      return errorResponse("Email, phone or password is incorrect.", 401);
    }

    const found = await getDb()
      .select()
      .from(users)
      .where(conditions.length === 1 ? conditions[0] : or(...conditions))
      .limit(1);
    const user = found[0];
    if (!user || !(await compare(password, user.passwordHash))) {
      if (user) await recordAudit({ event: "login_failed", actor: user.displayName, request, userId: user.id, organizationId: user.organizationId, email: user.email });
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

    await createSession(user.id);
    await recordAudit({ event: "login", actor: user.displayName, request, userId: user.id, organizationId: user.organizationId, email: user.email });
    await recordVisitorVisit({
      ip: clientIp,
      userAgent: request.headers.get("user-agent") || null,
      path: "/chat",
      userId: user.id,
    });
    await linkVisitorToUser(request.cookies.get(VISITOR_COOKIE_NAME)?.value, user.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverError(error);
  }
}
