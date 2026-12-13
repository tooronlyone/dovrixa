import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { normalizeEmail, validEmail } from "@/lib/accounts";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { createPasswordResetToken, isValidOtpFormat, verifyAndConsumeOtp } from "@/lib/otp";
import { checkPersistentRateLimit } from "@/lib/persistent-rate-limit";
import { readJson, sameOrigin } from "@/lib/request";
import { users } from "@/lib/schema";
import { getIpAddress } from "@/lib/visitors";

export const PW_RESET_COOKIE = "dovrixa_pw_reset";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);

    const clientIp = getIpAddress(request);
    const ipRate = await checkPersistentRateLimit(`otp-verify-ip:${clientIp}`, 15, 15 * 60 * 1000);
    if (!ipRate.allowed) {
      return errorResponse(`Too many verification attempts. Try again in ${ipRate.retryAfterSec}s.`, 429);
    }

    const body = await readJson(request, 8_000);
    const email = normalizeEmail(body.email);
    const otp = typeof body.otp === "string" ? body.otp.trim() : "";
    const purpose = body.purpose;

    if (purpose !== "reset_password") {
      return errorResponse("Invalid verification purpose.", 400);
    }
    if (!validEmail(email)) return errorResponse("Enter a valid email address.");
    if (!isValidOtpFormat(otp)) return errorResponse("Enter the 6-digit OTP code sent to your email.");

    const db = getDb();
    const found = await db
      .select({ id: users.id, accountStatus: users.accountStatus, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    const user = found[0];
    if (!user) return errorResponse("No account found with this email address.", 404);
    if (
      user.accountStatus === "suspended" ||
      user.accountStatus === "blocked" ||
      user.accountStatus === "under_review"
    ) {
      const label = user.accountStatus === "under_review" ? "under review" : user.accountStatus;
      return errorResponse(`This account is ${label}. Contact Dovrixa administration.`, 403);
    }

    const otpResult = await verifyAndConsumeOtp({
      email,
      purpose: "reset_password",
      code: otp,
    });
    if (!otpResult.ok) {
      return errorResponse(otpResult.error, 400);
    }

    const token = createPasswordResetToken(email, user.passwordHash);
    const response = NextResponse.json({
      ok: true,
      message: "OTP verified. You can now set a new password.",
    });

    response.cookies.set(PW_RESET_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 600,
    });

    return response;
  } catch (error) {
    return serverError(error);
  }
}
