import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, lte, type SQL } from "drizzle-orm";
import { isMasterAdminAuthenticated } from "@/lib/admin-auth";
import { getDb } from "@/lib/db";
import {
  auditEvents,
  organizations,
  subscriptionEvents,
  users,
  visitorRequests,
  visitors,
} from "@/lib/schema";

export const dynamic = "force-dynamic";

const MAX_EXPORT_ROWS = 10_000;

function parseDateParam(raw: string | null): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function GET(request: NextRequest) {
  try {
    const isAuthed = await isMasterAdminAuthenticated();
    if (!isAuthed) {
      return NextResponse.json(
        { error: "Access denied. Master administration session required." },
        { status: 403 },
      );
    }

    const { searchParams } = request.nextUrl;
    const type = (searchParams.get("type") || "").trim();
    const fromDate = parseDateParam(searchParams.get("from"));
    const toDate = parseDateParam(searchParams.get("to"));

    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
      return NextResponse.json(
        { error: "'From' date/time must be earlier than 'To' date/time." },
        { status: 400 },
      );
    }

    const db = getDb();

    if (type === "visitors") {
      const conditions: SQL[] = [eq(visitors.isBot, false)];
      if (fromDate) conditions.push(gte(visitors.lastSeenAt, fromDate));
      if (toDate) conditions.push(lte(visitors.lastSeenAt, toDate));

      const rows = await db
        .select({
          ipAddress: visitors.ipAddress,
          visitCount: visitors.visitCount,
          userName: users.displayName,
          userEmail: users.email,
          lastPath: visitors.lastPath,
          lastQueryString: visitors.lastQueryString,
          lastReferrer: visitors.lastReferrer,
          lastUtmSource: visitors.lastUtmSource,
          lastUtmMedium: visitors.lastUtmMedium,
          lastUtmCampaign: visitors.lastUtmCampaign,
          userAgent: visitors.userAgent,
          firstSeenAt: visitors.firstSeenAt,
          lastSeenAt: visitors.lastSeenAt,
        })
        .from(visitors)
        .leftJoin(users, eq(users.id, visitors.userId))
        .where(and(...conditions))
        .orderBy(desc(visitors.lastSeenAt))
        .limit(MAX_EXPORT_ROWS);

      return NextResponse.json({
        type,
        from: fromDate?.toISOString() ?? null,
        to: toDate?.toISOString() ?? null,
        count: rows.length,
        rows,
      });
    }

    if (type === "requests") {
      const conditions: SQL[] = [eq(visitorRequests.isBot, false)];
      if (fromDate) conditions.push(gte(visitorRequests.createdAt, fromDate));
      if (toDate) conditions.push(lte(visitorRequests.createdAt, toDate));

      const rows = await db
        .select({
          createdAt: visitorRequests.createdAt,
          ipAddress: visitorRequests.ipAddress,
          method: visitorRequests.method,
          path: visitorRequests.path,
          queryString: visitorRequests.queryString,
          referrer: visitorRequests.referrer,
          utmSource: visitorRequests.utmSource,
          utmMedium: visitorRequests.utmMedium,
          utmCampaign: visitorRequests.utmCampaign,
          userName: users.displayName,
          userEmail: users.email,
        })
        .from(visitorRequests)
        .leftJoin(users, eq(users.id, visitorRequests.userId))
        .where(and(...conditions))
        .orderBy(desc(visitorRequests.createdAt))
        .limit(MAX_EXPORT_ROWS);

      return NextResponse.json({
        type,
        from: fromDate?.toISOString() ?? null,
        to: toDate?.toISOString() ?? null,
        count: rows.length,
        rows,
      });
    }

    if (type === "activity") {
      const conditions: SQL[] = [];
      if (fromDate) conditions.push(gte(auditEvents.createdAt, fromDate));
      if (toDate) conditions.push(lte(auditEvents.createdAt, toDate));

      const rows = await db
        .select({
          createdAt: auditEvents.createdAt,
          event: auditEvents.event,
          actor: auditEvents.actor,
          email: auditEvents.email,
          ipAddress: auditEvents.ipAddress,
          detail: auditEvents.detail,
        })
        .from(auditEvents)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(auditEvents.createdAt))
        .limit(MAX_EXPORT_ROWS);

      return NextResponse.json({
        type,
        from: fromDate?.toISOString() ?? null,
        to: toDate?.toISOString() ?? null,
        count: rows.length,
        rows,
      });
    }

    if (type === "plans") {
      const conditions: SQL[] = [];
      if (fromDate) conditions.push(gte(subscriptionEvents.createdAt, fromDate));
      if (toDate) conditions.push(lte(subscriptionEvents.createdAt, toDate));

      const rows = await db
        .select({
          createdAt: subscriptionEvents.createdAt,
          organizationName: organizations.name,
          eventType: subscriptionEvents.eventType,
          fromPlanId: subscriptionEvents.fromPlanId,
          toPlanId: subscriptionEvents.toPlanId,
          startsAt: subscriptionEvents.startsAt,
          endsAt: subscriptionEvents.endsAt,
          note: subscriptionEvents.note,
        })
        .from(subscriptionEvents)
        .innerJoin(organizations, eq(organizations.id, subscriptionEvents.organizationId))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(subscriptionEvents.createdAt))
        .limit(MAX_EXPORT_ROWS);

      return NextResponse.json({
        type,
        from: fromDate?.toISOString() ?? null,
        to: toDate?.toISOString() ?? null,
        count: rows.length,
        rows,
      });
    }

    return NextResponse.json({ error: "Unsupported export type." }, { status: 400 });
  } catch (error) {
    console.error("Admin export error:", error);
    return NextResponse.json({ error: "Failed to export records." }, { status: 500 });
  }
}
