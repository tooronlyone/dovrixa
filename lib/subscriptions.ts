import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, withTransaction, type DbTransaction } from "./db";
import { AI_PRESETS, PLAN_IDS, normalizeCustomAgencyLimits, normalizePlan, resolveEffectivePlan, type PlanId } from "./plans";
import { organizations, subscriptionEvents, subscriptions, users } from "./schema";

export const SUBSCRIPTION_DURATION_DAYS = 30;
export const SUBSCRIPTION_DURATION_MS = SUBSCRIPTION_DURATION_DAYS * 24 * 60 * 60 * 1000;
export const FREE_AI_HISTORY_LIMIT = 25;

const PLAN_TIER_ORDER: Record<PlanId, number> = {
  free: 0,
  pro: 1,
  agency: 2,
  custom_agency: 3,
};

export function isPlanUpgrade(fromPlan: PlanId, toPlan: PlanId): boolean {
  return PLAN_TIER_ORDER[toPlan] > PLAN_TIER_ORDER[fromPlan];
}

export function isPlanDowngrade(fromPlan: PlanId, toPlan: PlanId): boolean {
  return PLAN_TIER_ORDER[toPlan] < PLAN_TIER_ORDER[fromPlan];
}

export function computeRemainingDays(endsAt: Date | null | undefined, now = new Date()): number {
  if (!endsAt) return 0;
  const diffMs = endsAt.getTime() - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 86_400_000);
}

/**
 * Deterministic AI eligibility policy:
 * - On unlimited plans or when active AIs <= plan.aiLimit, all active AIs are eligible.
 * - On Free (or any plan where active AIs exceed plan.aiLimit), the Free-plan preset roles
 *   (AI_PRESETS.slice(0, plan.presetLimit), i.e. CEO, CSO, COO for Free) remain active/eligible first,
 *   filling any remaining slots by oldest createdAt ASC, id ASC.
 */
export function getEligibleAiIds(
  activeOrgAgents: Array<{ id: string; role: string; createdAt: Date }>,
  planId: PlanId,
  customAiLimit?: number | null,
): Set<string> {
  const plan = resolveEffectivePlan(planId, { aiLimit: customAiLimit });
  if (plan.aiLimit === null || activeOrgAgents.length <= plan.aiLimit) {
    return new Set(activeOrgAgents.map((a) => a.id));
  }

  const presetOrder = new Map<string, number>();
  AI_PRESETS.slice(0, plan.presetLimit).forEach((preset, idx) => {
    presetOrder.set(preset.role.toLowerCase(), idx);
  });

  const sorted = [...activeOrgAgents].sort((a, b) => {
    const aPreset = presetOrder.get(a.role.toLowerCase());
    const bPreset = presetOrder.get(b.role.toLowerCase());
    if (aPreset !== undefined && bPreset !== undefined) return aPreset - bPreset;
    if (aPreset !== undefined) return -1;
    if (bPreset !== undefined) return 1;
    const timeDiff = a.createdAt.getTime() - b.createdAt.getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });

  return new Set(sorted.slice(0, plan.aiLimit).map((a) => a.id));
}

/**
 * Deterministic Human over-limit policy:
 * - Workspace owner (isAdmin = true) is never locked out.
 * - Keeps up to plan.peopleLimit humans ordered by isAdmin DESC, createdAt ASC, id ASC.
 * - Any extra humans beyond plan.peopleLimit are over-limit (read-only up to downgradedAt).
 */
export function getOverLimitHumanIds(
  activeOrgUsers: Array<{ id: string; isAdmin: boolean; createdAt: Date }>,
  planId: PlanId,
  customPeopleLimit?: number | null,
): Set<string> {
  const plan = resolveEffectivePlan(planId, { peopleLimit: customPeopleLimit });
  if (plan.peopleLimit === null || activeOrgUsers.length <= plan.peopleLimit) {
    return new Set();
  }

  const sorted = [...activeOrgUsers].sort((a, b) => {
    if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
    const timeDiff = a.createdAt.getTime() - b.createdAt.getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });

  return new Set(sorted.slice(plan.peopleLimit).map((u) => u.id));
}

export async function getHumanAccessStatus(
  userId: string,
  organizationId: string,
  planId: PlanId,
  downgradedAt: Date | null,
  customPeopleLimit?: number | null,
) {
  let effectivePeopleLimit = customPeopleLimit;
  if (planId === "custom_agency" && effectivePeopleLimit === undefined) {
    const orgRows = await getDb()
      .select({ customPeopleLimit: organizations.customPeopleLimit })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    effectivePeopleLimit = orgRows[0]?.customPeopleLimit ?? null;
  }
  const plan = resolveEffectivePlan(planId, { peopleLimit: effectivePeopleLimit });
  if (plan.peopleLimit === null) {
    return { isOverLimit: false, readOnlyCutoffAt: null as Date | null };
  }

  const orgUsers = await getDb()
    .select({ id: users.id, isAdmin: users.isAdmin, createdAt: users.createdAt })
    .from(users)
    .where(and(eq(users.organizationId, organizationId), eq(users.isActive, true)));

  const overLimitIds = getOverLimitHumanIds(orgUsers, planId, effectivePeopleLimit);
  const isOverLimit = overLimitIds.has(userId);
  return {
    isOverLimit,
    readOnlyCutoffAt: isOverLimit ? (downgradedAt ?? new Date()) : null,
  };
}

/**
 * Idempotently expires all overdue active subscriptions (or for a single organization).
 * Uses FOR UPDATE SKIP LOCKED inside a real PostgreSQL transaction so concurrent
 * cron runs and request-time checks cannot double-expire or corrupt history.
 */
export async function expireOverdueSubscriptions(organizationId?: string): Promise<{ expiredCount: number; organizationIds: string[] }> {
  return withTransaction(async (tx) => {
    const now = new Date();
    const orgFilter = organizationId ? sql`AND s.organization_id = ${organizationId}::uuid` : sql``;

    const overdueResult = await tx.execute(sql`
      SELECT s.id, s.organization_id, s.plan_id, s.starts_at, s.ends_at
      FROM subscriptions s
      WHERE s.status = 'active'
        AND s.ends_at <= ${now}
        ${orgFilter}
      FOR UPDATE OF s SKIP LOCKED
    `);

    const overdueRows = overdueResult.rows as Array<{
      id: string;
      organization_id: string;
      plan_id: string;
      starts_at: string | Date;
      ends_at: string | Date;
    }>;

    if (overdueRows.length === 0) {
      return { expiredCount: 0, organizationIds: [] };
    }

    const expiredOrgIds: string[] = [];

    for (const row of overdueRows) {
      const endsAt = new Date(row.ends_at);
      const startsAt = new Date(row.starts_at);

      await tx
        .update(subscriptions)
        .set({
          status: "expired",
          expiredAt: now,
          updatedAt: now,
        })
        .where(and(eq(subscriptions.id, row.id), eq(subscriptions.status, "active")));

      await tx
        .update(organizations)
        .set({
          plan: "free",
          downgradedAt: endsAt,
          updatedAt: now,
        })
        .where(eq(organizations.id, row.organization_id));

      await tx.insert(subscriptionEvents).values({
        organizationId: row.organization_id,
        subscriptionId: row.id,
        eventType: "expired",
        fromPlanId: row.plan_id,
        toPlanId: "free",
        startsAt,
        endsAt,
        note: "Subscription reached expiry date; workspace automatically downgraded to Free.",
      });

      expiredOrgIds.push(row.organization_id);
    }

    return { expiredCount: overdueRows.length, organizationIds: expiredOrgIds };
  });
}

export type ResolvedOrgSubscription = {
  planId: PlanId;
  status: "active" | "expired" | "free";
  /** Custom Agency seat limits; only set while an active custom_agency subscription exists. */
  customAiLimit?: number | null;
  customPeopleLimit?: number | null;
  subscription: {
    id: string;
    planId: PlanId;
    customAiLimit?: number | null;
    customPeopleLimit?: number | null;
    status: string;
    billingPeriod: string;
    durationDays: number;
    startsAt: Date;
    endsAt: Date;
    remainingDays: number;
  } | null;
  downgradedAt: Date | null;
};

/**
 * Authoritatively resolves an organization's current plan and subscription,
 * enforcing lazy expiry if the active subscription has passed its endsAt timestamp.
 */
export async function resolveOrganizationSubscription(organizationId: string): Promise<ResolvedOrgSubscription> {
  const db = getDb();
  const orgRowsPromise = db.select({
      id: organizations.id,
      plan: organizations.plan,
      customAiLimit: organizations.customAiLimit,
      customPeopleLimit: organizations.customPeopleLimit,
      currentSubscriptionId: organizations.currentSubscriptionId,
      downgradedAt: organizations.downgradedAt,
    }).from(organizations).where(eq(organizations.id, organizationId)).limit(1);
  const [orgRows, activeSubRows] = await Promise.all([
    orgRowsPromise,
    db.select().from(subscriptions)
      .where(and(eq(subscriptions.organizationId, organizationId), eq(subscriptions.status, "active")))
      .limit(1),
  ]);

  const org = orgRows[0];
  if (!org) {
    return { planId: "free", status: "free", subscription: null, downgradedAt: null };
  }

  const now = new Date();
  const activeSub = activeSubRows[0];

  if (activeSub && activeSub.endsAt.getTime() <= now.getTime()) {
    await expireOverdueSubscriptions(organizationId);
    const refreshedLatest = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, activeSub.id))
      .limit(1);
    const latest = refreshedLatest[0];
    return {
      planId: "free",
      status: "expired",
      subscription: latest
        ? {
            id: latest.id,
            planId: normalizePlan(latest.planId),
            status: latest.status,
            billingPeriod: latest.billingPeriod,
            durationDays: latest.durationDays,
            startsAt: latest.startsAt,
            endsAt: latest.endsAt,
            remainingDays: 0,
          }
        : null,
      downgradedAt: latest?.endsAt ?? activeSub.endsAt,
    };
  }

  if (activeSub) {
    const planId = normalizePlan(activeSub.planId);
    const customAiLimit = planId === "custom_agency"
      ? normalizeCustomAgencyLimits(activeSub.customAiLimit ?? org.customAiLimit, activeSub.customPeopleLimit ?? org.customPeopleLimit).aiLimit
      : null;
    const customPeopleLimit = planId === "custom_agency"
      ? normalizeCustomAgencyLimits(activeSub.customAiLimit ?? org.customAiLimit, activeSub.customPeopleLimit ?? org.customPeopleLimit).peopleLimit
      : null;
    // Keep organizations.plan & custom limits synchronized if out of sync
    if (org.plan !== planId || org.customAiLimit !== customAiLimit || org.customPeopleLimit !== customPeopleLimit) {
      await db.update(organizations).set({
        plan: planId,
        customAiLimit,
        customPeopleLimit,
        downgradedAt: null,
        updatedAt: now,
      }).where(eq(organizations.id, organizationId));
    }
    return {
      planId,
      status: "active",
      customAiLimit,
      customPeopleLimit,
      subscription: {
        id: activeSub.id,
        planId,
        customAiLimit,
        customPeopleLimit,
        status: activeSub.status,
        billingPeriod: activeSub.billingPeriod,
        durationDays: activeSub.durationDays,
        startsAt: activeSub.startsAt,
        endsAt: activeSub.endsAt,
        remainingDays: computeRemainingDays(activeSub.endsAt, now),
      },
      downgradedAt: null,
    };
  }

  // No active subscription exists; ensure paid org without active sub is downgraded to free
  if (org.plan !== "free") {
    await db.update(organizations).set({ plan: "free", downgradedAt: org.downgradedAt ?? now, updatedAt: now }).where(eq(organizations.id, organizationId));
  }

  // Check if there is a previous expired/cancelled subscription to show in UI
  const lastSubRows = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.organizationId, organizationId))
    .orderBy(desc(subscriptions.endsAt), desc(subscriptions.createdAt))
    .limit(1);
  const lastSub = lastSubRows[0];

  return {
    planId: "free",
    status: lastSub?.status === "expired" ? "expired" : "free",
    subscription: lastSub
      ? {
          id: lastSub.id,
          planId: normalizePlan(lastSub.planId),
          status: lastSub.status,
          billingPeriod: lastSub.billingPeriod,
          durationDays: lastSub.durationDays,
          startsAt: lastSub.startsAt,
          endsAt: lastSub.endsAt,
          remainingDays: 0,
        }
      : null,
    downgradedAt: org.downgradedAt,
  };
}

/**
 * Atomically activates or renews a subscription inside an existing PostgreSQL transaction.
 * Enforces all approved date calculation rules:
 * - Same-plan renewal before expiry: extends endsAt by durationDays (preserving remaining days).
 * - Renewal after expiry: starts from approvedAt for durationDays.
 * - Upgrade or downgrade mid-cycle: cancels previous active subscription immediately and starts new plan from approvedAt for durationDays.
 */
export async function activateOrRenewSubscriptionInTx(
  tx: DbTransaction,
  params: {
    organizationId: string;
    targetPlanId: PlanId;
    customAiLimit?: number | null;
    customPeopleLimit?: number | null;
    paymentRequestId: string;
    billingPeriod?: string;
    durationDays?: number;
    actorUserId?: string | null;
    approvedAt?: Date;
  },
) {
  const now = params.approvedAt ?? new Date();
  const durationDays = params.durationDays ?? SUBSCRIPTION_DURATION_DAYS;
  const billingPeriod = params.billingPeriod ?? "monthly";
  const durationMs = durationDays * 86_400_000;

  if (!PLAN_IDS.includes(params.targetPlanId) || params.targetPlanId === "free") {
    throw new Error("Cannot activate a paid subscription for the free plan.");
  }

  const normalizedCustom = params.targetPlanId === "custom_agency"
    ? normalizeCustomAgencyLimits(params.customAiLimit, params.customPeopleLimit)
    : { aiLimit: null, peopleLimit: null };

  // Lock organization row
  const orgResult = await tx.execute(sql`
    SELECT id, plan, current_subscription_id
    FROM organizations
    WHERE id = ${params.organizationId}::uuid
    FOR UPDATE
  `);
  const orgRow = orgResult.rows[0] as { id: string; plan: string; current_subscription_id: string | null } | undefined;
  if (!orgRow) {
    throw new Error("Organization not found.");
  }

  // Lock any active subscription for this organization
  const activeSubResult = await tx.execute(sql`
    SELECT id, plan_id, starts_at, ends_at, duration_days
    FROM subscriptions
    WHERE organization_id = ${params.organizationId}::uuid
      AND status = 'active'
    FOR UPDATE
  `);
  const activeSub = activeSubResult.rows[0] as {
    id: string;
    plan_id: string;
    starts_at: string | Date;
    ends_at: string | Date;
    duration_days: number;
  } | undefined;

  // If active subscription is actually already expired, expire it first
  if (activeSub && new Date(activeSub.ends_at).getTime() <= now.getTime()) {
    const expiredEndsAt = new Date(activeSub.ends_at);
    await tx
      .update(subscriptions)
      .set({ status: "expired", expiredAt: now, updatedAt: now })
      .where(eq(subscriptions.id, activeSub.id));

    await tx.insert(subscriptionEvents).values({
      organizationId: params.organizationId,
      subscriptionId: activeSub.id,
      eventType: "expired",
      fromPlanId: activeSub.plan_id,
      toPlanId: "free",
      startsAt: new Date(activeSub.starts_at),
      endsAt: expiredEndsAt,
      note: "Previous subscription expired prior to renewal activation.",
    });

    const newEndsAt = new Date(now.getTime() + durationMs);
    const [newSub] = await tx
      .insert(subscriptions)
      .values({
        organizationId: params.organizationId,
        planId: params.targetPlanId,
        customAiLimit: normalizedCustom.aiLimit,
        customPeopleLimit: normalizedCustom.peopleLimit,
        status: "active",
        billingPeriod,
        durationDays,
        startsAt: now,
        endsAt: newEndsAt,
        paymentRequestId: params.paymentRequestId,
        previousPlanId: activeSub.plan_id,
        previousSubscriptionId: activeSub.id,
      })
      .returning();

    await tx
      .update(organizations)
      .set({
        plan: params.targetPlanId,
        customAiLimit: normalizedCustom.aiLimit,
        customPeopleLimit: normalizedCustom.peopleLimit,
        currentSubscriptionId: newSub.id,
        downgradedAt: null,
        updatedAt: now,
      })
      .where(eq(organizations.id, params.organizationId));

    await tx.insert(subscriptionEvents).values({
      organizationId: params.organizationId,
      subscriptionId: newSub.id,
      paymentRequestId: params.paymentRequestId,
      eventType: activeSub.plan_id === params.targetPlanId ? "renewed" : "activated",
      fromPlanId: "free",
      toPlanId: params.targetPlanId,
      startsAt: now,
      endsAt: newEndsAt,
      actorUserId: params.actorUserId ?? null,
      note: "Activated after previous subscription expiry.",
    });

    return { subscription: newSub, action: "renewed_after_expiry" as const };
  }

  // Case 1: Active subscription exists and is NOT expired, and SAME plan -> extend ends_at
  if (activeSub && activeSub.plan_id === params.targetPlanId) {
    const currentEndsAt = new Date(activeSub.ends_at);
    const newEndsAt = new Date(currentEndsAt.getTime() + durationMs);
    const newDurationDays = activeSub.duration_days + durationDays;

    const [updatedSub] = await tx
      .update(subscriptions)
      .set({
        endsAt: newEndsAt,
        durationDays: newDurationDays,
        customAiLimit: normalizedCustom.aiLimit,
        customPeopleLimit: normalizedCustom.peopleLimit,
        paymentRequestId: params.paymentRequestId,
        updatedAt: now,
      })
      .where(eq(subscriptions.id, activeSub.id))
      .returning();

    await tx
      .update(organizations)
      .set({
        plan: params.targetPlanId,
        customAiLimit: normalizedCustom.aiLimit,
        customPeopleLimit: normalizedCustom.peopleLimit,
        currentSubscriptionId: updatedSub.id,
        downgradedAt: null,
        updatedAt: now,
      })
      .where(eq(organizations.id, params.organizationId));

    await tx.insert(subscriptionEvents).values({
      organizationId: params.organizationId,
      subscriptionId: updatedSub.id,
      paymentRequestId: params.paymentRequestId,
      eventType: "renewed",
      fromPlanId: activeSub.plan_id,
      toPlanId: params.targetPlanId,
      startsAt: currentEndsAt,
      endsAt: newEndsAt,
      actorUserId: params.actorUserId ?? null,
      note: `Extended active ${params.targetPlanId} subscription by ${durationDays} days (remaining time preserved).`,
    });

    return { subscription: updatedSub, action: "extended" as const };
  }

  // Case 2: Active subscription exists and DIFFERENT plan -> cancel old immediately, start new
  if (activeSub && activeSub.plan_id !== params.targetPlanId) {
    const oldPlan = normalizePlan(activeSub.plan_id);
    await tx
      .update(subscriptions)
      .set({
        status: "cancelled",
        cancelledAt: now,
        updatedAt: now,
      })
      .where(eq(subscriptions.id, activeSub.id));

    await tx.insert(subscriptionEvents).values({
      organizationId: params.organizationId,
      subscriptionId: activeSub.id,
      paymentRequestId: params.paymentRequestId,
      eventType: "cancelled",
      fromPlanId: activeSub.plan_id,
      toPlanId: params.targetPlanId,
      startsAt: new Date(activeSub.starts_at),
      endsAt: now,
      actorUserId: params.actorUserId ?? null,
      note: `Cancelled prior ${activeSub.plan_id} subscription upon switch to ${params.targetPlanId}.`,
    });

    const newEndsAt = new Date(now.getTime() + durationMs);
    const [newSub] = await tx
      .insert(subscriptions)
      .values({
        organizationId: params.organizationId,
        planId: params.targetPlanId,
        customAiLimit: normalizedCustom.aiLimit,
        customPeopleLimit: normalizedCustom.peopleLimit,
        status: "active",
        billingPeriod,
        durationDays,
        startsAt: now,
        endsAt: newEndsAt,
        paymentRequestId: params.paymentRequestId,
        previousPlanId: activeSub.plan_id,
        previousSubscriptionId: activeSub.id,
      })
      .returning();

    await tx
      .update(organizations)
      .set({
        plan: params.targetPlanId,
        customAiLimit: normalizedCustom.aiLimit,
        customPeopleLimit: normalizedCustom.peopleLimit,
        currentSubscriptionId: newSub.id,
        downgradedAt: null,
        updatedAt: now,
      })
      .where(eq(organizations.id, params.organizationId));

    const eventType = isPlanUpgrade(oldPlan, params.targetPlanId) ? "upgraded" : "downgraded";
    await tx.insert(subscriptionEvents).values({
      organizationId: params.organizationId,
      subscriptionId: newSub.id,
      paymentRequestId: params.paymentRequestId,
      eventType,
      fromPlanId: activeSub.plan_id,
      toPlanId: params.targetPlanId,
      startsAt: now,
      endsAt: newEndsAt,
      actorUserId: params.actorUserId ?? null,
      note: `Plan changed from ${activeSub.plan_id} to ${params.targetPlanId} for ${durationDays} days.`,
    });

    return { subscription: newSub, action: eventType };
  }

  // Case 3: No active subscription (Free or previously expired) -> start fresh 30 days
  const newEndsAt = new Date(now.getTime() + durationMs);
  const [newSub] = await tx
    .insert(subscriptions)
    .values({
      organizationId: params.organizationId,
      planId: params.targetPlanId,
      customAiLimit: normalizedCustom.aiLimit,
      customPeopleLimit: normalizedCustom.peopleLimit,
      status: "active",
      billingPeriod,
      durationDays,
      startsAt: now,
      endsAt: newEndsAt,
      paymentRequestId: params.paymentRequestId,
      previousPlanId: orgRow.plan,
    })
    .returning();

  await tx
    .update(organizations)
    .set({
      plan: params.targetPlanId,
      customAiLimit: normalizedCustom.aiLimit,
      customPeopleLimit: normalizedCustom.peopleLimit,
      currentSubscriptionId: newSub.id,
      downgradedAt: null,
      updatedAt: now,
    })
    .where(eq(organizations.id, params.organizationId));

  await tx.insert(subscriptionEvents).values({
    organizationId: params.organizationId,
    subscriptionId: newSub.id,
    paymentRequestId: params.paymentRequestId,
    eventType: "activated",
    fromPlanId: orgRow.plan,
    toPlanId: params.targetPlanId,
    startsAt: now,
    endsAt: newEndsAt,
    actorUserId: params.actorUserId ?? null,
    note: `Activated ${params.targetPlanId} subscription for ${durationDays} days.`,
  });

  return { subscription: newSub, action: "activated" as const };
}
