import assert from "assert";
import { checkGlobalFlood, checkRateLimit, getClientIp } from "@/lib/rate-limit";

const BASE = "http://127.0.0.1:3000";

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
    passed += 1;
  } catch (err: unknown) {
    console.error(`  [FAIL] ${name} -> ${err instanceof Error ? err.message : String(err)}`);
    failed += 1;
  }
}

async function run() {
  console.log("=== DOVRIXA / D-HAG ADVERSARIAL SECURITY & FLOOD AUDIT ===\n");

  // 1. Unit tests on IP spoofing & 10,000-key memory cap
  console.log("1) IP Spoofing & 10,000-Request Memory/Circuit-Breaker Tests");
  await test("CF-Connecting-IP takes priority over spoofed X-Forwarded-For", async () => {
    const h = new Headers({
      "cf-connecting-ip": "203.0.113.50",
      "x-forwarded-for": "198.51.100.1, 10.0.0.1",
    });
    assert.strictEqual(getClientIp(h), "203.0.113.50");
  });

  await test("Malformed/SQLi IP header strings are rejected safely", async () => {
    const h = new Headers({
      "x-forwarded-for": "'; DROP TABLE visitors; --",
    });
    assert.strictEqual(getClientIp(h), "127.0.0.1");
  });

  await test("10,000 randomized keys do not cause unbounded memory growth", async () => {
    for (let i = 0; i < 12_500; i++) {
      checkRateLimit(`flood-key:${i}`, 5, 60_000);
    }
    const store = (globalThis as unknown as { __dovrixaRateLimitStore: Map<string, unknown> }).__dovrixaRateLimitStore;
    assert.ok(store.size <= 10_000, `Expected <= 10000 buckets, got ${store.size}`);
  });

  await test("Global surge circuit breaker sheds traffic under 10,000-request burst", async () => {
    let allowed = 0;
    let blocked = 0;
    for (let i = 0; i < 10_000; i++) {
      const r = checkGlobalFlood(500, 10_000);
      if (r.allowed) allowed += 1;
      else blocked += 1;
    }
    assert.strictEqual(allowed, 500, `Expected exactly 500 allowed, got ${allowed}`);
    assert.strictEqual(blocked, 9500, `Expected 9500 shed, got ${blocked}`);
  });

  // 2. Direct Backend Bypass (Unauthenticated Access)
  console.log("\n2) Direct Backend Access Without Frontend (Auth Enforcement)");
  const protectedEndpoints: Array<{ method: string; path: string; expected: number[]; body?: string }> = [
    { method: "GET", path: "/api/admin/data", expected: [403] },
    { method: "POST", path: "/api/admin/payments/action", expected: [403], body: '{"requestId":"00000000-0000-4000-8000-000000000000","action":"accept"}' },
    { method: "POST", path: "/api/billing/payment-request", expected: [401], body: '{"planId":"pro","transactionId":"FAKE1234"}' },
    { method: "GET", path: "/api/board", expected: [401] },
    { method: "POST", path: "/api/board", expected: [401], body: '{"content":"hacked"}' },
    { method: "GET", path: "/api/messages", expected: [401] },
    { method: "POST", path: "/api/messages", expected: [401], body: '{"content":"hacked"}' },
    { method: "PATCH", path: "/api/profile", expected: [401], body: '{"displayName":"Hacker"}' },
    { method: "DELETE", path: "/api/profile", expected: [401], body: '{"confirmation":"x@x.com"}' },
    { method: "PATCH", path: "/api/organization", expected: [401], body: '{"name":"Hacked"}' },
    { method: "POST", path: "/api/members", expected: [401, 403], body: '{"type":"person"}' },
    { method: "POST", path: "/api/members/invite", expected: [401, 403], body: '{}' },
    { method: "GET", path: "/api/users/find?query=test@example.com", expected: [401] },
    { method: "GET", path: "/api/files/00000000-0000-4000-8000-000000000000", expected: [401] },
  ];

  for (const ep of protectedEndpoints) {
    await test(`${ep.method} ${ep.path} blocked without session`, async () => {
      const res = await fetch(`${BASE}${ep.path}`, {
        method: ep.method,
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "198.51.100.10",
        },
        body: ep.body,
      });
      assert.ok(ep.expected.includes(res.status), `Expected ${ep.expected.join("/")}, got ${res.status}`);
    });
  }

  // 3. CSRF / Origin / Sec-Fetch-Site Enforcement
  console.log("\n3) Cross-Site CSRF & Origin Forgery Protection");
  await test("POST /api/auth/login rejects evil Origin header", async () => {
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil-attacker.example",
        "CF-Connecting-IP": "198.51.100.11",
      },
      body: JSON.stringify({ identifier: "a@b.com", password: "wrong" }),
    });
    assert.strictEqual(res.status, 403);
  });

  await test("POST /api/billing/payment-request rejects Sec-Fetch-Site: cross-site", async () => {
    const res = await fetch(`${BASE}/api/billing/payment-request`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "cross-site",
        "CF-Connecting-IP": "198.51.100.12",
      },
      body: JSON.stringify({ planId: "pro" }),
    });
    assert.strictEqual(res.status, 403);
  });

  await test("POST /api/admin/auth/login rejects evil Referer when Origin missing", async () => {
    const res = await fetch(`${BASE}/api/admin/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Referer: "https://evil-attacker.example/exploit",
        "CF-Connecting-IP": "198.51.100.13",
      },
      body: JSON.stringify({ identifier: "admin", password: "wrong" }),
    });
    assert.strictEqual(res.status, 403);
  });

  // 4. Removed payment gateway routes must stay gone
  console.log("\n4) Retired online-checkout routes are not reachable");
  for (const path of ["/api/billing/safepay/webhook", "/api/billing/safepay/confirm", "/api/billing/safepay/create-checkout"]) {
    await test(`${path} returns 404`, async () => {
      const res = await fetch(`${BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.14" },
        body: "{}",
      });
      assert.strictEqual(res.status, 404);
    });
  }

  await test("Invalid UUID on /api/mcp/not-a-uuid returns 400 (never 500)", async () => {
    const res = await fetch(`${BASE}/api/mcp/not-a-uuid`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer fake-token",
        "CF-Connecting-IP": "198.51.100.18",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert.strictEqual(res.status, 400);
  });

  await test("Oversized login body (>32KB) rejected with 413 at proxy before bcrypt", async () => {
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": "198.51.100.19",
      },
      body: JSON.stringify({ identifier: "a@b.com", password: "x".repeat(50_000) }),
    });
    assert.strictEqual(res.status, 413);
  });

  // 5. Security Headers Check
  console.log("\n5) Security Headers Verification");
  await test("API responses include nosniff, DENY frame, and no-store", async () => {
    const res = await fetch(`${BASE}/api/app-version`, {
      headers: { "CF-Connecting-IP": "198.51.100.20" },
    });
    assert.strictEqual(res.headers.get("x-content-type-options"), "nosniff");
    assert.strictEqual(res.headers.get("x-frame-options"), "DENY");
    assert.ok((res.headers.get("cache-control") || "").includes("no-store"));
  });

  // 6. Live High-Concurrency Flood Test against Local Server
  console.log("\n6) Live Flood / Brute-Force Stress Test (Proxy + Route Rate Limiting)");
  await test("Admin login brute-force (20 rapid requests) triggers 429 + Retry-After", async () => {
    const statuses: number[] = [];
    let hasRetryAfter = false;
    await Promise.all(
      Array.from({ length: 20 }, async (_, idx) => {
        const res = await fetch(`${BASE}/api/admin/auth/login`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "CF-Connecting-IP": "203.0.113.99",
            "X-Forwarded-For": `10.0.0.${idx}`, // Attacker tries IP spoofing!
          },
          body: JSON.stringify({ identifier: "admin", password: `wrong-${idx}` }),
        });
        statuses.push(res.status);
        if (res.status === 429 && res.headers.get("retry-after")) {
          hasRetryAfter = true;
        }
      })
    );
    const blocked = statuses.filter((s) => s === 429).length;
    const errors5xx = statuses.filter((s) => s >= 500).length;
    assert.strictEqual(errors5xx, 0, `Saw ${errors5xx} 5xx errors during flood!`);
    assert.ok(blocked >= 10, `Expected >=10 blocked with 429, got ${blocked} (statuses: ${statuses.join(",")})`);
    assert.ok(hasRetryAfter, "Expected Retry-After header on 429 response");
  });

  await test("250-request concurrent API flood from single IP is shed with 429 & zero 5xx", async () => {
    const start = Date.now();
    const statuses = await Promise.all(
      Array.from({ length: 250 }, async (_, idx) => {
        const res = await fetch(`${BASE}/api/billing/payment-request?flood=${idx}`, {
          headers: {
            "CF-Connecting-IP": "203.0.113.200",
          },
        });
        return res.status;
      })
    );
    const elapsed = Date.now() - start;
    const blocked = statuses.filter((s) => s === 429).length;
    const errors5xx = statuses.filter((s) => s >= 500).length;
    console.log(`     -> 250 concurrent requests handled in ${elapsed}ms: ${blocked} blocked (429), ${errors5xx} 5xx`);
    assert.strictEqual(errors5xx, 0, `Saw ${errors5xx} 5xx errors!`);
    assert.ok(blocked >= 200, `Expected >=200 blocked (429), got ${blocked}`);
  });

  await test("Global surge circuit breaker triggers under 700 rapid requests from 700 spoofed IPs", async () => {
    const start = Date.now();
    const statuses: number[] = [];
    const total = 700;
    const batchSize = 70;
    for (let offset = 0; offset < total; offset += batchSize) {
      const batch = await Promise.all(
        Array.from({ length: batchSize }, async (_, j) => {
          const idx = offset + j;
          const res = await fetch(`${BASE}/api/app-version`, {
            headers: {
              "CF-Connecting-IP": `198.51.${Math.floor(idx / 250)}.${(idx % 250) + 1}`,
            },
          });
          return res.status;
        })
      );
      statuses.push(...batch);
    }
    const elapsed = Date.now() - start;
    const blocked = statuses.filter((s) => s === 429).length;
    const errors5xx = statuses.filter((s) => s >= 500).length;
    console.log(`     -> 700 distributed-IP requests handled in ${elapsed}ms: ${blocked} shed by circuit breaker (429), ${errors5xx} 5xx`);
    assert.strictEqual(errors5xx, 0, `Saw ${errors5xx} 5xx errors!`);
    assert.ok(blocked >= 100, `Expected global surge circuit breaker to shed >=100 requests, got ${blocked}`);
  });

  console.log(`\n=== SECURITY AUDIT SUMMARY: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Fatal test error:", err);
  process.exit(1);
});
