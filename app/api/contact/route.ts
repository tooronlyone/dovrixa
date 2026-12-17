import { NextRequest, NextResponse } from "next/server";
import { errorResponse, serverError } from "@/lib/api";
import { sendContactRequestEmail } from "@/lib/mailer";
import { checkPersistentRateLimit } from "@/lib/persistent-rate-limit";
import { getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { readJson, sameOrigin } from "@/lib/request";

function field(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Forbidden", 403);

    const ip = getClientIp(request);
    const rate = await checkPersistentRateLimit(`contact:${ip}`, 5, 60 * 60 * 1000);
    if (!rate.allowed) {
      return rateLimitResponse(rate.retryAfterSec, "Too many requests. Please try again later.");
    }

    const body = await readJson(request, 8_192).catch(() => null);
    if (!body || typeof body !== "object") return errorResponse("Invalid request.");

    // Hidden field that people never fill in; bots usually do.
    if (field(body.website, 200)) return NextResponse.json({ ok: true });

    const name = field(body.name, 80);
    const phone = field(body.phone, 30);
    const email = field(body.email, 120).replace(/[\r\n]/g, "");
    const message = field(body.message, 2000);

    if (name.length < 2) return errorResponse("Please write your name.");
    if (!phone && !email) return errorResponse("Please give your WhatsApp/phone number or your email.");
    if (phone && !/^[+\d][\d\s()-]{6,29}$/.test(phone)) return errorResponse("Please write a valid WhatsApp or phone number.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return errorResponse("Please write a valid email address.");
    if (message.length < 5) return errorResponse("Please tell us what you need help with.");

    await sendContactRequestEmail({ name, phone, email, message, ip });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverError(error);
  }
}
