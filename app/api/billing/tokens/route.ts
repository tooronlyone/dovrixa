import { NextRequest, NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { TOKEN_SHARE_MODES, resolveEffectivePlan, type TokenShareMode } from "@/lib/plans";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { readJson, sameOrigin, validId } from "@/lib/request";
import { organizations } from "@/lib/schema";
import { resolveOrganizationSubscription } from "@/lib/subscriptions";
import { getTokenOverview } from "@/lib/token-usage";

const wholeNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const state = await resolveOrganizationSubscription(user.organizationId);
    const overview = await getTokenOverview(user.organizationId, state.planId, state.customAiLimit);
    return NextResponse.json(
      {
        ...overview,
        aiLimit: resolveEffectivePlan(state.planId, { aiLimit: state.customAiLimit }).aiLimit,
        planEndsAt: state.status === "active" ? state.subscription?.endsAt ?? null : null,
        canEdit: user.isAdmin,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Error loading AI tokens:", error);
    return NextResponse.json({ error: "AI token settings could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!user.isAdmin) return NextResponse.json({ error: "Only the workspace owner can change AI token limits." }, { status: 403 });
    const rate = checkRateLimit(`token-shares:${user.id}`, 30, 60 * 1000);
    if (!rate.allowed) return rateLimitResponse(rate.retryAfterSec, "Too many changes. Please slow down.");

    let body: Record<string, unknown>;
    try {
      body = (await readJson(request, 64_000)) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }

    const mode = body?.mode as TokenShareMode;
    if (!TOKEN_SHARE_MODES.includes(mode)) return NextResponse.json({ error: "Choose how your AIs share tokens." }, { status: 400 });
    if (mode === "max" && !wholeNumber(body.maxPercent, 1, 100)) {
      return NextResponse.json({ error: "Enter a limit from 1% to 100%." }, { status: 400 });
    }

    const shares: Record<string, number> = {};
    if (mode === "custom") {
      const list = body.agents;
      if (!Array.isArray(list) || list.length > 1000) return NextResponse.json({ error: "Invalid AI shares." }, { status: 400 });
      for (const item of list as Array<{ id?: unknown; percent?: unknown } | null>) {
        if (typeof item?.id !== "string" || !validId(item.id)) return NextResponse.json({ error: "Invalid AI shares." }, { status: 400 });
        if (item.percent === null) continue;
        if (!wholeNumber(item.percent, 0, 100)) {
          return NextResponse.json({ error: "Each share must be a whole number from 0 to 100." }, { status: 400 });
        }
        shares[item.id.toLowerCase()] = item.percent;
      }
      const total = Object.values(shares).reduce((sum, value) => sum + value, 0);
      if (total > 100) {
        return NextResponse.json({ error: `The shares add up to ${total}%. They cannot be more than 100%.` }, { status: 400 });
      }
    }

    await withTransaction(async (tx) => {
      await tx
        .update(organizations)
        .set({ tokenShareMode: mode, ...(mode === "max" ? { tokenShareMaxPercent: body.maxPercent as number } : {}), updatedAt: new Date() })
        .where(eq(organizations.id, user.organizationId));
      // Shares are kept when another mode is chosen, so the owner can come back to them.
      if (mode === "custom") {
        await tx.execute(sql`
          UPDATE ai_agents
          SET token_share_percent = (${JSON.stringify(shares)}::jsonb ->> id::text)::int
          WHERE organization_id = ${user.organizationId}::uuid
        `);
      }
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Error saving AI token shares:", error);
    return NextResponse.json({ error: "AI token settings could not be saved." }, { status: 500 });
  }
}
