import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { aiAgents, organizations } from "@/lib/schema";
import { createBridgeMcpToken, createBridgeToken, getOrgBridgeStatus, mcpTokenFingerprint } from "@/lib/bridge";
import { verifyActiveBridgeToken } from "@/lib/bridge-auth";
import { mcpServerName } from "@/lib/board";

export async function GET(request: NextRequest) {
  try {
    let organizationId: string | null = null;
    let bridgeToken: string | null = null;

    const authHeader = request.headers.get("authorization");
    const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
    const queryToken = request.nextUrl.searchParams.get("token")?.trim() || null;
    const rawToken = bearer || queryToken;

    if (rawToken) {
      const verified = await verifyActiveBridgeToken(rawToken);
      if (!verified) return errorResponse("Invalid or expired bridge token", 401);
      organizationId = verified.organizationId;
      bridgeToken = rawToken;
    } else {
      const currentUser = await getCurrentUser();
      if (!currentUser) return errorResponse("Unauthorized", 401);
      // Bridge tokens unlock every AI in the workspace, so only workspace admins may issue them.
      if (!currentUser.isAdmin) return errorResponse("Only workspace admins can connect the AI bridge.", 403);
      organizationId = currentUser.organizationId;
      bridgeToken = createBridgeToken(currentUser.organizationId, currentUser.id);
    }

    const db = getDb();
    const [orgRows, agents, status] = await Promise.all([
      db.select({ id: organizations.id, name: organizations.name })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1),
      db.select({
        id: aiAgents.id,
        displayName: aiAgents.displayName,
        role: aiAgents.role,
        tokenHash: aiAgents.tokenHash,
      })
        .from(aiAgents)
        .where(and(eq(aiAgents.organizationId, organizationId), eq(aiAgents.isActive, true))),
      getOrgBridgeStatus(organizationId),
    ]);

    if (!orgRows[0]) return errorResponse("Organization not found", 404);

    const origin = request.nextUrl.origin;

    return NextResponse.json({
      organizationId: orgRows[0].id,
      organizationName: orgRows[0].name,
      bridgeToken,
      connectedBridges: status.connectedBridges,
      agents: agents.map((agent) => ({
        id: agent.id,
        displayName: agent.displayName,
        role: agent.role,
        mcpServer: mcpServerName(agent.role, agent.displayName),
        mcpUrl: `${origin}/api/mcp/${agent.id}`,
        mcpToken: agent.tokenHash
          ? createBridgeMcpToken(organizationId, agent.id, mcpTokenFingerprint(agent.tokenHash))
          : null,
      })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError(error);
  }
}
