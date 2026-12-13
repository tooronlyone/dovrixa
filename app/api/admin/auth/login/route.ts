import { NextRequest, NextResponse } from "next/server";
import { createMasterAdminSession, verifyMasterAdminLogin } from "@/lib/admin-auth";
import { recordAudit } from "@/lib/audit";
import { checkPersistentRateLimit } from "@/lib/persistent-rate-limit";
import { readJson, sameOrigin } from "@/lib/request";
import { getIpAddress, recordVisitorVisit } from "@/lib/visitors";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    }

    const clientIp = getIpAddress(request);
    const rate = await checkPersistentRateLimit(`admin-login:${clientIp}`, 5, 15 * 60 * 1000);
    // Global cap across all IPs so a distributed attack cannot brute-force the master key
    const globalRate = rate.allowed ? await checkPersistentRateLimit("admin-login:all", 40, 15 * 60 * 1000) : rate;
    if (!rate.allowed || !globalRate.allowed) {
      return NextResponse.json(
        { error: `Too many admin login attempts. Locked for ${(rate.allowed ? globalRate : rate).retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const body = await readJson(request, 8_000);
    const identifier = typeof body.identifier === "string" ? body.identifier : typeof body.email === "string" ? body.email : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!identifier && !password) {
      return NextResponse.json({ error: "Please enter your master admin credentials." }, { status: 400 });
    }

    const verification = await verifyMasterAdminLogin(identifier, password);
    if (!verification.success) {
      await recordAudit({ event: "admin_login_failed", actor: "Unknown", request });
      return NextResponse.json({ error: verification.error || "Invalid master credentials." }, { status: 401 });
    }

    await createMasterAdminSession(verification.identity || "Master Admin");
    await recordAudit({ event: "admin_login", actor: verification.identity || "Master Admin", request });

    await recordVisitorVisit({
      ip: clientIp,
      userAgent: request.headers.get("user-agent") || null,
      path: "/admin",
    });

    return NextResponse.json({ ok: true, identity: verification.identity });
  } catch (error) {
    console.error("Master admin login error:", error);
    return NextResponse.json({ error: "Authentication system error." }, { status: 500 });
  }
}
