import { and, eq } from "drizzle-orm";
import { getDb } from "./db";
import { aiAgents, users } from "./schema";
import { legacyBridgeTokensAllowed, mcpTokenFingerprint, verifyBridgeToken } from "./bridge";

/**
 * Full bridge-token check: signature (verifyBridgeToken),
 * then confirms the holder still has access, so removed admins and regenerated AI tokens are revoked.
 */
export async function verifyActiveBridgeToken(token: string) {
  const verified = verifyBridgeToken(token);
  if (!verified) return null;
  const db = getDb();

  if (verified.userId.startsWith("mcp-")) {
    const agentId = verified.userId.slice(4);
    const rows = await db
      .select({ tokenHash: aiAgents.tokenHash })
      .from(aiAgents)
      .where(and(eq(aiAgents.id, agentId), eq(aiAgents.organizationId, verified.organizationId), eq(aiAgents.isActive, true)))
      .limit(1);
    const fingerprint = mcpTokenFingerprint(rows[0]?.tokenHash);
    if (!fingerprint) return null;
    if (verified.tokenVersion ? verified.tokenVersion !== fingerprint : !legacyBridgeTokensAllowed()) return null;
    return verified;
  }

  const rows = await db
    .select({ isActive: users.isActive, isAdmin: users.isAdmin, accountStatus: users.accountStatus })
    .from(users)
    .where(and(eq(users.id, verified.userId), eq(users.organizationId, verified.organizationId)))
    .limit(1);
  const user = rows[0];
  if (!user?.isActive || !user.isAdmin || user.accountStatus !== "active") return null;
  return verified;
}
