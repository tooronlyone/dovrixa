import handler from "vinext/server/fetch-handler";
import {
  ADMIN_COOKIE_NAME,
  getCookieValueFromHeader,
  parseMasterAdminToken,
} from "./lib/admin-auth";
import { verifyActiveBridgeToken } from "./lib/bridge-auth";
import { removeExpiredLogs } from "./lib/retention";
import { expireOverdueSubscriptions } from "./lib/subscriptions";
import {
  extractTrafficSource,
  getIpAddress,
  recordVisitorVisit,
  shouldTrackPath,
} from "./lib/visitors";

export { OrgRealtimeHub } from "./lib/realtime-do";

type DurableObjectNamespaceLike = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
};

type ExecutionContextLike = {
  waitUntil(promise: Promise<unknown>): void;
};

function hydrateEnv(env: Record<string, unknown>) {
  for (const key of ["DATABASE_URL", "SESSION_SECRET", "MASTER_ADMIN_KEY"] as const) {
    if (typeof env[key] === "string" && env[key] && !process.env[key]) {
      process.env[key] = env[key] as string;
    }
  }
}

const worker = {
  async fetch(request: Request, env: Record<string, unknown>, ctx: ExecutionContextLike) {
    const url = new URL(request.url);
    hydrateEnv(env);

    if (
      url.pathname === "/api/bridge/ws" &&
      request.headers.get("Upgrade")?.toLowerCase() === "websocket"
    ) {
      const authHeader = request.headers.get("Authorization");
      const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
      const token = bearer || url.searchParams.get("token") || "";
      // Signature + expiry + holder still active (removed admins / regenerated AI tokens are rejected)
      const verified = await verifyActiveBridgeToken(token).catch(() => null);
      if (!verified) {
        return new Response("Unauthorized bridge token", { status: 401 });
      }

      const hub = env.REALTIME_HUB as DurableObjectNamespaceLike | undefined;
      if (!hub) {
        return new Response("Realtime hub binding missing", { status: 503 });
      }

      const stub = hub.get(hub.idFromName(verified.organizationId));
      return stub.fetch(new Request("https://realtime-hub/ws", request));
    }

    const isPageGet =
      request.method === "GET" &&
      shouldTrackPath(url.pathname) &&
      !url.searchParams.has("_rsc") &&
      request.headers.get("purpose") !== "prefetch" &&
      request.headers.get("next-router-prefetch") !== "1";

    const response = await (
      handler as { fetch: (req: Request, env: unknown, ctx: unknown) => Promise<Response> }
    ).fetch(request, env, ctx);

    const isHtmlSuccess =
      response.status >= 200 &&
      response.status < 300 &&
      (response.headers.get("content-type") || "").toLowerCase().includes("text/html");

    if (isPageGet && isHtmlSuccess && typeof ctx?.waitUntil === "function") {
      const adminToken = getCookieValueFromHeader(request.headers.get("cookie"), ADMIN_COOKIE_NAME);
      const isAdminSession = Boolean(parseMasterAdminToken(adminToken));
      if (!isAdminSession) {
        const ip = getIpAddress(request);
        const traffic = extractTrafficSource(url.search);
        const referrer = request.headers.get("referer")?.slice(0, 500) || null;
        const userAgent = request.headers.get("user-agent")?.slice(0, 500) || null;
        ctx.waitUntil(
          recordVisitorVisit({
            ip,
            path: url.pathname,
            method: "GET",
            referrer,
            queryString: traffic.queryString,
            utmSource: traffic.utmSource,
            utmMedium: traffic.utmMedium,
            utmCampaign: traffic.utmCampaign,
            userAgent,
          }).catch((err) => console.error("Server-side visitor log failed:", err)),
        );
      }
    }

    return response;
  },
  async scheduled(_controller: unknown, env: Record<string, unknown>, ctx: ExecutionContextLike) {
    hydrateEnv(env);
    ctx.waitUntil(
      expireOverdueSubscriptions().catch((error) => {
        console.error("Scheduled subscription expiry failed:", error);
      }),
    );
    // The schedule fires every 15 minutes; old logs only need clearing once a day.
    const now = new Date();
    if (now.getUTCHours() === 22 && now.getUTCMinutes() < 15) {
      ctx.waitUntil(removeExpiredLogs().catch((error) => console.error("Log cleanup failed:", error)));
    }
  },
};

export default worker;
