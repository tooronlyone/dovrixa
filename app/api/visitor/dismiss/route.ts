import { NextRequest, NextResponse } from "next/server";
import { readJson, sameOrigin } from "@/lib/request";
import {
  VISITOR_COOKIE_NAME,
  dismissVisitorNotification,
} from "@/lib/visitor-intelligence";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) {
      return NextResponse.json({ ok: false }, { status: 403 });
    }

    const visitorId = request.cookies.get(VISITOR_COOKIE_NAME)?.value;
    if (!visitorId) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    const body = (await readJson(request, 2048)) as { type?: unknown };
    const type = typeof body?.type === "string" ? body.type : "";
    const ok = await dismissVisitorNotification(visitorId, type);

    return NextResponse.json({ ok });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
