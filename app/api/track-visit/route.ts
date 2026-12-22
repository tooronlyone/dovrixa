import { NextRequest, NextResponse } from "next/server";
import { isMasterAdminAuthenticated } from "@/lib/admin-auth";
import { getCurrentUserId } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { readJson, sameOrigin } from "@/lib/request";
import {
  SESSION_COOKIE_NAME,
  VISITOR_COOKIE_NAME,
  trackVisitorIntelligence,
} from "@/lib/visitor-intelligence";
import { extractTrafficSource, getIpAddress, shouldTrackPath } from "@/lib/visitors";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) {
      return NextResponse.json({ ok: false }, { status: 403 });
    }

    const isAdmin = await isMasterAdminAuthenticated().catch(() => false);
    if (isAdmin) {
      return NextResponse.json({ ok: true, notification: null });
    }

    const ip = getIpAddress(request);
    const rate = checkRateLimit(`track-visit:${ip}`, 60, 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json({ ok: false }, { status: 429 });
    }

    const userAgent = request.headers.get("user-agent")?.slice(0, 500) || null;
    let path = "/";
    let method = "GET";
    let referrer: string | null = request.headers.get("referer")?.slice(0, 500) || null;
    let queryString: string | null = null;
    let isInitialLoad = false;

    try {
      const body = await readJson(request, 4_096);
      if (typeof body?.path === "string" && body.path.startsWith("/")) {
        path = body.path.slice(0, 250);
      }
      if (typeof body?.method === "string") {
        method = body.method.toUpperCase().slice(0, 16);
      }
      if (typeof body?.referrer === "string" && body.referrer.trim()) {
        referrer = body.referrer.trim().slice(0, 500);
      }
      if (typeof body?.queryString === "string" && body.queryString.trim()) {
        queryString = body.queryString.trim().slice(0, 1000);
      }
      if (body?.isInitialLoad === true) {
        isInitialLoad = true;
      }
    } catch {
      // Body is optional
    }

    if (!shouldTrackPath(path)) {
      return NextResponse.json({ ok: true, notification: null });
    }

    const traffic = extractTrafficSource(queryString);

    let userId: string | null = null;
    try {
      userId = await getCurrentUserId();
    } catch {
      // Unauthenticated visitor
    }

    const existingVisitorId = request.cookies.get(VISITOR_COOKIE_NAME)?.value ?? null;
    const existingSessionId = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;

    const result = await trackVisitorIntelligence({
      existingVisitorId,
      existingSessionId,
      ip,
      path,
      method,
      referrer,
      queryString: traffic.queryString,
      utmSource: traffic.utmSource,
      utmMedium: traffic.utmMedium,
      utmCampaign: traffic.utmCampaign,
      userAgent,
      userId,
      skipRequestInsert: isInitialLoad,
    });

    const response = NextResponse.json({
      ok: true,
      notification: result.notification,
    });

    const isProd = process.env.NODE_ENV === "production";
    response.cookies.set(VISITOR_COOKIE_NAME, result.visitorId, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: 60 * 60 * 24 * 365, // 1 year
    });
    response.cookies.set(SESSION_COOKIE_NAME, result.sessionId, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: 60 * 30, // 30 minutes sliding
    });

    return response;
  } catch (err) {
    console.error("Error in /api/track-visit:", err);
    return NextResponse.json({ ok: true, notification: null });
  }
}
