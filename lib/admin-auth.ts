import { createHmac, randomBytes } from "crypto";
import { cookies } from "next/headers";
import { compare } from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { users } from "./schema";
import { safeCompare } from "./security";

export const ADMIN_COOKIE_NAME = "dovrixa_master_admin_session";
const IS_PROD = process.env.NODE_ENV === "production";
// Values that were ever published in this repository (README/.env.example/dev fallback) are never accepted in production.
const PUBLISHED_MASTER_KEYS = new Set(["admin@dovrixa2026", "replace-with-a-long-random-secret"]);
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours strict TTL

function getActiveMasterKey(): string {
  const configured = (process.env.MASTER_ADMIN_KEY || "").trim();
  if (IS_PROD) {
    return configured.length >= 20 && !PUBLISHED_MASTER_KEYS.has(configured) ? configured : "";
  }
  return configured || "admin@dovrixa2026";
}

function getMasterAdminUsername(): string {
  return (
    process.env.MASTER_ADMIN_USERNAME ||
    process.env.MASTER_ADMIN_EMAIL ||
    "admin"
  )
    .trim()
    .toLowerCase();
}

function getPlatformOwnerEmails(): string[] {
  return (process.env.PLATFORM_OWNER_EMAILS || process.env.MASTER_ADMIN_EMAIL || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.includes("@"));
}

function getSigningSecret(): string {
  const sessionSecret = (process.env.SESSION_SECRET || "").trim();
  if (IS_PROD && !sessionSecret) {
    throw new Error("SESSION_SECRET must be configured in production");
  }
  return `${sessionSecret || "dovrixa-dev-hmac-secret"}.${getActiveMasterKey() || "owner-only"}.admin_v2`;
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

export function parseMasterAdminToken(token: string | null | undefined): string | null {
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

export function getCookieValueFromHeader(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const prefix = `${name}=`;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

/** Who is signed in to the admin panel, or null. */
export async function getMasterAdminIdentity(): Promise<string | null> {
  const store = await cookies();
  return parseMasterAdminToken(store.get(ADMIN_COOKIE_NAME)?.value);
}

export async function verifyMasterAdminLogin(
  identifier: string,
  password?: string
): Promise<{ success: boolean; error?: string; identity?: string }> {
  const cleanEmail = identifier.trim().toLowerCase();
  const cleanPass = password?.trim() || "";

  const platformOwnerEmails = getPlatformOwnerEmails();
  const activeMasterKey = getActiveMasterKey();
  const masterAdminUsername = getMasterAdminUsername();

  // 1. Platform owner email & own account password
  if (platformOwnerEmails.includes(cleanEmail) && cleanPass) {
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

  // 2. Configured master admin username/email + master key in the password field only (constant-time; disabled in prod if the key is weak or unset)
  if (
    activeMasterKey &&
    masterAdminUsername &&
    cleanEmail === masterAdminUsername &&
    cleanPass &&
    safeCompare(cleanPass, activeMasterKey)
  ) {
    return { success: true, identity: "Super Admin (Master Key)" };
  }

  return { success: false, error: "Invalid master administrator credentials." };
}
