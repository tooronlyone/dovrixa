type DurableObjectStateLike = {
  acceptWebSocket(ws: WebSocket): void;
  getWebSockets(): WebSocket[];
};

declare const WebSocketPair: {
  new (): { 0: WebSocket; 1: WebSocket };
};

export class OrgRealtimeHub {
  private readonly ctx: DurableObjectStateLike;

  constructor(ctx: DurableObjectStateLike) {
    this.ctx = ctx;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/ws" && request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server);
      try {
        server.send(JSON.stringify({ event: "connected", ts: Date.now() }));
      } catch {
        // Ignore initial send error
      }
      return new Response(null, { status: 101, webSocket: client } as ResponseInit);
    }

    if (url.pathname === "/status") {
      return Response.json({ connectedBridges: this.ctx.getWebSockets().length });
    }

    if (url.pathname === "/emit" && request.method === "POST") {
      const body = await request.text();
      const sockets = this.ctx.getWebSockets();
      let delivered = 0;
      for (const ws of sockets) {
        try {
          ws.send(body);
          delivered += 1;
        } catch {
          try {
            ws.close(1011, "Send failed");
          } catch {
            // Ignore close errors
          }
        }
      }
      return Response.json({ ok: true, delivered, total: sockets.length });
    }

    return new Response("Not found", { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message === "string" && message === "ping") {
      try {
        ws.send("pong");
      } catch {
        // Ignore
      }
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    try {
      ws.close(code, reason);
    } catch {
      // Ignore
    }
  }

  async webSocketError(ws: WebSocket) {
    try {
      ws.close(1011, "WebSocket error");
    } catch {
      // Ignore
    }
  }
}
