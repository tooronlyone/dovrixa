import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { isMasterAdminAuthenticated } from "@/lib/admin-auth";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { validId } from "@/lib/request";
import { paymentRequests } from "@/lib/schema";

/** One slip at a time: slips can be several MB each, too heavy to send with the whole list. */
export async function GET(request: NextRequest) {
  try {
    if (!(await isMasterAdminAuthenticated())) return errorResponse("Access denied.", 403);
    const id = request.nextUrl.searchParams.get("id") || "";
    if (!validId(id)) return errorResponse("Invalid payment.");
    const rows = await getDb().select({ slipUrl: paymentRequests.slipUrl }).from(paymentRequests).where(eq(paymentRequests.id, id)).limit(1);
    if (!rows[0]) return errorResponse("Payment not found.", 404);
    return NextResponse.json(rows[0], { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError(error);
  }
}
