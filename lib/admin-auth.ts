import { createHmac, randomBytes } from "crypto";
import { cookies } from "next/headers";
import { compare } from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { users } from "./schema";
import { safeCompare } from "./security";

const ADMIN_COOKIE_NAME = "dovrixa_master_admin_session";
const IS_PROD = process.env.NODE_ENV === "production";
const CONFIGURED_MASTER_KEY = (process.env.MASTER_ADMIN_KEY || "").trim();
// Values that were ever published in this repository (README/.env.example/dev fallback) are never accepted in production.
const PUBLISHED_MASTER_KEYS = new Set(["admin@dovrixa2026", "replace-with-a-long-random-secret"]);
// Never fall back to a hardcoded password in production, and require a long, unpublished key.
const ACTIVE_MASTER_KEY = IS_PROD
  ? CONFIGURED_MASTER_KEY.length >= 20 && !PUBLISHED_MASTER_KEYS.has(CONFIGURED_MASTER_KEY)
    ? CONFIGURED_MASTER_KEY
    : ""
  : CONFIGURED_MASTER_KEY || "admin@dovrixa2026";
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours strict TTL

// Platform owner emails who can log in with their own account password.
// Configure as a comma-separated list in PLATFORM_OWNER_EMAILS (kept out of source code).
const PLATFORM_OWNER_EMAILS = (process.env.PLATFORM_OWNER_EMAILS || process.env.MASTER_ADMIN_EMAIL || "")
  .split(",")
  .map((email) => email.trim().toLowerCase())
  .filter((email) => email.includes("@"));

function getSigningSecret(): string {
  const sessionSecret = (process.env.SESSION_SECRET || "").trim();
  if (IS_PROD && !sessionSecret) {
    throw new Error("SESSION_SECRET must be configured in production");
  }
  return `${sessionSecret || "dovrixa-dev-hmac-secret"}.${ACTIVE_MASTER_KEY || "owner-only"}.admin_v2`;
}

function signPayload(payloadB64: string): string {
  return createHmac("sha256", getSigningSecret()).update(payloadB64).digest("hex");
}

export async function createMasterAdminSession(identity: string) {
  const store = await cookies();
  const payload = {
    sub: identity,
    exp: Date.now() + SESSION_TTL_MS,
    nonce: randomBytes(16).toString("hex"),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signPayload(payloadB64);
  const token = `${payloadB64}.${signature}`;

  store.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export async function destroyMasterAdminSession() {
  const store = await cookies();
  store.delete(ADMIN_COOKIE_NAME);
}

export async function isMasterAdminAuthenticated(): Promise<boolean> {
  return Boolean(await getMasterAdminIdentity());
}

/** Who is signed in to the admin panel, or null. */
export async function getMasterAdminIdentity(): Promise<string | null> {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, signature] = parts;
  if (!payloadB64 || !signature) return null;

  const expectedSig = signPayload(payloadB64);
  if (!safeCompare(signature, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
      sub?: string;
      exp?: number;
    };
    if (!parsed.sub || typeof parsed.exp !== "number" || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed.sub;
  } catch {
    return null;
  }
}

export async function verifyMasterAdminLogin(
  identifier: string,
  password?: string
): Promise<{ success: boolean; error?: string; identity?: string }> {
  const cleanEmail = identifier.trim().toLowerCase();
  const cleanPass = password?.trim() || "";

  // 1. Platform owner email & own account password
  if (PLATFORM_OWNER_EMAILS.includes(cleanEmail) && cleanPass) {
    const db = getDb();
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);

    const user = rows[0];
    if (
      user &&
      user.isActive &&
      user.accountStatus === "active" &&
      user.passwordHash &&
      (await compare(cleanPass, user.passwordHash))
    ) {
      return { success: true, identity: `${user.displayName} (Company Owner)` };
    }
  }

  // 2. Username "admin" + master key in the password field only (constant-time; disabled in prod if the key is weak or unset)
  if (ACTIVE_MASTER_KEY && cleanEmail === "admin" && cleanPass && safeCompare(cleanPass, ACTIVE_MASTER_KEY)) {
    return { success: true, identity: "Super Admin (Master Key)" };
  }

  return { success: false, error: "Invalid master administrator credentials." };
}
