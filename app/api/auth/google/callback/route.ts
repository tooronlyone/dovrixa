import { randomBytes } from "crypto";
import { hash } from "bcryptjs";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { normalizeEmail, organizationSlug, validEmail } from "@/lib/accounts";
import { createSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { organizations, users } from "@/lib/schema";

const STATE_COOKIE = "orvexa_google_state";

type GoogleProfile = {
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
};

function loginRedirect(request: NextRequest, error?: string) {
  const target = new URL("/login", request.nextUrl.origin);
  if (error) target.searchParams.set("error", error);
  return NextResponse.redirect(target);
}

export async function GET(request: NextRequest) {
  let orphanOrganizationId: string | null = null;
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) return loginRedirect(request, "Google sign-in is not configured yet.");
    const code = request.nextUrl.searchParams.get("code");
    const state = request.nextUrl.searchParams.get("state");
    const store = await cookies();
    const expectedState = store.get(STATE_COOKIE)?.value;
    store.delete(STATE_COOKIE);
    if (!code || !state || !expectedState || state !== expectedState) return loginRedirect(request, "Google sign-in could not be verified.");

    const redirectUri = `${request.nextUrl.origin}/api/auth/google/callback`;
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
      cache: "no-store",
    });
    if (!tokenResponse.ok) return loginRedirect(request, "Google sign-in failed. Please try again.");
    const tokens = await tokenResponse.json() as { access_token?: string };
    if (!tokens.access_token) return loginRedirect(request, "Google did not return an access token.");

    const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
      cache: "no-store",
    });
    if (!profileResponse.ok) return loginRedirect(request, "Google profile could not be loaded.");
    const profile = await profileResponse.json() as GoogleProfile;
    const email = normalizeEmail(profile.email);
    if (!profile.email_verified || !validEmail(email)) return loginRedirect(request, "A verified Google email is required.");

    const db = getDb();
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    let userId = existing[0]?.id;
    if (!userId) {
      const displayName = profile.name?.trim().slice(0, 120) || email.split("@")[0];
      const organizationName = `${displayName}'s organization`;
      const organization = await db.insert(organizations).values({ name: organizationName, slug: organizationSlug(organizationName) }).returning({ id: organizations.id });
      orphanOrganizationId = organization[0].id;
      const created = await db.insert(users).values({
        organizationId: orphanOrganizationId,
        displayName,
        email,
        phone: null,
        passwordHash: await hash(randomBytes(32).toString("hex"), 12),
        authProvider: "google",
        avatarUrl: profile.picture?.slice(0, 2000) || null,
        avatarColor: "violet",
        role: "Owner",
        memberType: "person",
        isAdmin: true,
        isActive: true,
      }).returning({ id: users.id });
      userId = created[0].id;
      orphanOrganizationId = null;
    }

    await createSession(userId);
    return NextResponse.redirect(new URL("/chat", request.nextUrl.origin));
  } catch (error) {
    console.error(error);
    if (orphanOrganizationId) {
      try { await getDb().delete(organizations).where(eq(organizations.id, orphanOrganizationId)); } catch { /* best effort */ }
    }
    return loginRedirect(request, "Google sign-in failed. Please try again.");
  }
}
