import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { getMasterAdminIdentity } from "@/lib/admin-auth";
import { recordAuditInTx } from "@/lib/audit";
import { withTransaction } from "@/lib/db";
import { PLAN_IDS, type PlanId } from "@/lib/plans";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { readJson, sameOrigin, validId } from "@/lib/request";
import { paymentRequests } from "@/lib/schema";
import { SUBSCRIPTION_DURATION_DAYS, activateOrRenewSubscriptionInTx } from "@/lib/subscriptions";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    }

    const ip = getClientIp(request);
    const rate = checkRateLimit(`admin-pay-action:${ip}`, 30, 60 * 1000);
    if (!rate.allowed) {
      return rateLimitResponse(rate.retryAfterSec, "Too many admin actions. Please slow down.");
    }

    const admin = await getMasterAdminIdentity();
    if (!admin) {
      return NextResponse.json({ error: "Access denied. Master administration session required." }, { status: 403 });
    }

    const body = await readJson(request, 8_000);
    const requestId = typeof body.requestId === "string" ? body.requestId.trim() : "";
    const action = body.action; // "accept" | "reject"
    const adminNote = typeof body.adminNote === "string" ? body.adminNote.trim().slice(0, 500) : "";

    if (!validId(requestId) || (action !== "accept" && action !== "reject")) {
      return NextResponse.json({ error: "Invalid request ID or action." }, { status: 400 });
    }

    const txResult = await withTransaction(async (tx) => {
      const locked = await tx.execute(sql`
        SELECT id, user_id, organization_id, plan_id, custom_ai_limit, custom_people_limit, billing_period, duration_days, status,
          amount_pkr, transaction_id, admin_note,
          (SELECT email FROM users WHERE users.id = payment_requests.user_id) AS user_email
        FROM payment_requests
        WHERE id = ${requestId}::uuid
        FOR UPDATE
      `);

      const payment = locked.rows[0] as {
        id: string;
        user_id: string;
        user_email: string | null;
        amount_pkr: number;
        transaction_id: string;
        admin_note: string | null;
        organization_id: string;
        plan_id: string;
        custom_ai_limit: number | null;
        custom_people_limit: number | null;
        billing_period: string | null;
        duration_days: number | null;
        status: string;
      } | undefined;

      if (!payment) {
        return { error: "Payment request not found.", status: 404 as const };
      }

      if (payment.status !== "pending") {
        return { error: `This payment request was already marked as ${payment.status}.`, status: 409 as const };
      }

      if (!PLAN_IDS.includes(payment.plan_id as PlanId) || payment.plan_id === "free") {
        return { error: "Invalid target plan on payment record.", status: 400 as const };
      }

      const now = new Date();
      // Keep what the customer wrote with the payment; the decision is added below it.
      const withDecision = (decision: string) => [payment.admin_note, decision].filter(Boolean).join("\n");
      const audit = {
        actor: admin,
        request,
        userId: payment.user_id,
        email: payment.user_email,
        organizationId: payment.organization_id,
        detail: `${payment.plan_id} · PKR ${payment.amount_pkr} · ${payment.transaction_id}${adminNote ? ` · ${adminNote}` : ""}`,
      };

      if (action === "accept") {
        const activation = await activateOrRenewSubscriptionInTx(tx, {
          organizationId: payment.organization_id,
          targetPlanId: payment.plan_id as PlanId,
          customAiLimit: payment.custom_ai_limit,
          customPeopleLimit: payment.custom_people_limit,
          paymentRequestId: payment.id,
          billingPeriod: payment.billing_period || "monthly",
          durationDays: payment.duration_days || SUBSCRIPTION_DURATION_DAYS,
          approvedAt: now,
        });

        const updated = await tx
          .update(paymentRequests)
          .set({
            status: "approved",
            subscriptionId: activation.subscription.id,
            adminNote: withDecision(adminNote || "Approved by company management"),
            reviewedAt: now,
            updatedAt: now,
          })
          .where(and(eq(paymentRequests.id, requestId), eq(paymentRequests.status, "pending")))
          .returning({ id: paymentRequests.id });

        if (!updated[0]) {
          throw new Error("CONFLICT_ALREADY_PROCESSED");
        }

        await recordAuditInTx(tx, { event: "payment_approved", ...audit });

        return {
          ok: true as const,
          planId: payment.plan_id,
          subscription: activation.subscription,
          actionType: activation.action,
        };
      } else {
        const updated = await tx
          .update(paymentRequests)
          .set({
            status: "rejected",
            adminNote: withDecision(adminNote || "Payment rejected by company management"),
            reviewedAt: now,
            updatedAt: now,
          })
          .where(and(eq(paymentRequests.id, requestId), eq(paymentRequests.status, "pending")))
          .returning({ id: paymentRequests.id });

        if (!updated[0]) {
          throw new Error("CONFLICT_ALREADY_PROCESSED");
        }

        await recordAuditInTx(tx, { event: "payment_rejected", ...audit });

        return { ok: true as const, rejected: true as const };
      }
    });

    if ("error" in txResult) {
      return NextResponse.json({ error: txResult.error }, { status: txResult.status });
    }

    if ("rejected" in txResult) {
      return NextResponse.json({
        ok: true,
        message: "Payment request has been rejected.",
      });
    }

    return NextResponse.json({
      ok: true,
      message: `Payment approved! Workspace subscription for ${txResult.planId.toUpperCase()} plan is now active until ${txResult.subscription.endsAt.toISOString().slice(0, 10)}.`,
      subscription: txResult.subscription,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "CONFLICT_ALREADY_PROCESSED") {
      return NextResponse.json({ error: "Payment request has already been processed." }, { status: 409 });
    }
    console.error("Admin payment action error:", error);
    return NextResponse.json({ error: "Failed to process payment action." }, { status: 500 });
  }
}
