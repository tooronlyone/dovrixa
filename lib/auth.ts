import { createHash, randomBytes } from "crypto";
import { cookies } from "next/headers";
import { and, eq, gt } from "drizzle-orm";
import { getDb } from "./db";
import { sessions, users } from "./schema";

const COOKIE_NAME = "dhag_session";
const SESSION_DAYS = 14;
const AUTH_CACHE_MS = 30_000;
const authIdCache = new Map<string, { userId: string; validUntil: number }>();

function hashToken(token: string) {
  return createHash("sha256")
    .update(`${token}.${process.env.SESSION_SECRET ?? "dhag-local-session"}`)
    .digest("hex");
}

export async function getCurrentSessionTokenHash() {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  return token ? hashToken(token) : null;
}

export async function createSession(userId: string) {
  const db = getDb();
  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db.insert(sessions).values({ tokenHash, userId, expiresAt });
  authIdCache.set(tokenHash, { userId, validUntil: Date.now() + AUTH_CACHE_MS });
  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (token && process.env.DATABASE_URL) {
    const tokenHash = hashToken(token);
    authIdCache.delete(tokenHash);
    await getDb().delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }
  store.delete(COOKIE_NAME);
}

export async function getCurrentUserId() {
  if (!process.env.DATABASE_URL) return null;
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;
  const tokenHash = hashToken(token);
  const cached = authIdCache.get(tokenHash);
  if (cached && cached.validUntil > Date.now()) return cached.userId;

  const rows = await getDb().select({ userId: sessions.userId, expiresAt: sessions.expiresAt })
    .from(sessions)
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!rows[0]) {
    authIdCache.delete(tokenHash);
    return null;
  }
  authIdCache.set(tokenHash, {
    userId: rows[0].userId,
    validUntil: Math.min(rows[0].expiresAt.getTime(), Date.now() + AUTH_CACHE_MS),
  });
  return rows[0].userId;
}

export async function getCurrentUser() {
  if (!process.env.DATABASE_URL) return null;
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;
  const db = getDb();
  const rows = await db
    .select({
      id: users.id,
      displayName: users.displayName,
      email: users.email,
      avatarColor: users.avatarColor,
      avatarUrl: users.avatarUrl,
      role: users.role,
      memberType: users.memberType,
      isAdmin: users.isAdmin,
      isActive: users.isActive,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  return rows[0]?.isActive ? rows[0] : null;
}

export type SafeUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
