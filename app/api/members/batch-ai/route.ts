import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { createMcpToken, hashMcpToken, mcpServerName } from "@/lib/board";
import { createBridgeMcpToken, mcpTokenFingerprint } from "@/lib/bridge";
import { withTransaction } from "@/lib/db";
import { AI_PRESETS, resolveEffectivePlan } from "@/lib/plans";
import { readJson, sameOrigin } from "@/lib/request";
import { aiAgents } from "@/lib/schema";
import { getHumanAccessStatus, resolveOrganizationSubscription } from "@/lib/subscriptions";
import { errorResponse, serverError } from "@/lib/api";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const currentUser = await getCurrentUser();
    const admin = currentUser?.isAdmin ? currentUser : null;
    if (!admin) return errorResponse("Only the workspace owner can configure AI leaders.", 403);

    const humanAccess = await getHumanAccessStatus(
      admin.id,
      admin.organizationId,
      admin.organizationPlan,
      admin.organizationDowngradedAt,
    );
    if (humanAccess.isOverLimit) {
      return errorResponse(
        "Workspace downgraded to Free. Extra members are in read-only mode until the subscription is renewed.",
        403,
      );
    }

    const body = await readJson(request, 16_000);
    const rawRoles: unknown[] = Array.isArray(body.roles) ? body.roles : [];
    const requestedSet = new Set<string>(
      rawRoles
        .filter((r): r is string => typeof r === "string")
        .map((r) => r.trim())
        .filter(Boolean),
    );
    // CEO is always required/selected
    requestedSet.add("CEO");

    const subState = await resolveOrganizationSubscription(admin.organizationId);
    const plan = resolveEffectivePlan(subState.planId, { aiLimit: subState.customAiLimit, peopleLimit: subState.customPeopleLimit });
    const allowedPresets = AI_PRESETS.slice(0, plan.presetLimit);
    const allowedByRole = new Map<string, (typeof AI_PRESETS)[number]>(
      allowedPresets.map((p) => [p.role, p]),
    );

    const selectedPresets: Array<(typeof AI_PRESETS)[number]> = [];
    for (const role of requestedSet) {
      const preset = allowedByRole.get(role);
      if (preset) selectedPresets.push(preset);
    }

    if (selectedPresets.length === 0) {
      return errorResponse("Select at least one available AI role.", 400);
    }

    const txResult = await withTransaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${admin.organizationId}))`);
      const currentAgents = await tx
        .select()
        .from(aiAgents)
        .where(eq(aiAgents.organizationId, admin.organizationId));

      const activeByRole = new Map(
        currentAgents.filter((a) => a.isActive).map((a) => [a.role, a]),
      );
      const anyByRole = new Map(currentAgents.map((a) => [a.role, a]));

      const toActivate = selectedPresets.filter((p) => !activeByRole.has(p.role));
      const totalAfter = activeByRole.size + toActivate.length;
      if (plan.aiLimit !== null && totalAfter > plan.aiLimit) {
        return {
          error: `${plan.name} supports up to ${plan.aiLimit} active AI members. Upgrade your plan to add more.`,
          status: 403 as const,
        };
      }

      let createdCount = 0;
      for (const preset of toActivate) {
        const token = createMcpToken();
        const existing = anyByRole.get(preset.role);
        const values = {
          organizationId: admin.organizationId,
          displayName: preset.displayName,
          role: preset.role,
          responsibility: preset.responsibility,
          tokenHash: hashMcpToken(token),
          isActive: true,
          createdBy: admin.id,
          updatedAt: new Date(),
        };
        if (existing) {
          await tx
            .update(aiAgents)
            .set(values)
            .where(and(eq(aiAgents.id, existing.id), eq(aiAgents.organizationId, admin.organizationId)));
        } else {
          await tx.insert(aiAgents).values(values);
        }
        createdCount += 1;
      }

      const finalActive = await tx
        .select({
          id: aiAgents.id,
          displayName: aiAgents.displayName,
          role: aiAgents.role,
          responsibility: aiAgents.responsibility,
          isActive: aiAgents.isActive,
          tokenHash: aiAgents.tokenHash,
        })
        .from(aiAgents)
        .where(and(eq(aiAgents.organizationId, admin.organizationId), eq(aiAgents.isActive, true)));

      return { createdCount, finalActive };
    });

    if ("error" in txResult) {
      return errorResponse(txResult.error ?? "Failed to configure AIs.", txResult.status ?? 400);
    }

    const origin = request.nextUrl.origin;
    const mcpServers: Record<string, { type: "http"; url: string; headers: { Authorization: string } }> = {};
    for (const agent of txResult.finalActive) {
      const serverName = mcpServerName(agent.role, agent.displayName);
      if (!agent.tokenHash) continue;
      const token = createBridgeMcpToken(admin.organizationId, agent.id, mcpTokenFingerprint(agent.tokenHash));
      mcpServers[serverName] = {
        type: "http",
        url: `${origin}/api/mcp/${agent.id}`,
        headers: { Authorization: `Bearer ${token}` },
      };
    }

    return NextResponse.json({
      createdCount: txResult.createdCount,
      totalActive: txResult.finalActive.length,
      mcpConfig: JSON.stringify({ mcpServers }, null, 2),
    });
  } catch (error) {
    return serverError(error);
  }
}
