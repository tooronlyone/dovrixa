import { NextRequest, NextResponse } from "next/server";
import { destroyMasterAdminSession } from "@/lib/admin-auth";
import { sameOrigin } from "@/lib/request";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
  await destroyMasterAdminSession();
  return NextResponse.json({ ok: true });
}
