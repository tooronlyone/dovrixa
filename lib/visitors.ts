import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { getClientIp } from "./rate-limit";
import { visitorRequests, visitors, users } from "./schema";

export function getIpAddress(requestOrHeaders: Request | Headers): string {
  return getClientIp(requestOrHeaders);
}

const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

export async function recordVisitorVisit(options: {
  ip: string;
  userAgent?: string | null;
  path?: string | null;
  method?: string | null;
  referrer?: string | null;
  userId?: string | null;
}) {
  const db = getDb();
  const { ip, userAgent, path, userId } = options;
  if (!ip) return;

  const rawMethod = (options.method || "GET").toUpperCase();
  const method = ALLOWED_METHODS.has(rawMethod) ? rawMethod : "GET";
  const cleanPath = (path || "/").slice(0, 500);
  const cleanReferrer = options.referrer ? options.referrer.trim().slice(0, 500) : null;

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
          lastPath: cleanPath || visitor.lastPath,
          userId: userId || visitor.userId,
        })
        .where(eq(visitors.id, visitor.id));
    } else {
      await db.insert(visitors).values({
        ipAddress: ip,
        visitCount: 1,
        userId: userId || null,
        userAgent: userAgent || null,
        lastPath: cleanPath,
        firstSeenAt: new Date(),
        lastSeenAt: new Date(),
      });
    }

    await db.insert(visitorRequests).values({
      ipAddress: ip,
      method,
      path: cleanPath,
      referrer: cleanReferrer,
      userId: userId || null,
      userAgent: userAgent || null,
    });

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
