import { NextRequest, NextResponse } from "next/server";
import { compare } from "bcryptjs";
import { eq, or } from "drizzle-orm";
import { createSession } from "@/lib/auth";
import { normalizeEmail, normalizePhone } from "@/lib/accounts";
import { getDb } from "@/lib/db";
import { users } from "@/lib/schema";
import { errorResponse, serverError } from "@/lib/api";
import { readJson, sameOrigin } from "@/lib/request";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const body = await readJson(request, 16_000);
    const identifier = typeof body.identifier === "string" ? body.identifier.trim() : typeof body.email === "string" ? body.email.trim() : "";
    const email = normalizeEmail(identifier);
    const phone = normalizePhone(identifier);
    const password = typeof body.password === "string" ? body.password : "";
    if ((!email && !phone) || !password) return errorResponse("Email or phone and password are required.");
    const found = await getDb().select().from(users).where(or(eq(users.email, email), eq(users.phone, phone))).limit(1);
    const user = found[0];
    if (!user || !user.isActive || !(await compare(password, user.passwordHash))) {
      return errorResponse("Email, phone or password is incorrect.", 401);
    }
    await createSession(user.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverError(error);
  }
}
