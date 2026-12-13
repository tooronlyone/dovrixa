import { hash } from "bcryptjs";
import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { validPassword } from "@/lib/accounts";
import { recordAudit } from "@/lib/audit";
import { invalidateSessionCache } from "@/lib/auth";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { passwordVersion, verifyPasswordResetToken } from "@/lib/otp";
import { checkPersistentRateLimit } from "@/lib/persistent-rate-limit";
import { readJson, sameOrigin } from "@/lib/request";
import { sessions, users } from "@/lib/schema";
import { getIpAddress } from "@/lib/visitors";

const PW_RESET_COOKIE = "dovrixa_pw_reset";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);

    const clientIp = getIpAddress(request);
    const ipRate = await checkPersistentRateLimit(`reset-pw-ip:${clientIp}`, 10, 15 * 60 * 1000);
    if (!ipRate.allowed) {
      return errorResponse(`Too many password reset attempts. Try again in ${ipRate.retryAfterSec}s.`, 429);
    }

    const tokenCookie = request.cookies.get(PW_RESET_COOKIE)?.value;
    const verified = verifyPasswordResetToken(tokenCookie);
    if (!verified) {
      return errorResponse("Your verification session has expired. Please verify your OTP again.", 401);
    }

    const body = await readJson(request, 8_000);
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
    const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword : "";
    const logoutAllDevices = body.logoutAllDevices === true;

    if (!validPassword(newPassword)) {
      return errorResponse("New password must be 8–72 characters and include a letter and number.");
    }
    if (newPassword !== confirmPassword) {
      return errorResponse("Passwords do not match. Please enter the same password twice.");
    }

    const db = getDb();
    const found = await db
      .select({ id: users.id, displayName: users.displayName, organizationId: users.organizationId, accountStatus: users.accountStatus, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, verified.email))
      .limit(1);

    const user = found[0];
    if (!user) return errorResponse("No account found with this email address.", 404);
    // One-time use: the token is bound to the password it was issued for.
    if (verified.pwv !== passwordVersion(user.passwordHash)) {
      return errorResponse("This password reset link has already been used. Please verify your OTP again.", 401);
    }
    if (
      user.accountStatus === "suspended" ||
      user.accountStatus === "blocked" ||
      user.accountStatus === "under_review"
    ) {
      const label = user.accountStatus === "under_review" ? "under review" : user.accountStatus;
      return errorResponse(`This account is ${label}. Contact Dovrixa administration.`, 403);
    }

    await db
      .update(users)
      .set({
        passwordHash: await hash(newPassword, 12),
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    await recordAudit({ event: "password_reset", actor: user.displayName, request, userId: user.id, organizationId: user.organizationId, email: verified.email });

    if (logoutAllDevices) {
      const removed = await db.delete(sessions).where(eq(sessions.userId, user.id)).returning({ tokenHash: sessions.tokenHash });
      for (const row of removed) invalidateSessionCache(row.tokenHash);
    }

    const response = NextResponse.json({
      ok: true,
      email: verified.email,
      loggedOutAll: logoutAllDevices,
      message: logoutAllDevices
        ? "Password updated and signed out from all devices. You can now sign in."
        : "Password updated successfully. You can now sign in with your new password.",
    });

    response.cookies.set(PW_RESET_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });

    return response;
  } catch (error) {
    return serverError(error);
  }
}
