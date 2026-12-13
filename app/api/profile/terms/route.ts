import { NextRequest, NextResponse } from "next/server";
import { recordAudit, recordTermsAcceptance } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth";
import { errorResponse, serverError } from "@/lib/api";
import { TERMS_VERSION } from "@/lib/legal";
import { readJson, sameOrigin } from "@/lib/request";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const user = await getCurrentUser();
    if (!user) return errorResponse("Unauthorized", 401);
    const body = await readJson(request, 2_000);
    // The person must agree to the version that is current now, not one their open page was showing.
    if (body.version !== TERMS_VERSION) return errorResponse("The Terms have changed. Refresh the page and read the latest version.", 409);
    await recordTermsAcceptance({ request, userId: user.id, email: user.email, source: "in_app", marketingOptIn: body.marketingOptIn === true });
    await recordAudit({ event: "terms_accepted", actor: user.displayName, request, userId: user.id, organizationId: user.organizationId, email: user.email, detail: `Version ${TERMS_VERSION}` });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverError(error);
  }
}
