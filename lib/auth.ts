import { createHash, randomBytes } from "crypto";
import { cookies, headers } from "next/headers";
import { and, eq, gt } from "drizzle-orm";
import { getDb } from "./db";
import { organizations, sessions, subscriptions, users } from "./schema";
import { normalizePlan } from "./plans";
import { expireOverdueSubscriptions } from "./subscriptions";
import { parseUserAgentInfo } from "./visitor-intelligence";

const COOKIE_NAME = "orvexa_session";
const SESSION_DAYS = 14;
const AUTH_CACHE_MS = 30_000;
const authIdCache = new Map<string, { userId: string; validUntil: number }>();

function hashToken(token: string) {
  if (process.env.NODE_ENV === "production" && !process.env.SESSION_SECRET) {
    throw new Error("SESSION_SECRET must be configured in production");
  }
  return createHash("sha256")
    .update(`${token}.${process.env.SESSION_SECRET ?? "orvexa-local-session"}`)
    .digest("hex");
}

export async function getCurrentSessionTokenHash() {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  return token ? hashToken(token) : null;
}

export function invalidateSessionCache(tokenHash: string) {
  authIdCache.delete(tokenHash);
}

async function readRequestDeviceMeta() {
  try {
    const hdrs = await headers();
    const userAgent = (hdrs.get("user-agent") || "").slice(0, 500);
    const cfIp = hdrs.get("cf-connecting-ip");
    const forwarded = hdrs.get("x-forwarded-for");
    const realIp = hdrs.get("x-real-ip");
    const ipAddress = (cfIp || (forwarded ? forwarded.split(",")[0] : "") || realIp || "").trim().slice(0, 64) || null;
    const parsed = parseUserAgentInfo(userAgent);
    return {
      deviceType: parsed.deviceType,
      browser: parsed.browser,
      os: parsed.os,
      ipAddress,
      userAgent: userAgent || null,
    };
  } catch {
    return {
      deviceType: "desktop" as const,
      browser: "Unknown",
      os: "Unknown",
      ipAddress: null,
      userAgent: null,
    };
  }
}

export async function createSession(userId: string) {
  const db = getDb();
  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const meta = await readRequestDeviceMeta();
  await db.insert(sessions).values({
    tokenHash,
    userId,
    expiresAt,
    deviceType: meta.deviceType,
    browser: meta.browser,
    os: meta.os,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    lastSeenAt: new Date(),
  });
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
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(
      eq(sessions.tokenHash, tokenHash),
      gt(sessions.expiresAt, new Date()),
      eq(users.isActive, true),
      eq(users.accountStatus, "active"),
    ))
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
  const tokenHash = hashToken(token);
  const db = getDb();
  const rows = await db
    .select({
      sessionLastSeenAt: sessions.lastSeenAt,
      sessionBrowser: sessions.browser,
      id: users.id,
      organizationId: users.organizationId,
      organizationName: organizations.name,
      organizationPlan: organizations.plan,
      organizationCustomAiLimit: organizations.customAiLimit,
      organizationCustomPeopleLimit: organizations.customPeopleLimit,
      organizationDowngradedAt: organizations.downgradedAt,
      organizationAvatarUrl: organizations.avatarUrl,
      subscriptionEndsAt: subscriptions.endsAt,
      displayName: users.displayName,
      email: users.email,
      phone: users.phone,
      dvaId: users.dvaId,
      authProvider: users.authProvider,
      avatarColor: users.avatarColor,
      avatarUrl: users.avatarUrl,
      role: users.role,
      memberType: users.memberType,
      isAdmin: users.isAdmin,
      isActive: users.isActive,
      accountStatus: users.accountStatus,
      moderationReason: users.moderationReason,
      adminNotice: users.adminNotice,
      adminNoticeAt: users.adminNoticeAt,
      adminNoticeReadAt: users.adminNoticeReadAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(organizations, eq(organizations.id, users.organizationId))
    .leftJoin(
      subscriptions,
      and(eq(subscriptions.organizationId, organizations.id), eq(subscriptions.status, "active")),
    )
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const user = rows[0];
  if (!user?.isActive || user.accountStatus !== "active" || !user.organizationId) return null;

  // Throttled update of session lastSeenAt (every 5 minutes) and backfill missing device info
  const nowMs = Date.now();
  if (!user.sessionLastSeenAt || nowMs - user.sessionLastSeenAt.getTime() > 5 * 60 * 1000 || !user.sessionBrowser) {
    const meta = !user.sessionBrowser ? await readRequestDeviceMeta() : null;
    await db
      .update(sessions)
      .set({
        lastSeenAt: new Date(nowMs),
        ...(meta ? { deviceType: meta.deviceType, browser: meta.browser, os: meta.os, ipAddress: meta.ipAddress, userAgent: meta.userAgent } : {}),
      })
      .where(eq(sessions.tokenHash, tokenHash))
      .catch(() => {});
  }

  let effectivePlan = normalizePlan(user.organizationPlan);
  let downgradedAt = user.organizationDowngradedAt ?? null;
  if (user.subscriptionEndsAt && user.subscriptionEndsAt.getTime() <= Date.now()) {
    await expireOverdueSubscriptions(user.organizationId);
    effectivePlan = "free";
    downgradedAt = user.subscriptionEndsAt;
  }

  return {
    ...user,
    organizationId: user.organizationId,
    organizationPlan: effectivePlan,
    organizationCustomAiLimit: effectivePlan === "custom_agency" ? user.organizationCustomAiLimit : null,
    organizationCustomPeopleLimit: effectivePlan === "custom_agency" ? user.organizationCustomPeopleLimit : null,
    organizationDowngradedAt: downgradedAt,
  };
}

export type SafeUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
