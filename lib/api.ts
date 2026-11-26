import { NextResponse } from "next/server";

export function errorResponse(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export function serverError(error: unknown) {
  console.error(error);
  const message = error instanceof Error && error.message.includes("DATABASE_URL")
    ? error.message
    : "Something went wrong. Please try again.";
  return errorResponse(message, 500);
}
