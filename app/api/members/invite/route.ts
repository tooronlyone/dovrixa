import { NextRequest, NextResponse } from "next/server";
import { and, count, eq, sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { resolveEffectivePlan } from "@/lib/plans";
import { checkRateLimit } from "@/lib/rate-limit";
import { readJson, sameOrigin, validId } from "@/lib/request";
import { users, workspaceInvitations } from "@/lib/schema";
import { resolveOrganizationSubscription } from "@/lib/subscriptions";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    }

    const currentUser = await getCurrentUser();
    if (!currentUser || !currentUser.isAdmin) {
      return NextResponse.json({ error: "Only workspace owners can send invitations." }, { status: 403 });
    }

    const rate = checkRateLimit(`member-invite:${currentUser.organizationId}`, 25, 60 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many invitation requests. Try again in ${rate.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const body = await readJson(request, 8_000);
    const receiverUserId = typeof body.receiverUserId === "string" ? body.receiverUserId.trim() : "";
    const role = typeof body.role === "string" ? body.role.trim() : "";

    if (!validId(receiverUserId)) {
      return NextResponse.json({ error: "Valid receiver user ID is required." }, { status: 400 });
    }

    if (!role || role.length < 2 || role.length > 60) {
      return NextResponse.json({ error: "Role must be between 2 and 60 characters." }, { status: 400 });
    }

    if (receiverUserId === currentUser.id) {
      return NextResponse.json({ error: "You cannot invite yourself to your own workspace." }, { status: 400 });
    }

    const subState = await resolveOrganizationSubscription(currentUser.organizationId);
    const plan = resolveEffectivePlan(subState.planId, { peopleLimit: subState.customPeopleLimit });

    const txResult = await withTransaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${currentUser.organizationId}))`);
      const peopleRows = await tx
        .select({ value: count() })
        .from(users)
        .where(and(eq(users.organizationId, currentUser.organizationId), eq(users.isActive, true)));
      const activePeople = peopleRows[0]?.value ?? 0;

      if (plan.peopleLimit !== null && activePeople >= plan.peopleLimit) {
        return {
          error: `${plan.name} supports ${plan.peopleLimit} ${plan.peopleLimit === 1 ? "person" : "people"}. Upgrade your plan to invite more team members.`,
          status: 403 as const,
        };
      }

      const targetUser = await tx
        .select({ id: users.id, displayName: users.displayName, organizationId: users.organizationId, isActive: users.isActive })
        .from(users)
        .where(eq(users.id, receiverUserId))
        .limit(1);

      if (!targetUser[0] || !targetUser[0].isActive) {
        return { error: "User not found in system.", status: 404 as const };
      }

      if (targetUser[0].organizationId === currentUser.organizationId) {
        return { error: "This user is already a member of your workspace.", status: 400 as const };
      }

      const existing = await tx
        .select({ id: workspaceInvitations.id })
        .from(workspaceInvitations)
        .where(
          and(
            eq(workspaceInvitations.organizationId, currentUser.organizationId),
            eq(workspaceInvitations.receiverUserId, receiverUserId),
            eq(workspaceInvitations.status, "pending"),
          ),
        )
        .limit(1);

      if (existing[0]) {
        return { error: "An invitation has already been sent to this user.", status: 409 as const };
      }

      const inserted = await tx
        .insert(workspaceInvitations)
        .values({
          organizationId: currentUser.organizationId,
          senderUserId: currentUser.id,
          receiverUserId,
          role,
          status: "pending",
        })
        .returning();

      return { invitation: inserted[0], displayName: targetUser[0].displayName };
    });

    if ("error" in txResult) {
      return NextResponse.json({ error: txResult.error }, { status: txResult.status });
    }

    return NextResponse.json({
      ok: true,
      message: `Invitation request sent to ${txResult.displayName}! They can accept it from their invitations panel.`,
      invitation: txResult.invitation,
    });
  } catch (error) {
    console.error("Invite member error:", error);
    return NextResponse.json({ error: "Failed to send invitation request." }, { status: 500 });
  }
}
