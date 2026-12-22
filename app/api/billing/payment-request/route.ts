import { NextRequest, NextResponse } from "next/server";
import { and, count, desc, eq, ne, sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { getDb, withTransaction } from "@/lib/db";
import { OFFICIAL_PAYMENT_QR } from "@/lib/payment-qr";
import {
  CUSTOM_AGENCY_MIN_AI_LIMIT,
  CUSTOM_AGENCY_MIN_PEOPLE_LIMIT,
  EXTRA_TOKENS_ID,
  EXTRA_TOKENS_MAX_M,
  EXTRA_TOKENS_MIN_M,
  EXTRA_TOKENS_PRICE_PER_M_PKR,
  PLANS,
  PLAN_IDS,
  calculateCustomAgencyPrice,
  type PlanId,
} from "@/lib/plans";
import { checkRateLimit } from "@/lib/rate-limit";
import { readJson, sameOrigin } from "@/lib/request";
import { aiAgents, paymentArchive, paymentRequests, subscriptionEvents, users } from "@/lib/schema";
import { verifyPaymentSlipDataUrl } from "@/lib/security";
import { SUBSCRIPTION_DURATION_DAYS, getEligibleAiIds, resolveOrganizationSubscription } from "@/lib/subscriptions";
import { getExtraTokens, getOrgTokenUsageStatus } from "@/lib/token-usage";
import { getIpAddress } from "@/lib/visitors";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const db = getDb();
    const [subscriptionState, rows, peopleRows, activeAiRows, historyEvents] = await Promise.all([
      resolveOrganizationSubscription(user.organizationId),
      db
        .select()
        .from(paymentRequests)
        .where(eq(paymentRequests.organizationId, user.organizationId))
        .orderBy(desc(paymentRequests.createdAt))
        .limit(30),
      db
        .select({ value: count() })
        .from(users)
        .where(and(eq(users.organizationId, user.organizationId), eq(users.isActive, true))),
      db
        .select({
          id: aiAgents.id,
          displayName: aiAgents.displayName,
          role: aiAgents.role,
          createdAt: aiAgents.createdAt,
        })
        .from(aiAgents)
        .where(and(eq(aiAgents.organizationId, user.organizationId), eq(aiAgents.isActive, true))),
      db
        .select()
        .from(subscriptionEvents)
        .where(eq(subscriptionEvents.organizationId, user.organizationId))
        .orderBy(desc(subscriptionEvents.createdAt))
        .limit(30),
    ]);

    const eligibleIds = getEligibleAiIds(activeAiRows, subscriptionState.planId, subscriptionState.customAiLimit);
    const [tokenUsage, extraTokens] = await Promise.all([
      getOrgTokenUsageStatus(user.organizationId, subscriptionState.planId, subscriptionState.customAiLimit),
      getExtraTokens(user.organizationId),
    ]);
    const activePeople = peopleRows[0]?.value ?? 0;
    const activeAis = activeAiRows.length;
    const blockedAis = activeAiRows
      .filter((a) => !eligibleIds.has(a.id))
      .map((a) => ({ id: a.id, displayName: a.displayName, role: a.role }));

    return NextResponse.json(
      {
        requests: rows,
        subscription: subscriptionState,
        history: historyEvents,
        usage: {
          activePeople,
          activeAis,
          eligibleAis: eligibleIds.size,
          blockedAis,
          tokenUsage,
          extraTokens,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Error fetching payment requests:", error);
    return NextResponse.json({ error: "Failed to fetch payment requests" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    }

    const clientIp = getIpAddress(request);
    const ipRate = checkRateLimit(`payment-submit-ip:${clientIp}`, 10, 60 * 60 * 1000);
    if (!ipRate.allowed) {
      return NextResponse.json(
        { error: `Too many payment submissions from this network. Please wait ${ipRate.retryAfterSec}s.` },
        { status: 429, headers: { "Retry-After": String(ipRate.retryAfterSec) } }
      );
    }

    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!user.isAdmin) {
      return NextResponse.json(
        { error: "Only workspace owners can submit plan upgrade payments." },
        { status: 403 }
      );
    }

    const rate = checkRateLimit(`payment-submit:${user.id}`, 5, 60 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many payment submissions. Please wait ${rate.retryAfterSec}s before trying again.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = (await readJson(request, 12_500_000)) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Invalid or oversized payment submission payload." }, { status: 400 });
    }

    const isExtraTokens = body.planId === EXTRA_TOKENS_ID;
    const planId = body.planId as PlanId;
    const transactionId = typeof body.transactionId === "string" ? body.transactionId.trim().slice(0, 120) : "";
    const slipUrl = typeof body.slipUrl === "string"
      ? body.slipUrl.trim()
      : typeof body.slipData === "string"
      ? body.slipData.trim()
      : "";
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : "";
    const qrDigest = typeof body.qrDigest === "string" ? body.qrDigest.trim().toLowerCase() : "";

    if (!isExtraTokens && (!planId || !PLAN_IDS.includes(planId) || planId === "free")) {
      return NextResponse.json({ error: "Please select a valid paid plan." }, { status: 400 });
    }

    if (!transactionId || transactionId.length < 4 || !/^[A-Za-z0-9\-_./:\s]+$/.test(transactionId)) {
      return NextResponse.json(
        { error: "Enter a valid Transaction ID (at least 4 alphanumeric characters)." },
        { status: 400 }
      );
    }

    if (!slipUrl) {
      return NextResponse.json({ error: "Please attach your payment receipt or slip image." }, { status: 400 });
    }

    // Strict magic-byte + format check (blocks XSS / HTML / SVG payloads)
    const slipCheck = verifyPaymentSlipDataUrl(slipUrl);
    if (!slipCheck.valid) {
      return NextResponse.json({ error: slipCheck.error || "Invalid payment slip format." }, { status: 400 });
    }

    // Verify client displayed the untampered official QR digest if provided
    if (qrDigest && qrDigest !== OFFICIAL_PAYMENT_QR.sha256) {
      return NextResponse.json(
        { error: "Security warning: Payment QR integrity mismatch detected. Refresh the page and retry." },
        { status: 400 }
      );
    }

    let customAiLimit: number | null = null;
    let customPeopleLimit: number | null = null;
    let extraTokens: number | null = null;
    let amountPkr: number;

    if (isExtraTokens) {
      const millions = body.extraTokensM;
      if (
        typeof millions !== "number" ||
        !Number.isInteger(millions) ||
        millions < EXTRA_TOKENS_MIN_M ||
        millions > EXTRA_TOKENS_MAX_M
      ) {
        return NextResponse.json(
          { error: `Extra tokens are sold in steps of 1M, from ${EXTRA_TOKENS_MIN_M}M to ${EXTRA_TOKENS_MAX_M}M.` },
          { status: 400 }
        );
      }
      const current = await resolveOrganizationSubscription(user.organizationId);
      if (current.status !== "active") {
        return NextResponse.json({ error: "Extra tokens can be added to an active paid plan. Please choose a plan first." }, { status: 409 });
      }
      extraTokens = millions * 1_000_000;
      amountPkr = millions * EXTRA_TOKENS_PRICE_PER_M_PKR;
    } else {
      amountPkr = PLANS[planId].pricePkr;
    }

    if (planId === "custom_agency") {
      const rawAi = Number(body.customAiLimit);
      const rawPeople = Number(body.customPeopleLimit);
      if (
        !Number.isInteger(rawAi) ||
        !Number.isInteger(rawPeople) ||
        rawAi < CUSTOM_AGENCY_MIN_AI_LIMIT ||
        rawPeople < CUSTOM_AGENCY_MIN_PEOPLE_LIMIT
      ) {
        return NextResponse.json(
          {
            error: `Custom Agency requires at least ${CUSTOM_AGENCY_MIN_AI_LIMIT} AIs and ${CUSTOM_AGENCY_MIN_PEOPLE_LIMIT} humans.`,
          },
          { status: 400 }
        );
      }
      customAiLimit = rawAi;
      customPeopleLimit = rawPeople;
      amountPkr = calculateCustomAgencyPrice(customAiLimit, customPeopleLimit);
    }

    const result = await withTransaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${user.organizationId}))`);

      // One pending plan payment and one pending extra-token payment at a time
      const existingPending = await tx
        .select({ id: paymentRequests.id })
        .from(paymentRequests)
        .where(and(
          eq(paymentRequests.organizationId, user.organizationId),
          eq(paymentRequests.status, "pending"),
          (isExtraTokens ? eq : ne)(paymentRequests.planId, EXTRA_TOKENS_ID),
        ))
        .limit(1);

      if (existingPending[0]) {
        return { error: "You already have a pending payment verification under review (processing takes up to 2–3 business days).", status: 409 as const };
      }

      // Prevent reusing the exact same Transaction ID across submissions
      const duplicateTx = await tx
        .select({ id: paymentRequests.id })
        .from(paymentRequests)
        .where(sql`lower(${paymentRequests.transactionId}) = ${transactionId.toLowerCase()}`)
        .limit(1);

      // Also covers payments of workspaces that were deleted since, so an old receipt cannot be used twice.
      const archivedTx = await tx
        .select({ id: paymentArchive.paymentRequestId })
        .from(paymentArchive)
        .where(sql`lower(${paymentArchive.transactionId}) = ${transactionId.toLowerCase()}`)
        .limit(1);

      if (duplicateTx[0] || archivedTx[0]) {
        return { error: "This Transaction ID has already been submitted.", status: 409 as const };
      }

      const inserted = await tx
        .insert(paymentRequests)
        .values({
          userId: user.id,
          organizationId: user.organizationId,
          planId,
          customAiLimit,
          customPeopleLimit,
          extraTokens,
          billingPeriod: isExtraTokens ? "once" : "monthly",
          durationDays: isExtraTokens ? 0 : SUBSCRIPTION_DURATION_DAYS,
          amountPkr,
          transactionId,
          slipUrl,
          status: "pending",
          adminNote: extraTokens
            ? `${notes ? `${notes} ` : ""}[${extraTokens / 1_000_000}M extra tokens] [QR Verified: ${OFFICIAL_PAYMENT_QR.raastId}]`
            : notes
            ? `${notes}${customAiLimit ? ` [Custom: ${customAiLimit} AIs, ${customPeopleLimit} Humans]` : ""} [QR Verified: ${OFFICIAL_PAYMENT_QR.raastId}]`
            : `${customAiLimit ? `Custom: ${customAiLimit} AIs, ${customPeopleLimit} Humans · ` : ""}QR Verified: ${OFFICIAL_PAYMENT_QR.raastId}`,
          userIp: clientIp,
        })
        .returning();

      return { request: inserted[0], status: 200 as const };
    });

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      ok: true,
      message: "Payment submitted successfully. Verification and activation typically takes 2–3 business days.",
      request: result.request,
    });
  } catch (error) {
    console.error("Error creating payment request:", error);
    return NextResponse.json({ error: "Failed to submit payment request." }, { status: 500 });
  }
}
