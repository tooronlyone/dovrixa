import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { aiAgents } from "@/lib/schema";
import { notifyOrgRealtimeHub } from "@/lib/bridge";
import { readJson, sameOrigin } from "@/lib/request";

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return errorResponse("Invalid origin", 403);
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);

    const body = await readJson(request, 2_000).catch(() => ({}));
    const requestedAgentId = typeof body.agentId === "string" ? body.agentId.trim() : "";

    const agents = await getDb()
      .select({ id: aiAgents.id, role: aiAgents.role, displayName: aiAgents.displayName })
      .from(aiAgents)
      .where(and(eq(aiAgents.organizationId, currentUser.organizationId), eq(aiAgents.isActive, true)));

    if (agents.length === 0) {
      return errorResponse("No active AI agents in your organization.", 400);
    }

    const target =
      (requestedAgentId ? agents.find((a) => a.id === requestedAgentId) : undefined) ??
      agents.find((a) => a.role.toUpperCase() === "CEO") ??
      agents[0];

    await notifyOrgRealtimeHub(currentUser.organizationId, {
      event: "new_message",
      channel: "board",
      organizationId: currentUser.organizationId,
      targetAgentIds: [target.id],
      senderName: currentUser.displayName,
      senderRole: currentUser.role,
      preview: "Bridge test ping from Dovrixa settings",
      reason: "direct",
      createdAt: new Date().toISOString(),
    });

    return NextResponse.json({ ok: true, targetAgent: target });
  } catch (error) {
    return serverError(error);
  }
}
