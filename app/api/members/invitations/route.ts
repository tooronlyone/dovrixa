import { NextRequest, NextResponse } from "next/server";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { getDb, withTransaction } from "@/lib/db";
import { resolveEffectivePlan } from "@/lib/plans";
import { readJson, sameOrigin, validId } from "@/lib/request";
import { organizations, users, workspaceInvitations } from "@/lib/schema";
import { resolveOrganizationSubscription } from "@/lib/subscriptions";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const db = getDb();
    const rows = await db
      .select({
        id: workspaceInvitations.id,
        organizationId: workspaceInvitations.organizationId,
        organizationName: organizations.name,
        role: workspaceInvitations.role,
        status: workspaceInvitations.status,
        createdAt: workspaceInvitations.createdAt,
        senderName: users.displayName,
        senderEmail: users.email,
        senderAvatarColor: users.avatarColor,
        senderAvatarUrl: users.avatarUrl,
      })
      .from(workspaceInvitations)
      .innerJoin(organizations, eq(organizations.id, workspaceInvitations.organizationId))
      .innerJoin(users, eq(users.id, workspaceInvitations.senderUserId))
      .where(
        and(
          eq(workspaceInvitations.receiverUserId, currentUser.id),
          eq(workspaceInvitations.status, "pending")
        )
      )
      .orderBy(desc(workspaceInvitations.createdAt));

    return NextResponse.json({ invitations: rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Fetch invitations error:", error);
    return NextResponse.json({ error: "Failed to load invitations." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    }

    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await readJson(request, 8_000);
    const invitationId = typeof body.invitationId === "string" ? body.invitationId.trim() : "";
    const action = body.action; // "accept" | "reject"

    if (!validId(invitationId) || (action !== "accept" && action !== "reject")) {
      return NextResponse.json({ error: "Invalid invitation ID or action." }, { status: 400 });
    }

    const db = getDb();
    const found = await db
      .select()
      .from(workspaceInvitations)
      .where(
        and(
          eq(workspaceInvitations.id, invitationId),
          eq(workspaceInvitations.receiverUserId, currentUser.id),
          eq(workspaceInvitations.status, "pending")
        )
      )
      .limit(1);

    const invite = found[0];
    if (!invite) {
      return NextResponse.json({ error: "Invitation not found or already processed." }, { status: 404 });
    }

    if (action === "accept") {
      const subState = await resolveOrganizationSubscription(invite.organizationId);
      const targetPlan = resolveEffectivePlan(subState.planId, { peopleLimit: subState.customPeopleLimit });

      const txResult = await withTransaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${invite.organizationId}))`);
        const [orgRows, peopleRows] = await Promise.all([
          tx.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, invite.organizationId)).limit(1),
          tx.select({ value: count() }).from(users).where(and(eq(users.organizationId, invite.organizationId), eq(users.isActive, true))),
        ]);

        if (!orgRows[0]) {
          return { error: "Target workspace no longer exists.", status: 404 as const };
        }

        const activePeople = peopleRows[0]?.value ?? 0;
        if (targetPlan.peopleLimit !== null && activePeople >= targetPlan.peopleLimit) {
          return { error: "This workspace has reached its member limit. Ask the workspace owner to upgrade their plan.", status: 403 as const };
        }

        const updatedInvite = await tx
          .update(workspaceInvitations)
          .set({
            status: "accepted",
            updatedAt: new Date(),
          })
          .where(and(eq(workspaceInvitations.id, invite.id), eq(workspaceInvitations.status, "pending")))
          .returning({ id: workspaceInvitations.id });

        if (!updatedInvite[0]) {
          return { error: "Invitation already processed.", status: 409 as const };
        }

        await tx
          .update(users)
          .set({
            organizationId: invite.organizationId,
            role: invite.role,
            isAdmin: false,
            updatedAt: new Date(),
          })
          .where(eq(users.id, currentUser.id));

        return { ok: true as const };
      });

      if ("error" in txResult) {
        return NextResponse.json({ error: txResult.error }, { status: txResult.status });
      }

      return NextResponse.json({
        ok: true,
        message: `Invitation accepted! You have joined the workspace as ${invite.role}.`,
      });
    } else {
      await db
        .update(workspaceInvitations)
        .set({
          status: "rejected",
          updatedAt: new Date(),
        })
        .where(and(eq(workspaceInvitations.id, invite.id), eq(workspaceInvitations.status, "pending")));

      return NextResponse.json({
        ok: true,
        message: "Invitation declined.",
      });
    }
  } catch (error) {
    console.error("Respond invitation error:", error);
    return NextResponse.json({ error: "Failed to respond to invitation." }, { status: 500 });
  }
}
