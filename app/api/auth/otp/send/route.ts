import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { normalizeEmail, validEmail } from "@/lib/accounts";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import type { OtpPurpose } from "@/lib/mailer";
import { createAndSendOtp } from "@/lib/otp";
import { checkPersistentRateLimit } from "@/lib/persistent-rate-limit";
import { readJson, sameOrigin } from "@/lib/request";
import { users } from "@/lib/schema";
import { getIpAddress } from "@/lib/visitors";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);

    const clientIp = getIpAddress(request);
    const ipRate = await checkPersistentRateLimit(`otp-send-ip:${clientIp}`, 12, 15 * 60 * 1000);
    if (!ipRate.allowed) {
      return errorResponse(`Too many OTP requests. Please wait ${ipRate.retryAfterSec}s.`, 429);
    }

    const body = await readJson(request, 8_000);
    const email = normalizeEmail(body.email);
    const purpose: OtpPurpose | null =
      body.purpose === "register" || body.purpose === "reset_password" ? body.purpose : null;

    if (!validEmail(email)) return errorResponse("Enter a valid email address.");
    if (!purpose) return errorResponse("Invalid OTP purpose.");

    const emailRate = await checkPersistentRateLimit(`otp-send-email:${purpose}:${email}`, 5, 15 * 60 * 1000);
    if (!emailRate.allowed) {
      return errorResponse(`Too many OTP requests for this email. Try again in ${emailRate.retryAfterSec}s.`, 429);
    }

    const db = getDb();
    const existing = await db
      .select({ id: users.id, accountStatus: users.accountStatus })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (purpose === "register" && existing[0]) {
      return errorResponse("An account with this email already exists.", 409);
    }

    if (purpose === "reset_password") {
      if (!existing[0]) {
        return errorResponse("No account found with this email address.", 404);
      }
      if (
        existing[0].accountStatus === "suspended" ||
        existing[0].accountStatus === "blocked" ||
        existing[0].accountStatus === "under_review"
      ) {
        const label = existing[0].accountStatus === "under_review" ? "under review" : existing[0].accountStatus;
        return errorResponse(`This account is ${label}. Contact Dovrixa administration.`, 403);
      }
    }

    await createAndSendOtp({
      email,
      purpose,
      ipAddress: clientIp,
    });

    return NextResponse.json({
      ok: true,
      message: "OTP sent to your email address.",
      expiresInSeconds: 600,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("SMTP is not configured")) {
      return errorResponse(message, 503);
    }
    if (message.includes("Invalid login") || message.includes("535-5.7.8") || message.includes("EAUTH")) {
      console.error("SMTP auth error:", error);
      return errorResponse("SMTP authentication failed. Please check SMTP_USER and SMTP_PASS in .env.local.", 502);
    }
    return serverError(error);
  }
}
