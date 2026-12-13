import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const login = new URL("/login", request.nextUrl.origin);
  login.searchParams.set("error", "Google sign-in has been disabled. Please sign in or create an account with email.");
  return NextResponse.redirect(login);
}
