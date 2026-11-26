import { hash } from "bcryptjs";
import { eq, or } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { normalizeEmail, normalizePhone, organizationSlug, validEmail, validPassword } from "@/lib/accounts";
import { createSession } from "@/lib/auth";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { organizations, users } from "@/lib/schema";
import { readJson, sameOrigin } from "@/lib/request";

export async function POST(request: NextRequest) {
  let organizationId: string | null = null;
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const body = await readJson(request, 16_000);
    const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    const organizationName = typeof body.organizationName === "string" ? body.organizationName.trim() : "";
    const email = normalizeEmail(body.email);
    const phone = normalizePhone(body.phone);
    const password = typeof body.password === "string" ? body.password : "";

    if (displayName.length < 2 || displayName.length > 120) return errorResponse("Name must be 2–120 characters.");
    if (organizationName.length < 2 || organizationName.length > 140) return errorResponse("Organization name must be 2–140 characters.");
    if (!validEmail(email)) return errorResponse("Enter a valid email address.");
    if (!phone) return errorResponse("Enter a valid phone number with country code.");
    if (!validPassword(password)) return errorResponse("Password must be 8–72 characters and include a letter and number.");

    const db = getDb();
    const existing = await db.select({ id: users.id }).from(users).where(or(eq(users.email, email), eq(users.phone, phone))).limit(1);
    if (existing[0]) return errorResponse("An account with this email or phone already exists.", 409);

    const organization = await db.insert(organizations).values({
      name: organizationName,
      slug: organizationSlug(organizationName),
    }).returning({ id: organizations.id, name: organizations.name });
    organizationId = organization[0].id;

    const created = await db.insert(users).values({
      organizationId,
      displayName,
      email,
      phone,
      passwordHash: await hash(password, 12),
      authProvider: "password",
      role: "Owner",
      memberType: "person",
      isAdmin: true,
      isActive: true,
      avatarColor: "violet",
    }).returning({ id: users.id });

    await createSession(created[0].id);
    return NextResponse.json({ ok: true, organization: organization[0] }, { status: 201 });
  } catch (error) {
    if (organizationId) {
      try { await getDb().delete(organizations).where(eq(organizations.id, organizationId)); } catch { /* best-effort signup rollback */ }
    }
    return serverError(error);
  }
}
