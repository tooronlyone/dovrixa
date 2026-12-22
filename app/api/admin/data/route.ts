import { NextResponse } from "next/server";
import { and, count, desc, eq, sum } from "drizzle-orm";
import { isMasterAdminAuthenticated } from "@/lib/admin-auth";
import { getDb } from "@/lib/db";
import { getEngagementStatus } from "@/lib/visitor-intelligence";
import { TERMS_VERSION } from "@/lib/legal";
import { aiAgents, auditEvents, organizations, paymentArchive, paymentRequests, subscriptionEvents, subscriptions, termsAcceptances, users, visitorProfiles, visitorRequests, visitorSessions, visitors } from "@/lib/schema";
import { computeRemainingDays, expireOverdueSubscriptions } from "@/lib/subscriptions";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const isAuthed = await isMasterAdminAuthenticated();
    if (!isAuthed) {
      return NextResponse.json({ error: "Access denied. Master administration session required." }, { status: 403 });
    }

    const db = getDb();
    await expireOverdueSubscriptions();

    // 1. Fetch Payment Requests with User, Org, and Subscription info
    const rawPayments = await db
      .select({
        id: paymentRequests.id,
        userId: paymentRequests.userId,
        userName: users.displayName,
        userEmail: users.email,
        userPhone: users.phone,
        organizationId: paymentRequests.organizationId,
        organizationName: organizations.name,
        currentPlan: organizations.plan,
        planId: paymentRequests.planId,
        extraTokens: paymentRequests.extraTokens,
        billingPeriod: paymentRequests.billingPeriod,
        durationDays: paymentRequests.durationDays,
        amountPkr: paymentRequests.amountPkr,
        transactionId: paymentRequests.transactionId,
        status: paymentRequests.status,
        adminNote: paymentRequests.adminNote,
        userIp: paymentRequests.userIp,
        createdAt: paymentRequests.createdAt,
        reviewedAt: paymentRequests.reviewedAt,
        subscriptionStatus: subscriptions.status,
        subscriptionStartsAt: subscriptions.startsAt,
        subscriptionEndsAt: subscriptions.endsAt,
      })
      .from(paymentRequests)
      .innerJoin(users, eq(users.id, paymentRequests.userId))
      .innerJoin(organizations, eq(organizations.id, paymentRequests.organizationId))
      .leftJoin(
        subscriptions,
        and(eq(subscriptions.organizationId, organizations.id), eq(subscriptions.status, "active")),
      )
      .orderBy(desc(paymentRequests.createdAt));

    const now = new Date();
    const payments = rawPayments.map((p) => ({
      ...p,
      remainingDays: computeRemainingDays(p.subscriptionEndsAt, now),
    }));

    const subscriptionHistory = await db
      .select({
        id: subscriptionEvents.id,
        organizationId: subscriptionEvents.organizationId,
        organizationName: organizations.name,
        eventType: subscriptionEvents.eventType,
        fromPlanId: subscriptionEvents.fromPlanId,
        toPlanId: subscriptionEvents.toPlanId,
        startsAt: subscriptionEvents.startsAt,
        endsAt: subscriptionEvents.endsAt,
        note: subscriptionEvents.note,
        createdAt: subscriptionEvents.createdAt,
      })
      .from(subscriptionEvents)
      .innerJoin(organizations, eq(organizations.id, subscriptionEvents.organizationId))
      .orderBy(desc(subscriptionEvents.createdAt))
      .limit(100);

    // 2. Fetch Visitors Log (humans only; bots are counted separately)
    const visitorLogs = await db
      .select({
        id: visitors.id,
        ipAddress: visitors.ipAddress,
        visitCount: visitors.visitCount,
        userId: visitors.userId,
        userName: users.displayName,
        userEmail: users.email,
        userAgent: visitors.userAgent,
        lastPath: visitors.lastPath,
        lastReferrer: visitors.lastReferrer,
        lastQueryString: visitors.lastQueryString,
        lastUtmSource: visitors.lastUtmSource,
        lastUtmMedium: visitors.lastUtmMedium,
        lastUtmCampaign: visitors.lastUtmCampaign,
        isBot: visitors.isBot,
        firstSeenAt: visitors.firstSeenAt,
        lastSeenAt: visitors.lastSeenAt,
      })
      .from(visitors)
      .leftJoin(users, eq(users.id, visitors.userId))
      .where(eq(visitors.isBot, false))
      .orderBy(desc(visitors.lastSeenAt))
      .limit(150);

    // 3. Fetch Registered Users with IP info
    const accountRows = await db
      .select({
        id: users.id,
        organizationId: users.organizationId,
        displayName: users.displayName,
        email: users.email,
        dvaId: users.dvaId,
        phone: users.phone,
        role: users.role,
        isAdmin: users.isAdmin,
        isActive: users.isActive,
        accountStatus: users.accountStatus,
        moderationReason: users.moderationReason,
        moderatedAt: users.moderatedAt,
        adminNotice: users.adminNotice,
        adminNoticeAt: users.adminNoticeAt,
        adminNoticeReadAt: users.adminNoticeReadAt,
        lastIp: users.lastIp,
        registrationIp: users.registrationIp,
        createdAt: users.createdAt,
        lastActiveAt: users.lastActiveAt,
        organizationName: organizations.name,
        organizationPlan: organizations.plan,
      })
      .from(users)
      .leftJoin(organizations, eq(organizations.id, users.organizationId))
      .orderBy(desc(users.createdAt));

    const [peopleCounts, aiCounts, acceptances, activity, archivedPayments, visitorTotals, botTotals] = await Promise.all([
      db.select({ organizationId: users.organizationId, value: count() }).from(users).where(eq(users.isActive, true)).groupBy(users.organizationId),
      db.select({ organizationId: aiAgents.organizationId, value: count() }).from(aiAgents).where(eq(aiAgents.isActive, true)).groupBy(aiAgents.organizationId),
      db.select().from(termsAcceptances).orderBy(desc(termsAcceptances.acceptedAt)),
      db.select().from(auditEvents).orderBy(desc(auditEvents.createdAt)).limit(300),
      db.select().from(paymentArchive).orderBy(desc(paymentArchive.archivedAt)).limit(200),
      db.select({ addresses: count(), visits: sum(visitors.visitCount) }).from(visitors).where(eq(visitors.isBot, false)),
      db.select({ addresses: count(), visits: sum(visitors.visitCount) }).from(visitors).where(eq(visitors.isBot, true)),
    ]);
    const people = new Map(peopleCounts.map((row) => [row.organizationId, row.value]));
    const ais = new Map(aiCounts.map((row) => [row.organizationId, row.value]));
    const latestTerms = new Map<string, (typeof acceptances)[number]>();
    for (const row of acceptances) if (!latestTerms.has(row.userId)) latestTerms.set(row.userId, row);
    const registeredUsers = accountRows.map((user) => {
      const terms = latestTerms.get(user.id);
      return {
        ...user,
        workspacePeople: people.get(user.organizationId) ?? 0,
        workspaceAis: ais.get(user.organizationId) ?? 0,
        termsVersion: terms?.termsVersion ?? null,
        termsAcceptedAt: terms?.acceptedAt ?? null,
        termsIp: terms?.ipAddress ?? null,
        marketingOptIn: terms?.marketingOptIn ?? false,
      };
    });

    // 4. Fetch Full Request History (Method, Path, Referrer, Timestamp per IP)
    const requestHistory = await db
      .select({
        id: visitorRequests.id,
        visitorId: visitorRequests.visitorId,
        ipAddress: visitorRequests.ipAddress,
        method: visitorRequests.method,
        path: visitorRequests.path,
        queryString: visitorRequests.queryString,
        referrer: visitorRequests.referrer,
        utmSource: visitorRequests.utmSource,
        utmMedium: visitorRequests.utmMedium,
        utmCampaign: visitorRequests.utmCampaign,
        userId: visitorRequests.userId,
        userName: users.displayName,
        userEmail: users.email,
        createdAt: visitorRequests.createdAt,
      })
      .from(visitorRequests)
      .leftJoin(users, eq(users.id, visitorRequests.userId))
      .where(eq(visitorRequests.isBot, false))
      .orderBy(desc(visitorRequests.createdAt))
      .limit(300);

    // 5. Fetch Visitor Intelligence Profiles & Sessions
    const rawProfiles = await db
      .select({
        id: visitorProfiles.id,
        visitorId: visitorProfiles.visitorId,
        firstSeenAt: visitorProfiles.firstSeenAt,
        lastSeenAt: visitorProfiles.lastSeenAt,
        totalSessions: visitorProfiles.totalSessions,
        totalPageViews: visitorProfiles.totalPageViews,
        lastIp: visitorProfiles.lastIp,
        deviceType: visitorProfiles.deviceType,
        browser: visitorProfiles.browser,
        os: visitorProfiles.os,
        firstReferrer: visitorProfiles.firstReferrer,
        lastReferrer: visitorProfiles.lastReferrer,
        firstUtmSource: visitorProfiles.firstUtmSource,
        firstUtmMedium: visitorProfiles.firstUtmMedium,
        firstUtmCampaign: visitorProfiles.firstUtmCampaign,
        lastUtmSource: visitorProfiles.lastUtmSource,
        lastUtmMedium: visitorProfiles.lastUtmMedium,
        lastUtmCampaign: visitorProfiles.lastUtmCampaign,
        lastQueryString: visitorProfiles.lastQueryString,
        lastPath: visitorProfiles.lastPath,
        isBot: visitorProfiles.isBot,
        userId: visitorProfiles.userId,
        userName: users.displayName,
        userEmail: users.email,
        registeredAt: visitorProfiles.registeredAt,
        visitedPaths: visitorProfiles.visitedPaths,
        visitedRegistration: visitorProfiles.visitedRegistration,
      })
      .from(visitorProfiles)
      .leftJoin(users, eq(users.id, visitorProfiles.userId))
      .orderBy(desc(visitorProfiles.lastSeenAt))
      .limit(5000);

    const profiles = rawProfiles.map((p) => {
      let uniquePagesCount = 1;
      try {
        const parsed = JSON.parse(p.visitedPaths || "[]");
        if (Array.isArray(parsed)) uniquePagesCount = parsed.length;
      } catch {
        uniquePagesCount = 1;
      }
      return {
        ...p,
        uniquePagesCount,
        engagementStatus: getEngagementStatus({
          userId: p.userId,
          totalSessions: p.totalSessions,
          visitedPaths: p.visitedPaths,
        }),
      };
    });

    const sessions = await db
      .select()
      .from(visitorSessions)
      .orderBy(desc(visitorSessions.startedAt))
      .limit(400);

    const humanProfiles = profiles.filter((p) => !p.isBot);
    const botTrafficCount = profiles.filter((p) => p.isBot).length;
    const totalUniqueVisitors = humanProfiles.length;
    const newVisitors = humanProfiles.filter((p) => p.totalSessions === 1 && !p.userId).length;
    const returningVisitors = humanProfiles.filter((p) => p.totalSessions >= 2 && !p.userId).length;
    const frequentlyReturningVisitors = humanProfiles.filter((p) => p.totalSessions >= 3).length;
    const highlyEngagedVisitors = humanProfiles.filter((p) => p.engagementStatus === "Highly Engaged").length;
    const registeredVisitors = humanProfiles.filter((p) => Boolean(p.userId)).length;
    const anonymousVisitors = humanProfiles.filter((p) => !p.userId).length;
    const totalSessions = humanProfiles.reduce((s, p) => s + p.totalSessions, 0);
    const totalPageViews = humanProfiles.reduce((s, p) => s + p.totalPageViews, 0);
    const conversionRate =
      totalUniqueVisitors > 0 ? Number(((registeredVisitors / totalUniqueVisitors) * 100).toFixed(1)) : 0;

    const funnel = {
      firstVisit: totalUniqueVisitors,
      returningVisit: humanProfiles.filter((p) => p.totalSessions >= 2).length,
      productExploration: humanProfiles.filter((p) => p.uniquePagesCount >= 2).length,
      visitedRegistration: humanProfiles.filter((p) => p.visitedRegistration).length,
      registeredAccount: registeredVisitors,
    };

    // 6. Aggregate stats
    const pendingPaymentsCount = payments.filter((p) => p.status === "pending").length;

    return NextResponse.json({
      stats: {
        totalVisitors: visitorTotals[0]?.addresses ?? 0,
        totalVisits: Number(visitorTotals[0]?.visits ?? 0),
        botVisitors: botTotals[0]?.addresses ?? 0,
        botVisits: Number(botTotals[0]?.visits ?? 0),
        totalUsers: registeredUsers.length,
        pendingPaymentsCount,
      },
      visitorIntelligence: {
        totalUniqueVisitors,
        newVisitors,
        returningVisitors,
        frequentlyReturningVisitors,
        highlyEngagedVisitors,
        registeredVisitors,
        anonymousVisitors,
        totalSessions,
        totalPageViews,
        conversionRate,
        botTrafficCount,
        funnel,
      },
      visitorProfiles: profiles.slice(0, 300),
      visitorSessions: sessions,
      payments,
      archivedPayments,
      activity,
      currentTermsVersion: TERMS_VERSION,
      subscriptionHistory,
      visitors: visitorLogs,
      requestHistory,
      users: registeredUsers,
    });
  } catch (error) {
    console.error("Admin data fetch error:", error);
    return NextResponse.json({ error: "Failed to load admin dashboard data." }, { status: 500 });
  }
}
