import { createHmac, randomInt, timingSafeEqual } from "crypto";
import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { sendOtpEmail, type OtpPurpose } from "@/lib/mailer";
import { emailOtps } from "@/lib/schema";

const OTP_TTL_MS = 10 * 60 * 1000;

function getOtpSecret(): string {
  const secret = (process.env.SESSION_SECRET || "").trim();
  if (process.env.NODE_ENV === "production" && !secret) {
    throw new Error("SESSION_SECRET must be configured in production");
  }
  return secret || "dovrixa-local-dev-otp-secret";
}

const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;

/** Fingerprint of the current password hash: once the password changes, outstanding reset tokens stop working. */
export function passwordVersion(passwordHash: string | null | undefined): string {
  return createHmac("sha256", getOtpSecret()).update(`pw-version:${passwordHash ?? ""}`).digest("base64url").slice(0, 22);
}

export function createPasswordResetToken(email: string, passwordHash: string | null | undefined): string {
  const normalized = email.trim().toLowerCase();
  const exp = Date.now() + RESET_TOKEN_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ email: normalized, exp, pwv: passwordVersion(passwordHash) }), "utf8").toString("base64url");
  const sig = createHmac("sha256", getOtpSecret()).update(`pw-reset:${payload}`).digest("base64url");
  return `${payload}.${sig}`;
}

/**
 * Verifies signature and expiry. The caller must also check `pwv` against `passwordVersion(currentHash)`
 * so a token can only be used once (the password change invalidates it).
 */
export function verifyPasswordResetToken(token: string | undefined | null): { email: string; pwv: string } | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = createHmac("sha256", getOtpSecret()).update(`pw-reset:${payload}`).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      email?: unknown;
      exp?: unknown;
      pwv?: unknown;
    };
    if (typeof parsed.email !== "string" || typeof parsed.exp !== "number" || typeof parsed.pwv !== "string") return null;
    if (parsed.exp <= Date.now()) return null;
    return { email: parsed.email, pwv: parsed.pwv };
  } catch {
    return null;
  }
}

export function generateOtpCode(): string {
  return randomInt(100_000, 1_000_000).toString();
}

export function hashOtpCode(email: string, purpose: OtpPurpose, code: string): string {
  return createHmac("sha256", getOtpSecret())
    .update(`${email.toLowerCase()}:${purpose}:${code}`)
    .digest("hex");
}

export function isValidOtpFormat(code: unknown): code is string {
  return typeof code === "string" && /^\d{6}$/.test(code.trim());
}

export async function createAndSendOtp(params: {
  email: string;
  purpose: OtpPurpose;
  ipAddress: string | null;
}) {
  const email = params.email.trim().toLowerCase();
  const db = getDb();
  const code = generateOtpCode();
  const codeHash = hashOtpCode(email, params.purpose, code);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS);

  await db
    .update(emailOtps)
    .set({ consumedAt: now })
    .where(and(eq(emailOtps.email, email), eq(emailOtps.purpose, params.purpose), isNull(emailOtps.consumedAt)));

  const inserted = await db
    .insert(emailOtps)
    .values({
      email,
      purpose: params.purpose,
      codeHash,
      expiresAt,
      ipAddress: params.ipAddress,
    })
    .returning({ id: emailOtps.id });

  try {
    await sendOtpEmail({
      to: email,
      code,
      purpose: params.purpose,
      expiresMinutes: 10,
    });
  } catch (error) {
    if (inserted[0]?.id) {
      try {
        await db.delete(emailOtps).where(eq(emailOtps.id, inserted[0].id));
      } catch {
        // best-effort cleanup when SMTP send fails
      }
    }
    throw error;
  }
}

export async function verifyAndConsumeOtp(params: {
  email: string;
  purpose: OtpPurpose;
  code: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const email = params.email.trim().toLowerCase();
  const code = params.code.trim();
  if (!isValidOtpFormat(code)) {
    return { ok: false, error: "Enter the 6-digit OTP code sent to your email." };
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(emailOtps)
    .where(and(eq(emailOtps.email, email), eq(emailOtps.purpose, params.purpose), isNull(emailOtps.consumedAt)))
    .orderBy(desc(emailOtps.createdAt))
    .limit(1);

  const record = rows[0];
  if (!record) {
    return { ok: false, error: "No active OTP found. Please request a new verification code." };
  }

  const now = new Date();
  if (record.expiresAt <= now) {
    await db.update(emailOtps).set({ consumedAt: now }).where(eq(emailOtps.id, record.id));
    return { ok: false, error: "This OTP has expired. Please request a new verification code." };
  }

  // Count the attempt before checking the code, in one atomic statement, so parallel guesses
  // can never get more tries than maxAttempts.
  const claimed = await db
    .update(emailOtps)
    .set({ attempts: sql`${emailOtps.attempts} + 1` })
    .where(and(eq(emailOtps.id, record.id), isNull(emailOtps.consumedAt), lt(emailOtps.attempts, emailOtps.maxAttempts)))
    .returning({ attempts: emailOtps.attempts });
  if (!claimed[0]) {
    return { ok: false, error: "Too many incorrect OTP attempts. Please request a new code." };
  }

  const expectedHash = Buffer.from(record.codeHash, "hex");
  const candidateHash = Buffer.from(hashOtpCode(email, params.purpose, code), "hex");
  const matches = expectedHash.length === candidateHash.length && timingSafeEqual(expectedHash, candidateHash);

  if (!matches) {
    const nextAttempts = claimed[0].attempts;
    const remaining = Math.max(0, record.maxAttempts - nextAttempts);
    return {
      ok: false,
      error:
        remaining > 0
          ? `Invalid OTP code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`
          : "Too many incorrect OTP attempts. Please request a new code.",
    };
  }

  const consumed = await db
    .update(emailOtps)
    .set({ consumedAt: now })
    .where(and(eq(emailOtps.id, record.id), isNull(emailOtps.consumedAt)))
    .returning({ id: emailOtps.id });
  return consumed[0] ? { ok: true } : { ok: false, error: "This code was already used. Please request a new code." };
}
