import { hash } from "bcryptjs";
import { eq, or } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { normalizeEmail, normalizePhone, organizationSlug, validEmail, validPassword, generateRandomDvaId } from "@/lib/accounts";
import { recordAudit, recordTermsAcceptance } from "@/lib/audit";
import { createSession } from "@/lib/auth";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { isValidOtpFormat, verifyAndConsumeOtp } from "@/lib/otp";
import { checkPersistentRateLimit } from "@/lib/persistent-rate-limit";
import { organizations, users } from "@/lib/schema";
import { readJson, sameOrigin } from "@/lib/request";
import { VISITOR_COOKIE_NAME, linkVisitorToUser } from "@/lib/visitor-intelligence";
import { getIpAddress, recordVisitorVisit } from "@/lib/visitors";

export async function POST(request: NextRequest) {
  let organizationId: string | null = null;
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);

    const clientIp = getIpAddress(request);
    const rate = await checkPersistentRateLimit(`register-ip:${clientIp}`, 6, 60 * 60 * 1000);
    if (!rate.allowed) {
      return errorResponse(`Too many registration attempts from this network. Please wait ${rate.retryAfterSec}s.`, 429);
    }

    const body = await readJson(request, 16_000);
    const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    const organizationName = typeof body.organizationName === "string" ? body.organizationName.trim() : "";
    const email = normalizeEmail(body.email);
    const phone = normalizePhone(body.phone);
    const password = typeof body.password === "string" ? body.password : "";
    const otp = typeof body.otp === "string" ? body.otp.trim() : "";
    const acceptedTerms = body.acceptedTerms === true;

    if (!acceptedTerms) {
      return errorResponse("You must read and agree to the Dovrixa & D-HAG Terms & Conditions to create an account.");
    }
    if (displayName.length < 2 || displayName.length > 120) return errorResponse("Name must be 2–120 characters.");
    if (organizationName.length < 2 || organizationName.length > 140) return errorResponse("Organization name must be 2–140 characters.");
    if (!validEmail(email)) return errorResponse("Enter a valid email address.");
    if (!phone) return errorResponse("Enter a valid phone / WhatsApp number with country code.");
    if (!validPassword(password)) return errorResponse("Password must be 8–72 characters and include a letter and number.");
    if (!isValidOtpFormat(otp)) return errorResponse("Enter the 6-digit OTP code sent to your email.");

    const db = getDb();
    const existing = await db.select({ id: users.id }).from(users).where(or(eq(users.email, email), eq(users.phone, phone))).limit(1);
    if (existing[0]) return errorResponse("An account with this email or phone already exists.", 409);

    const otpResult = await verifyAndConsumeOtp({ email, purpose: "register", code: otp });
    if (!otpResult.ok) return errorResponse(otpResult.error, 400);

    const organization = await db.insert(organizations).values({
      name: organizationName,
      slug: organizationSlug(organizationName),
    }).returning({ id: organizations.id, name: organizations.name });
    organizationId = organization[0].id;

    const userAgent = request.headers.get("user-agent") || null;

    let userDvaId = generateRandomDvaId();
    const existingCode = await db.select({ id: users.id }).from(users).where(eq(users.dvaId, userDvaId)).limit(1);
    if (existingCode[0]) userDvaId = `DVA_${Math.floor(1000 + Math.random() * 89000)}`;

    const created = await db.insert(users).values({
      organizationId,
      displayName,
      email,
      phone,
      dvaId: userDvaId,
      passwordHash: await hash(password, 12),
      authProvider: "password",
      role: "Owner",
      memberType: "person",
      isAdmin: true,
      isActive: true,
      avatarColor: "violet",
      lastIp: clientIp,
      registrationIp: clientIp,
    }).returning({ id: users.id });

    // Without this record there is no proof the Terms were accepted, so a failure here undoes the signup.
    await recordTermsAcceptance({ request, userId: created[0].id, email, source: "signup", marketingOptIn: body.marketingOptIn === true });
    await recordAudit({ event: "account_created", actor: displayName, request, userId: created[0].id, organizationId, email });

    await recordVisitorVisit({
      ip: clientIp,
      userAgent,
      path: "/login",
      userId: created[0].id,
    });
    await linkVisitorToUser(request.cookies.get(VISITOR_COOKIE_NAME)?.value, created[0].id);

    await createSession(created[0].id);
    return NextResponse.json({ ok: true, organization: organization[0] }, { status: 201 });
  } catch (error) {
    if (organizationId) {
      try { await getDb().delete(organizations).where(eq(organizations.id, organizationId)); } catch { /* best-effort signup rollback */ }
    }
    return serverError(error);
  }
}
