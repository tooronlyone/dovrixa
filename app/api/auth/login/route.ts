import { NextRequest, NextResponse } from "next/server";
import { compare } from "bcryptjs";
import { eq } from "drizzle-orm";
import { createSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { users } from "@/lib/schema";
import { errorResponse, serverError } from "@/lib/api";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!email || !password) return errorResponse("Email and password are required.");
    const found = await getDb().select().from(users).where(eq(users.email, email)).limit(1);
    const user = found[0];
    if (!user || !user.isActive || !(await compare(password, user.passwordHash))) {
      return errorResponse("Email or password is incorrect.", 401);
    }
    await createSession(user.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverError(error);
  }
}
