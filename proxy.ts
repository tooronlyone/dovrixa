import { NextRequest, NextResponse } from "next/server";
import {
  checkTieredRateLimit,
  getClientIp,
} from "@/lib/rate-limit";

const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

function maxBodyBytesForPath(pathname: string): number {
  if (pathname.startsWith("/api/uploads")) return 25 * 1024 * 1024; // 25 MB chunk uploads
  if (pathname.startsWith("/api/billing/payment-request")) return 13 * 1024 * 1024; // 13 MB base64 slip
  if (pathname.startsWith("/api/messages")) return 6 * 1024 * 1024; // 6 MB voice note / legacy image
  if (pathname.startsWith("/api/profile") || pathname.startsWith("/api/organization")) return 6 * 1024 * 1024; // avatar upload
  if (pathname.startsWith("/api/auth") || pathname.startsWith("/api/admin")) {
    return 32_768; // 32 KB strict cap for auth/admin APIs
  }
  return 131_072; // 128 KB default cap for all other JSON APIs
}

function make429(retryAfterSec: number, reason: string) {
  return NextResponse.json(
    { error: reason, retryAfterSec },
    {
      status: 429,
      headers: {
        "Retry-After": String(Math.max(1, retryAfterSec)),
        "X-RateLimit-Remaining": "0",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    }
  );
}

/**
 * Global API Security Proxy (Next.js 16 proxy.ts)
 * Runs BEFORE every /api/* route handler (before DB queries, bcrypt, or external API calls):
 * 1. Blocks disallowed HTTP methods (TRACE, CONNECT, etc.).
 * 2. Enforces strict Content-Length upper bounds per route category (anti-OOM).
 * 3. Enforces a global surge circuit breaker against distributed 10,000-request floods.
 * 4. Enforces tiered per-IP burst + sustained rate limits per route sensitivity tier.
 * 5. Enforces baseline API security headers (nosniff, DENY framing, no-store).
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (!ALLOWED_METHODS.has(request.method.toUpperCase())) {
    return NextResponse.json({ error: "Method not allowed." }, { status: 405 });
  }

  // Reject abnormally huge payloads upfront before reading body or running auth/DB
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    const maxBytes = maxBodyBytesForPath(pathname);
    if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes) {
      return NextResponse.json(
        { error: "Request payload exceeds allowed size limit." },
        { status: 413, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  // Global surge protection across ALL IPs (sheds 10,000-req distributed floods before DB/CPU)
  const globalCheck = checkTieredRateLimit("global:api:surge", 1_000, 10_000, 2_500, 30_000);
  if (!globalCheck.allowed) {
    return make429(globalCheck.retryAfterSec, "Server is currently shedding excess traffic. Please retry shortly.");
  }

  const ip = getClientIp(request);

  // Route-tier specific burst + sustained per-IP rate limits
  if (pathname.startsWith("/api/admin/auth/login")) {
    const r = checkTieredRateLimit(`proxy:admin-login:${ip}`, 5, 60_000, 10, 15 * 60_000);
    if (!r.allowed) return make429(r.retryAfterSec, "Too many admin authentication attempts.");
  } else if (pathname.startsWith("/api/auth/login") || pathname.startsWith("/api/auth/register")) {
    const r = checkTieredRateLimit(`proxy:auth:${ip}`, 10, 60_000, 30, 15 * 60_000);
    if (!r.allowed) return make429(r.retryAfterSec, "Too many authentication requests from this IP.");
  } else if (pathname.startsWith("/api/billing")) {
    const r = checkTieredRateLimit(`proxy:billing:${ip}`, 15, 10_000, 45, 60_000);
    if (!r.allowed) return make429(r.retryAfterSec, "Too many billing requests.");
  } else if (pathname.startsWith("/api/mcp")) {
    // One founder machine legitimately runs up to ~25 AI MCP clients from the same IP, and each one
    // sends initialize + tools/list on connect. Limit per AI endpoint, with a generous per-IP ceiling.
    const agentKey = pathname.split("/")[3]?.slice(0, 64) || "none";
    const perAgent = checkTieredRateLimit(`proxy:mcp:${ip}:${agentKey}`, 30, 10_000, 120, 60_000);
    if (!perAgent.allowed) return make429(perAgent.retryAfterSec, "MCP rate limit exceeded.");
    const perIp = checkTieredRateLimit(`proxy:mcp-ip:${ip}`, 300, 10_000, 1_500, 60_000);
    if (!perIp.allowed) return make429(perIp.retryAfterSec, "MCP rate limit exceeded.");
  } else if (pathname.startsWith("/api/track-visit")) {
    const r = checkTieredRateLimit(`proxy:visit:${ip}`, 15, 10_000, 60, 60_000);
    if (!r.allowed) return make429(r.retryAfterSec, "Rate limit exceeded.");
  } else {
    // General API protection (covers chat polling, board, members, profile, uploads, admin)
    // One open chat makes about 70 requests a minute, and a whole office can share one IP.
    const r = checkTieredRateLimit(`proxy:api:${ip}`, 150, 5_000, 1_200, 60_000);
    if (!r.allowed) return make429(r.retryAfterSec, "Too many API requests. Slow down and retry.");
  }

  const response = NextResponse.next();
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (!pathname.startsWith("/api/files") && !pathname.startsWith("/api/billing/payment-qr")) {
    response.headers.set("Cache-Control", "no-store");
  }
  return response;
}

export const config = {
  matcher: ["/api/:path*"],
};
