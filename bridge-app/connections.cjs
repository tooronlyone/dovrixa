// Connected tools: lets the owner give the AI team extra MCP servers (email, website, ...).
//
// CLIs never talk to those servers directly. They talk to this small gateway on 127.0.0.1, which
//  - keeps the real address and access token out of every CLI config file, and
//  - asks the person at this computer before any tool that can change something is used.
// Only tools the server itself marks as read-only run without asking, so an AI (or a chat message
// that tricks one) can never send, post, pay or delete on its own.
const http = require("node:http");
const { createHash, timingSafeEqual } = require("node:crypto");

const GATEWAY_PORT = 47613; // fixed: CLI config files keep pointing at it between restarts
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const FORWARD_REQUEST_HEADERS = ["accept", "content-type", "mcp-session-id", "mcp-protocol-version", "last-event-id"];
const FORWARD_RESPONSE_HEADERS = ["content-type", "mcp-session-id", "mcp-protocol-version"];

function cleanName(name) {
  return String(name || "").replace(/[^A-Za-z0-9 _-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
}

function serverKey(name) {
  return `tool-${cleanName(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}`;
}

/** Returns a normalized URL or throws a message the owner can act on. */
function checkUrl(raw) {
  let url;
  try { url = new URL(String(raw || "").trim()); } catch { throw new Error("Enter the full MCP address, starting with https://"); }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error("The MCP address must start with https://");
  if (url.username || url.password) throw new Error("Put the access token in its own box, not in the address.");
  return url.toString();
}

/** JSON-RPC messages from a JSON or an event-stream body. */
function parseRpc(text) {
  const chunks = /^\s*[{[]/.test(text)
    ? [text]
    : text.split(/\r?\n\r?\n/).map((event) =>
        event.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n"));
  const out = [];
  for (const chunk of chunks) {
    if (!chunk) continue;
    try { out.push(JSON.parse(chunk)); } catch { /* not JSON */ }
  }
  return out;
}

function readOnlyToolsIn(text) {
  const tools = parseRpc(text).flatMap((m) => (Array.isArray(m?.result?.tools) ? m.result.tools : []));
  return tools.map((t) => ({ name: String(t.name), readOnly: t.annotations?.readOnlyHint === true }));
}

function sameSecret(a, b) {
  const hash = (v) => createHash("sha256").update(String(v)).digest();
  return timingSafeEqual(hash(a), hash(b));
}

/** Connects once and returns the server's tools, so a wrong address or token is found before saving. */
async function probe({ url, token }) {
  let session = null;
  const call = async (body) => {
    const res = await fetch(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(session ? { "Mcp-Session-Id": session } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", ...body }),
    });
    session = res.headers.get("mcp-session-id") || session;
    if (res.status === 401 || res.status === 403) {
      throw new Error("This tool refused the connection: the access token is missing or wrong. Tools that only offer a browser sign-in are not supported yet.");
    }
    if (!res.ok) throw new Error(`The tool answered with an error (${res.status}). Check the address.`);
    return res.text();
  };
  const init = parseRpc(await call({
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "dovrixa-desktop-bridge", version: "2.0.0" } },
  }));
  if (!init.some((m) => m?.result)) throw new Error("This address is not an MCP server.");
  await call({ method: "notifications/initialized" });
  const tools = readOnlyToolsIn(await call({ id: 2, method: "tools/list", params: {} }));
  if (tools.length === 0) throw new Error("Connected, but this server has no tools.");
  return tools;
}

/**
 * @param resolve  (id) => { name, url, token } | null, only for the workspace that is signed in
 * @param secret   () => string, shared with the CLIs on this computer
 * @param approve  ({ name, tool, args }) => Promise<boolean>
 */
function createGateway({ resolve, secret, approve, log }) {
  const readOnly = new Map(); // connection id -> Set of read-only tool names

  function remember(id, tools) {
    readOnly.set(id, new Set(tools.filter((t) => t.readOnly).map((t) => t.name)));
  }

  function send(res, status, body) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  }

  async function handle(req, res) {
    // Browsers always send Origin on cross-site requests; CLIs do not. Web pages get nothing here.
    if (req.headers.origin || !/^127\.0\.0\.1:\d+$/.test(req.headers.host || "")) return send(res, 403, { error: "Forbidden" });
    if (!sameSecret(req.headers.authorization || "", `Bearer ${secret()}`)) return send(res, 401, { error: "Unauthorized" });
    const id = /^\/mcp\/([A-Za-z0-9-]+)$/.exec(req.url || "")?.[1];
    const target = id ? resolve(id) : null;
    if (!target) return send(res, 404, { error: "This tool is not connected." });

    let body;
    let rpc = null;
    if (req.method === "POST") {
      const parts = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > MAX_BODY_BYTES) return send(res, 413, { error: "Request too large" });
        parts.push(part);
      }
      body = Buffer.concat(parts).toString("utf8");
      try { rpc = JSON.parse(body); } catch { return send(res, 400, { error: "Invalid JSON" }); }
      // A batch could hide a tool call behind another message.
      if (!rpc || typeof rpc !== "object" || Array.isArray(rpc)) return send(res, 400, { error: "Batches are not supported" });
      // Send exactly what was checked, not the original text (duplicate keys could differ).
      body = JSON.stringify(rpc);
    } else if (req.method !== "GET" && req.method !== "DELETE") {
      return send(res, 405, { error: "Method not allowed" });
    }

    if (rpc?.method === "tools/call") {
      const tool = String(rpc.params?.name || "");
      if (!readOnly.get(id)?.has(tool)) {
        log("info", `Asking for permission: ${target.name} → ${tool}`);
        const allowed = await approve({ name: target.name, tool, args: rpc.params?.arguments ?? {} });
        log(allowed ? "success" : "warn", `${allowed ? "Allowed" : "Not allowed"}: ${target.name} → ${tool}`);
        if (!allowed) {
          return send(res, 200, {
            jsonrpc: "2.0",
            id: rpc.id ?? null,
            result: {
              isError: true,
              content: [{ type: "text", text: "Nothing was done: the Founder did not approve this action. Do not retry it and do not look for another way to do it. Ask with raise_hand, then continue with other work." }],
            },
          });
        }
      }
    }

    const abort = new AbortController();
    res.on("close", () => abort.abort());
    const headers = {};
    for (const name of FORWARD_REQUEST_HEADERS) if (req.headers[name]) headers[name] = req.headers[name];
    if (target.token) headers.authorization = `Bearer ${target.token}`;
    const upstream = await fetch(target.url, { method: req.method, headers, body, redirect: "manual", signal: abort.signal });
    const outHeaders = {};
    for (const name of FORWARD_RESPONSE_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) outHeaders[name] = value;
    }
    if (upstream.status >= 300 && upstream.status < 400) return send(res, 502, { error: "The tool moved to another address. Connect it again." });
    res.writeHead(upstream.status, outHeaders);
    if (rpc?.method === "tools/list") {
      const text = await upstream.text();
      if (!rpc.params?.cursor) remember(id, readOnlyToolsIn(text));
      return res.end(text);
    }
    if (upstream.body) for await (const part of upstream.body) res.write(part);
    res.end();
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (res.destroyed) return;
      log("error", `Connected tool failed: ${err.message}`);
      if (!res.headersSent) send(res, 502, { error: "The connected tool did not answer." });
      else res.end();
    });
  });

  return {
    remember,
    forget: (id) => readOnly.delete(id),
    listen: (port = GATEWAY_PORT) => new Promise((done, fail) => {
      server.once("error", fail);
      server.listen(port, "127.0.0.1", () => { server.off("error", fail); done(server.address().port); });
    }),
    close: () => { server.closeAllConnections(); server.close(); },
  };
}

module.exports = { GATEWAY_PORT, checkUrl, cleanName, serverKey, parseRpc, probe, createGateway };
