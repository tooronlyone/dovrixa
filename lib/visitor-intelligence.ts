import { randomBytes } from "crypto";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { visitorProfiles, visitorRequests, visitorSessions } from "./schema";
import { isBotUserAgent, recordVisitorVisit } from "./visitors";

export const VISITOR_COOKIE_NAME = "dovrixa_vid";
export const SESSION_COOKIE_NAME = "dovrixa_sid";
export const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes inactivity timeout
export const NOTIFICATION_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type NotificationPayload = {
  type: "welcome_3rd" | "engage_4th";
  title: string;
  message: string;
  showCtas: boolean;
};

export const NOTIFICATION_TEMPLATES: Record<"welcome_3rd" | "engage_4th", NotificationPayload> = {
  welcome_3rd: {
    type: "welcome_3rd",
    title: "Welcome Back! 👋",
    message:
      "We're glad to see you exploring Dovrixa again. Discover how Dovrixa can help you work smarter.",
    showCtas: false,
  },
  engage_4th: {
    type: "engage_4th",
    title: "Enjoying Dovrixa? 😊",
    message:
      "We noticed you've visited us a few times. We'd love to help you get started! Have questions or need assistance? Contact our support team at support@d-hag.com. Create your account and explore everything Dovrixa has to offer.",
    showCtas: true,
  },
};

export function isValidVisitorId(id: string | null | undefined): id is string {
  return typeof id === "string" && /^vis_[a-f0-9]{32,48}$/i.test(id);
}

export function isValidSessionId(id: string | null | undefined): id is string {
  return typeof id === "string" && /^ses_[a-f0-9]{24,48}$/i.test(id);
}

export function generateVisitorId(): string {
  return `vis_${randomBytes(16).toString("hex")}`;
}

export function generateSessionId(): string {
  return `ses_${randomBytes(12).toString("hex")}`;
}

export function parseUserAgentInfo(ua: string | null | undefined): {
  deviceType: "desktop" | "mobile" | "tablet" | "bot";
  browser: string;
  os: string;
  isBot: boolean;
} {
  const raw = (ua || "").trim();
  if (!raw) {
    return { deviceType: "desktop", browser: "Unknown", os: "Unknown", isBot: false };
  }

  const isBot = isBotUserAgent(raw);

  let deviceType: "desktop" | "mobile" | "tablet" | "bot" = "desktop";
  if (isBot) deviceType = "bot";
  else if (/ipad|tablet|playbook|silk/i.test(raw)) deviceType = "tablet";
  else if (/mobile|iphone|ipod|android.*mobile|windows phone/i.test(raw)) deviceType = "mobile";

  let browser = "Other";
  if (isBot) browser = "Bot / Crawler";
  else if (/edg\//i.test(raw)) browser = "Edge";
  else if (/opr\/|opera/i.test(raw)) browser = "Opera";
  else if (/chrome|crios/i.test(raw)) browser = "Chrome";
  else if (/firefox|fxios/i.test(raw)) browser = "Firefox";
  else if (/safari/i.test(raw)) browser = "Safari";

  let os = "Other";
  if (/windows/i.test(raw)) os = "Windows";
  else if (/mac os x|macintosh/i.test(raw)) os = "macOS";
  else if (/iphone|ipad|ipod/i.test(raw)) os = "iOS";
  else if (/android/i.test(raw)) os = "Android";
  else if (/linux/i.test(raw)) os = "Linux";

  return { deviceType, browser, os, isBot };
}

export function getEngagementStatus(profile: {
  userId: string | null;
  totalSessions: number;
  visitedPaths: string;
}): "Registered" | "Highly Engaged" | "Frequently Returning" | "Returning" | "First-Time" {
  if (profile.userId) return "Registered";
  let uniquePages = 1;
  try {
    const parsed = JSON.parse(profile.visitedPaths || "[]");
    if (Array.isArray(parsed)) uniquePages = parsed.length;
  } catch {
    uniquePages = 1;
  }
  if (profile.totalSessions >= 4 && uniquePages >= 3) return "Highly Engaged";
  if (profile.totalSessions >= 3) return "Frequently Returning";
  if (profile.totalSessions === 2) return "Returning";
  return "First-Time";
}

function isInappropriateNotificationPath(path: string): boolean {
  return (
    path.startsWith("/login") ||
    path.startsWith("/admin") ||
    path.startsWith("/api")
  );
}

export async function trackVisitorIntelligence(params: {
  existingVisitorId?: string | null;
  existingSessionId?: string | null;
  ip: string;
  path: string;
  method: string;
  referrer: string | null;
  queryString?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  userAgent: string | null;
  userId: string | null;
  skipRequestInsert?: boolean;
}): Promise<{
  visitorId: string;
  sessionId: string;
  notification: NotificationPayload | null;
}> {
  const db = getDb();
  const now = new Date();
  const uaInfo = parseUserAgentInfo(params.userAgent);
  const cleanPath = (params.path || "/").slice(0, 500);
  const cleanReferrer = params.referrer ? params.referrer.trim().slice(0, 500) : null;
  const cleanQuery = params.queryString ? params.queryString.trim().slice(0, 1000) : null;
  const utmSource = params.utmSource ? params.utmSource.trim().slice(0, 120) : null;
  const utmMedium = params.utmMedium ? params.utmMedium.trim().slice(0, 120) : null;
  const utmCampaign = params.utmCampaign ? params.utmCampaign.trim().slice(0, 160) : null;
  const visitedReg = cleanPath.startsWith("/login");

  const visitorId = isValidVisitorId(params.existingVisitorId) ? params.existingVisitorId : generateVisitorId();
  let sessionId = isValidSessionId(params.existingSessionId) ? params.existingSessionId : "";

  // 1. Load or create visitor profile
  const existingProfiles = await db
    .select()
    .from(visitorProfiles)
    .where(eq(visitorProfiles.visitorId, visitorId))
    .limit(1);

  let profile = existingProfiles[0];
  let isNewSession = false;

  // 2. Check existing session
  const activeSession = sessionId
    ? (
        await db
          .select()
          .from(visitorSessions)
          .where(eq(visitorSessions.sessionId, sessionId))
          .limit(1)
      )[0]
    : undefined;

  if (
    !activeSession ||
    activeSession.visitorId !== visitorId ||
    now.getTime() - activeSession.lastActivityAt.getTime() > SESSION_TIMEOUT_MS
  ) {
    isNewSession = true;
    sessionId = generateSessionId();
  }

  if (!profile) {
    // Brand new anonymous visitor
    const [inserted] = await db
      .insert(visitorProfiles)
      .values({
        visitorId,
        firstSeenAt: now,
        lastSeenAt: now,
        totalSessions: 1,
        totalPageViews: 1,
        lastIp: params.ip,
        deviceType: uaInfo.deviceType,
        browser: uaInfo.browser,
        os: uaInfo.os,
        firstReferrer: cleanReferrer,
        lastReferrer: cleanReferrer,
        firstUtmSource: utmSource,
        firstUtmMedium: utmMedium,
        firstUtmCampaign: utmCampaign,
        lastUtmSource: utmSource,
        lastUtmMedium: utmMedium,
        lastUtmCampaign: utmCampaign,
        lastQueryString: cleanQuery,
        lastPath: cleanPath,
        isBot: uaInfo.isBot,
        userId: params.userId || null,
        registeredAt: params.userId ? now : null,
        visitedPaths: JSON.stringify([cleanPath]),
        visitedRegistration: visitedReg,
      })
      .returning();
    profile = inserted;
  } else {
    // Returning visitor
    let paths: string[] = [];
    try {
      const parsed = JSON.parse(profile.visitedPaths || "[]");
      if (Array.isArray(parsed)) paths = parsed.filter((p): p is string => typeof p === "string");
    } catch {
      paths = [];
    }
    if (!paths.includes(cleanPath) && paths.length < 50) {
      paths.push(cleanPath);
    }

    const [updated] = await db
      .update(visitorProfiles)
      .set({
        lastSeenAt: now,
        totalSessions: isNewSession ? profile.totalSessions + 1 : profile.totalSessions,
        totalPageViews: profile.totalPageViews + 1,
        lastIp: params.ip,
        deviceType: uaInfo.deviceType,
        browser: uaInfo.browser,
        os: uaInfo.os,
        lastReferrer: cleanReferrer || profile.lastReferrer,
        lastUtmSource: utmSource || profile.lastUtmSource,
        lastUtmMedium: utmMedium || profile.lastUtmMedium,
        lastUtmCampaign: utmCampaign || profile.lastUtmCampaign,
        lastQueryString: cleanQuery || profile.lastQueryString,
        lastPath: cleanPath,
        isBot: uaInfo.isBot || profile.isBot,
        userId: params.userId || profile.userId,
        registeredAt: params.userId && !profile.registeredAt ? now : profile.registeredAt,
        visitedPaths: JSON.stringify(paths),
        visitedRegistration: profile.visitedRegistration || visitedReg,
      })
      .where(eq(visitorProfiles.id, profile.id))
      .returning();
    profile = updated;
  }

  // 3. Create or update session
  if (isNewSession || !activeSession) {
    await db.insert(visitorSessions).values({
      sessionId,
      visitorId,
      ipAddress: params.ip,
      startedAt: now,
      lastActivityAt: now,
      pageViews: 1,
      referrer: cleanReferrer,
      queryString: cleanQuery,
      utmSource,
      utmMedium,
      utmCampaign,
      entryPath: cleanPath,
      exitPath: cleanPath,
      deviceType: uaInfo.deviceType,
      browser: uaInfo.browser,
      os: uaInfo.os,
      isBot: uaInfo.isBot,
    });
  } else {
    await db
      .update(visitorSessions)
      .set({
        lastActivityAt: now,
        pageViews: activeSession.pageViews + 1,
        exitPath: cleanPath,
        ipAddress: params.ip,
      })
      .where(eq(visitorSessions.id, activeSession.id));
  }

  // 4. Link visitorId on visitor_requests and visitors (unless server-side already logged this page load)
  if (!params.skipRequestInsert) {
    await recordVisitorVisit({
      ip: params.ip,
      userAgent: params.userAgent,
      path: cleanPath,
      method: params.method,
      referrer: cleanReferrer,
      queryString: cleanQuery,
      utmSource,
      utmMedium,
      utmCampaign,
      userId: params.userId,
      visitorId,
      skipRequestInsert: true,
    });

    await db.insert(visitorRequests).values({
      visitorId,
      ipAddress: params.ip,
      method: params.method,
      path: cleanPath,
      queryString: cleanQuery,
      referrer: cleanReferrer,
      utmSource,
      utmMedium,
      utmCampaign,
      isBot: uaInfo.isBot,
      userId: params.userId || null,
      userAgent: params.userAgent,
    });
  }

  // 5. Evaluate smart notification rules
  let notification: NotificationPayload | null = null;
  if (
    !profile.isBot &&
    !profile.userId &&
    !isInappropriateNotificationPath(cleanPath) &&
    profile.totalSessions >= 3
  ) {
    let dismissed: string[] = [];
    try {
      const parsed = JSON.parse(profile.dismissedNotifications || "[]");
      if (Array.isArray(parsed)) dismissed = parsed;
    } catch {
      dismissed = [];
    }

    const targetType: "welcome_3rd" | "engage_4th" =
      profile.totalSessions === 3 ? "welcome_3rd" : "engage_4th";

    const alreadyDismissed = dismissed.includes(targetType);
    const inCooldown =
      profile.lastNotifiedAt !== null &&
      now.getTime() - profile.lastNotifiedAt.getTime() < NOTIFICATION_COOLDOWN_MS;

    // Also never show again in the same session if we already notified in this session
    const notifiedThisSession =
      activeSession &&
      profile.lastNotifiedAt !== null &&
      profile.lastNotifiedAt.getTime() >= activeSession.startedAt.getTime();

    if (!alreadyDismissed && !inCooldown && !notifiedThisSession) {
      notification = NOTIFICATION_TEMPLATES[targetType];
      await db
        .update(visitorProfiles)
        .set({
          lastNotifiedAt: now,
          lastNotificationType: targetType,
        })
        .where(eq(visitorProfiles.id, profile.id));
    }
  }

  return { visitorId, sessionId, notification };
}

export async function dismissVisitorNotification(visitorId: string, type: string): Promise<boolean> {
  if (!isValidVisitorId(visitorId)) return false;
  if (type !== "welcome_3rd" && type !== "engage_4th") return false;

  const db = getDb();
  const rows = await db
    .select()
    .from(visitorProfiles)
    .where(eq(visitorProfiles.visitorId, visitorId))
    .limit(1);
  const profile = rows[0];
  if (!profile) return false;

  let dismissed: string[] = [];
  try {
    const parsed = JSON.parse(profile.dismissedNotifications || "[]");
    if (Array.isArray(parsed)) dismissed = parsed.filter((x): x is string => typeof x === "string");
  } catch {
    dismissed = [];
  }

  if (!dismissed.includes(type)) {
    dismissed.push(type);
  }

  await db
    .update(visitorProfiles)
    .set({ dismissedNotifications: JSON.stringify(dismissed) })
    .where(eq(visitorProfiles.id, profile.id));
  return true;
}

export async function linkVisitorToUser(visitorId: string | null | undefined, userId: string): Promise<void> {
  if (!isValidVisitorId(visitorId)) return;
  try {
    const db = getDb();
    await db
      .update(visitorProfiles)
      .set({
        userId,
        registeredAt: new Date(),
      })
      .where(eq(visitorProfiles.visitorId, visitorId));
  } catch (err) {
    console.error("Failed to link visitor profile to user:", err);
  }
}
