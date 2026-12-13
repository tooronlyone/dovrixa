// Run with: node --test bridge-app/test/
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { createGateway, checkUrl, parseRpc, probe, serverKey } = require("../connections.cjs");
const { loadWork, createWorkRounds } = require("../work-rounds.cjs");

const TOOLS = [
  { name: "search", annotations: { readOnlyHint: true } },
  { name: "send_email", annotations: { readOnlyHint: false } },
  { name: "unmarked" },
];

async function fakeTool(t, { sse = false } = {}) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let text = "";
    for await (const part of req) text += part;
    if (req.headers.authorization !== "Bearer real-token") { res.writeHead(401); return res.end(); }
    const rpc = JSON.parse(text || "{}");
    if (rpc.method === "tools/call") calls.push(rpc.params.name);
    const result = rpc.method === "tools/list" ? { tools: TOOLS } : { ok: true };
    const body = JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result });
    res.writeHead(200, { "Content-Type": sse ? "text/event-stream" : "application/json", "Mcp-Session-Id": "s1" });
    res.end(sse ? `event: message\ndata: ${body}\n\n` : body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  return { calls, url: `http://127.0.0.1:${server.address().port}/` };
}

async function openGateway(t, tool, approve) {
  const asked = [];
  const gateway = createGateway({
    resolve: (id) => (id === "c1" ? { name: "Email", url: tool.url, token: "real-token" } : null),
    secret: () => "local-secret",
    approve: async (request) => { asked.push(request); return approve; },
    log: () => {},
  });
  const port = await gateway.listen(0);
  t.after(() => gateway.close());
  const call = (body, { path = "/mcp/c1", headers = {} } = {}) => fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer local-secret", ...headers },
    body: typeof body === "string" ? body : JSON.stringify({ jsonrpc: "2.0", id: 1, ...body }),
  });
  const use = (name) => call({ method: "tools/call", params: { name, arguments: { to: "a" } } });
  return { asked, call, use };
}

for (const sse of [false, true]) {
  test(`read-only tools run, everything else asks first (${sse ? "event stream" : "json"})`, async (t) => {
    const tool = await fakeTool(t, { sse });
    const { asked, call, use } = await openGateway(t, tool, false);
    await (await call({ method: "tools/list" })).text();
    assert.equal((await use("search")).status, 200);
    assert.equal(asked.length, 0);
    for (const name of ["send_email", "unmarked"]) {
      const answer = await (await use(name)).json();
      assert.equal(answer.result.isError, true);
    }
    assert.deepEqual(asked.map((a) => a.tool), ["send_email", "unmarked"]);
    assert.deepEqual(tool.calls, ["search"]); // refused calls never left this computer
  });
}

test("an approved action is sent once", async (t) => {
  const tool = await fakeTool(t);
  const { use } = await openGateway(t, tool, true);
  assert.equal((await use("send_email")).status, 200);
  assert.deepEqual(tool.calls, ["send_email"]);
});

test("before the tool list is known, even a read-only tool asks", async (t) => {
  const tool = await fakeTool(t);
  const { asked, use } = await openGateway(t, tool, false);
  await use("search");
  assert.equal(asked.length, 1);
});

test("web pages, wrong secrets, other ids and batches are refused", async (t) => {
  const tool = await fakeTool(t);
  const { call } = await openGateway(t, tool, true);
  assert.equal((await call({ method: "tools/list" }, { headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal((await call({ method: "tools/list" }, { headers: { Authorization: "Bearer wrong" } })).status, 401);
  assert.equal((await call({ method: "tools/list" }, { path: "/mcp/c2" })).status, 404);
  assert.equal((await call('[{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"send_email"}}]')).status, 400);
  assert.deepEqual(tool.calls, []);
});

test("probe reads tools and explains a wrong token", async (t) => {
  const tool = await fakeTool(t, { sse: true });
  const tools = await probe({ url: tool.url, token: "real-token" });
  assert.deepEqual(tools.filter((x) => x.readOnly).map((x) => x.name), ["search"]);
  await assert.rejects(probe({ url: tool.url, token: "bad" }), /access token/);
});

test("addresses and names", () => {
  assert.throws(() => checkUrl("http://example.com/mcp"), /https/);
  assert.throws(() => checkUrl("https://user:pw@example.com"), /own box/);
  assert.equal(checkUrl("https://example.com/mcp"), "https://example.com/mcp");
  assert.equal(serverKey('My "Email" & Co'), "tool-my-email-co");
  assert.deepEqual(parseRpc("not json"), []);
});

function rounds(overrides = {}) {
  const world = { time: new Date(2026, 0, 5, 9).getTime(), busy: false, busyUntil: 0, result: null, ready: true, woken: 0, hasCeo: true };
  const work = Object.assign(loadWork(null), overrides);
  const r = createWorkRounds({
    work, now: () => world.time, save: () => {}, log: () => {},
    isBusy: () => world.busy || world.time < world.busyUntil, isReady: () => world.ready,
    wakeCeo: () => {
      if (!world.hasCeo) return false;
      world.woken += 1;
      world.busyUntil = world.time + 3 * 60_000; // the CEO works for a few minutes
      world.roundEnds = true;
      return true;
    },
  });
  const pass = (minutes) => { for (let i = 0; i < minutes * 2; i++) { 
    world.time += 30_000;
    if (world.roundEnds && world.time >= world.busyUntil) { world.roundEnds = false; world.result?.(r); }
    r.tick();
  } };
  return { world, work, r, pass };
}
const person = { fromPerson: true, channel: "board" };
const aiTask = { fromPerson: false, channel: "ai_private" };

test("nothing runs until a person writes", () => {
  const { world, r, pass } = rounds();
  r.onMessage(aiTask);
  pass(300);
  assert.equal(world.woken, 0);
});

test("continues after the break, and stops when a round hands out no work", () => {
  const { world, work, r, pass } = rounds();
  r.onMessage(person);
  pass(59);
  assert.equal(world.woken, 0);
  world.result = () => r.onMessage(aiTask); // the first round hands out a task
  pass(66);
  assert.equal(world.woken, 2);
  world.result = null; // the second one has nothing left
  pass(600);
  assert.equal(world.woken, 2);
  assert.equal(work.active, false);
  r.onMessage(person);
  pass(61);
  assert.equal(world.woken, 3);
});

test("the break starts when the last AI finishes", () => {
  const { world, r, pass } = rounds();
  r.onMessage(person);
  world.busy = true;
  pass(120);
  world.busy = false;
  pass(59);
  assert.equal(world.woken, 0);
  pass(2);
  assert.equal(world.woken, 1);
});

test("daily limit, then continues the next day", () => {
  const { world, r, pass } = rounds({ maxPerDay: 2 });
  world.result = () => r.onMessage(aiTask);
  r.onMessage(person);
  pass(6 * 60);
  assert.equal(world.woken, 2);
  pass(16 * 60);
  assert.ok(world.woken > 2);
});

test("a failed round is tried again; off, offline and no CEO never wake", () => {
  const failed = rounds();
  failed.world.result = () => failed.r.onRoundFailed();
  failed.r.onMessage(person);
  failed.pass(130);
  assert.equal(failed.world.woken, 2);
  const off = rounds({ breakMinutes: 0 });
  off.r.onMessage(person);
  off.pass(300);
  assert.equal(off.world.woken, 0);
  const offline = rounds();
  offline.r.onMessage(person);
  offline.world.ready = false;
  offline.pass(300);
  assert.equal(offline.world.woken, 0);
  const alone = rounds();
  alone.world.hasCeo = false;
  alone.r.onMessage(person);
  alone.pass(300);
  assert.equal(alone.work.active, false);
});
