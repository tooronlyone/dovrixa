import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { getClientIp } from "./rate-limit";
import { visitorRequests, visitors, users } from "./schema";

export function getIpAddress(requestOrHeaders: Request | Headers): string {
  return getClientIp(requestOrHeaders);
}

const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

export const BOT_USER_AGENT_PATTERN =
  /googlebot|bingbot|yandexbot|baiduspider|duckduckbot|applebot|slurp|bytespider|semrushbot|ahrefsbot|facebookexternalhit|facebookcatalog|meta-externalagent|twitterbot|linkedinbot|slackbot|whatsapp|telegrambot|discordbot|mediapartners|gptbot|claudebot|perplexitybot|anthropic-ai|google-extended|uptimerobot|pingdom|lighthouse|curl\/|wget\/|python-requests|httpclient|headlesschrome|phantomjs|selenium|playwright|crawler|spider|\bbot\b/i;

export function isBotUserAgent(userAgent: string | null | undefined): boolean {
  const raw = (userAgent || "").trim();
  return raw ? BOT_USER_AGENT_PATTERN.test(raw) : false;
}

const IGNORED_PATH_PREFIXES = ["/admin", "/api", "/_next", "/brand"];
const IGNORED_EXACT_PATHS = new Set([
  "/favicon.ico",
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",
  "/sw.js",
]);
const STATIC_ASSET_EXT = /\.(?:js|css|map|png|jpg|jpeg|gif|webp|svg|ico|woff2?|ttf|eot|txt|xml|json)$/i;

export function shouldTrackPath(pathname: string | null | undefined): boolean {
  const clean = (pathname || "/").split("?")[0] || "/";
  if (IGNORED_EXACT_PATHS.has(clean)) return false;
  if (IGNORED_PATH_PREFIXES.some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`))) {
    return false;
  }
  if (STATIC_ASSET_EXT.test(clean)) return false;
  return true;
}

export type TrafficSourceParams = {
  queryString: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
};

export function extractTrafficSource(rawSearch: string | null | undefined): TrafficSourceParams {
  const trimmed = (rawSearch || "").trim();
  const normalizedSearch = trimmed ? (trimmed.startsWith("?") ? trimmed : `?${trimmed}`) : "";
  if (!normalizedSearch || normalizedSearch === "?") {
    return { queryString: null, utmSource: null, utmMedium: null, utmCampaign: null };
  }
  const params = new URLSearchParams(normalizedSearch.slice(1));
  const cleanParam = (key: string, max: number): string | null => {
    const val = params.get(key)?.trim();
    return val ? val.slice(0, max) : null;
  };
  return {
    queryString: normalizedSearch.slice(0, 1000),
    utmSource: cleanParam("utm_source", 120),
    utmMedium: cleanParam("utm_medium", 120),
    utmCampaign: cleanParam("utm_campaign", 160),
  };
}

export async function recordVisitorVisit(options: {
  ip: string;
  userAgent?: string | null;
  path?: string | null;
  method?: string | null;
  referrer?: string | null;
  queryString?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  userId?: string | null;
  visitorId?: string | null;
  skipRequestInsert?: boolean;
}) {
  const db = getDb();
  const { ip, userAgent, path, userId } = options;
  if (!ip) return;

  const rawMethod = (options.method || "GET").toUpperCase();
  const method = ALLOWED_METHODS.has(rawMethod) ? rawMethod : "GET";
  const cleanPath = (path || "/").slice(0, 500);
  const cleanReferrer = options.referrer ? options.referrer.trim().slice(0, 500) : null;
  const cleanQuery = options.queryString ? options.queryString.trim().slice(0, 1000) : null;
  const utmSource = options.utmSource ? options.utmSource.trim().slice(0, 120) : null;
  const utmMedium = options.utmMedium ? options.utmMedium.trim().slice(0, 120) : null;
  const utmCampaign = options.utmCampaign ? options.utmCampaign.trim().slice(0, 160) : null;
  const isBot = isBotUserAgent(userAgent);

  try {
    const existing = await db
      .select()
      .from(visitors)
      .where(eq(visitors.ipAddress, ip))
      .limit(1);

    if (existing[0]) {
      const visitor = existing[0];
      await db
        .update(visitors)
        .set({
          visitCount: visitor.visitCount + 1,
          lastSeenAt: new Date(),
          userAgent: userAgent || visitor.userAgent,
          lastPath: cleanPath.slice(0, 255) || visitor.lastPath,
          lastReferrer: cleanReferrer ?? visitor.lastReferrer,
          lastQueryString: cleanQuery ?? visitor.lastQueryString,
          lastUtmSource: utmSource ?? visitor.lastUtmSource,
          lastUtmMedium: utmMedium ?? visitor.lastUtmMedium,
          lastUtmCampaign: utmCampaign ?? visitor.lastUtmCampaign,
          isBot: visitor.isBot || isBot,
          userId: userId || visitor.userId,
        })
        .where(eq(visitors.id, visitor.id));
    } else {
      await db.insert(visitors).values({
        ipAddress: ip,
        visitCount: 1,
        userId: userId || null,
        userAgent: userAgent || null,
        lastPath: cleanPath.slice(0, 255),
        lastReferrer: cleanReferrer,
        lastQueryString: cleanQuery,
        lastUtmSource: utmSource,
        lastUtmMedium: utmMedium,
        lastUtmCampaign: utmCampaign,
        isBot,
        firstSeenAt: new Date(),
        lastSeenAt: new Date(),
      });
    }

    if (!options.skipRequestInsert) {
      await db.insert(visitorRequests).values({
        visitorId: options.visitorId || null,
        ipAddress: ip,
        method,
        path: cleanPath,
        queryString: cleanQuery,
        referrer: cleanReferrer,
        utmSource,
        utmMedium,
        utmCampaign,
        isBot,
        userId: userId || null,
        userAgent: userAgent || null,
      });
    }

    if (userId) {
      await db
        .update(users)
        .set({
          lastIp: ip,
          lastActiveAt: new Date(),
        })
        .where(eq(users.id, userId));
    }
  } catch (err) {
    console.error("Failed to record visitor log:", err);
  }
}
