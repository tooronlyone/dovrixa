// Memory-bounded sliding-window & burst rate limiter with global surge circuit breaker.
// Designed to stay lightweight (zero Node/DB imports) so it works in Next.js proxy.ts,
// Route Handlers, and Cloudflare Workers isolates.

type Bucket = {
  count: number;
  resetAt: number;
};

const MAX_BUCKETS = 10_000;
const CLEANUP_INTERVAL_MS = 30_000;
const IP_PATTERN = /^[0-9a-fA-F:.]{3,45}$/;

const globalStore = globalThis as unknown as {
  __dovrixaRateLimitStore?: Map<string, Bucket>;
  __dovrixaLastCleanup?: number;
};

function getStore(): Map<string, Bucket> {
  if (!globalStore.__dovrixaRateLimitStore) {
    globalStore.__dovrixaRateLimitStore = new Map<string, Bucket>();
  }
  const store = globalStore.__dovrixaRateLimitStore;
  const now = Date.now();

  if (
    !globalStore.__dovrixaLastCleanup ||
    now - globalStore.__dovrixaLastCleanup > CLEANUP_INTERVAL_MS ||
    store.size >= MAX_BUCKETS
  ) {
    globalStore.__dovrixaLastCleanup = now;
    for (const [key, bucket] of store.entries()) {
      if (bucket.resetAt <= now) {
        store.delete(key);
      }
    }
    // Hard cap against memory-exhaustion (OOM) attacks with randomized keys/IPs
    if (store.size >= MAX_BUCKETS) {
      const toEvict = Math.ceil(MAX_BUCKETS * 0.25);
      let evicted = 0;
      for (const key of store.keys()) {
        store.delete(key);
        evicted += 1;
        if (evicted >= toEvict) break;
      }
    }
  }
  return store;
}

/**
 * Extracts and validates the client IP address safely.
 * Prioritizes Cloudflare's `CF-Connecting-IP`, then the first IP in `X-Forwarded-For`,
 * then `X-Real-IP` / socket fallback.
 */
export function getClientIp(requestOrHeaders: Request | Headers): string {
  const headers = requestOrHeaders instanceof Request ? requestOrHeaders.headers : requestOrHeaders;

  const normalizeIp = (raw: string | null | undefined): string | null => {
    if (!raw) return null;
    let candidate = raw.trim();
    if (!candidate) return null;
    // Strip IPv4 :port if present (e.g., 1.2.3.4:12345)
    if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
      candidate = candidate.split(":")[0];
    }
    return IP_PATTERN.test(candidate) ? candidate : null;
  };

  const cfIp = normalizeIp(headers.get("cf-connecting-ip"));
  if (cfIp) return cfIp;

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = normalizeIp(forwarded.split(",")[0]);
    if (first) return first;
  }

  const realIp = normalizeIp(headers.get("x-real-ip"));
  if (realIp) return realIp;

  return "127.0.0.1";
}

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
};

export function checkRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const store = getStore();
  const now = Date.now();
  const existing = store.get(key);

  if (!existing || existing.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSec: Math.ceil(windowMs / 1000) };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  };
}

/**
 * Tiered protection combining a tight short-window burst limit and a sustained window limit.
 */
export function checkTieredRateLimit(
  keyPrefix: string,
  burstLimit: number,
  burstWindowMs: number,
  sustainedLimit: number,
  sustainedWindowMs: number
): RateLimitResult {
  const burst = checkRateLimit(`${keyPrefix}:b`, burstLimit, burstWindowMs);
  if (!burst.allowed) return burst;
  const sustained = checkRateLimit(`${keyPrefix}:s`, sustainedLimit, sustainedWindowMs);
  if (!sustained.allowed) return sustained;
  return {
    allowed: true,
    remaining: Math.min(burst.remaining, sustained.remaining),
    retryAfterSec: Math.min(burst.retryAfterSec, sustained.retryAfterSec),
  };
}

/**
 * Global surge circuit breaker across ALL IPs to protect DB/CPU under massive distributed floods (e.g. 10,000 req burst).
 */
export function checkGlobalFlood(limit = 500, windowMs = 10_000): RateLimitResult {
  return checkRateLimit("global:api:surge", limit, windowMs);
}

/**
 * Standard 429 response with RFC-compliant Retry-After and security headers.
 */
export function rateLimitResponse(retryAfterSec: number, message?: string): Response {
  return Response.json(
    {
      error: message || `Too many requests. Please retry after ${retryAfterSec}s.`,
      retryAfterSec,
    },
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
