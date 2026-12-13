import handler from "vinext/server/fetch-handler";
import { verifyActiveBridgeToken } from "./lib/bridge-auth";
import { removeExpiredLogs } from "./lib/retention";
import { expireOverdueSubscriptions } from "./lib/subscriptions";

export { OrgRealtimeHub } from "./lib/realtime-do";

type DurableObjectNamespaceLike = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
};

const worker = {
  async fetch(request: Request, env: Record<string, unknown>, ctx: unknown) {
    const url = new URL(request.url);

    if (
      url.pathname === "/api/bridge/ws" &&
      request.headers.get("Upgrade")?.toLowerCase() === "websocket"
    ) {
      const authHeader = request.headers.get("Authorization");
      const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
      const token = bearer || url.searchParams.get("token") || "";
      if (typeof env.DATABASE_URL === "string" && env.DATABASE_URL && !process.env.DATABASE_URL) {
        process.env.DATABASE_URL = env.DATABASE_URL;
      }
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

    return (handler as { fetch: (req: Request, env: unknown, ctx: unknown) => Promise<Response> }).fetch(
      request,
      env,
      ctx,
    );
  },
  async scheduled(_controller: unknown, env: Record<string, unknown>, ctx: { waitUntil(p: Promise<unknown>): void }) {
    if (typeof env.DATABASE_URL === "string" && env.DATABASE_URL && !process.env.DATABASE_URL) {
      process.env.DATABASE_URL = env.DATABASE_URL;
    }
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
