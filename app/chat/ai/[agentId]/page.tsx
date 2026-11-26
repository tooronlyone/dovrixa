import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { EXECUTIVE_ROLES } from "@/lib/board";
import { getDb } from "@/lib/db";
import { aiAgents } from "@/lib/schema";
import AiChatShell from "../../AiChatShell";

export const dynamic = "force-dynamic";

export default async function AiPrivateChatPage({ params }: { params: Promise<{ agentId: string }> }) {
  const currentUser = await getCurrentUser();
  if (!currentUser) redirect("/login");
  if (!currentUser.isAdmin) redirect("/chat");
  const { agentId } = await params;
  const rows = await getDb().select({
    id: aiAgents.id,
    displayName: aiAgents.displayName,
    role: aiAgents.role,
    responsibility: aiAgents.responsibility,
    avatarColor: aiAgents.avatarColor,
  }).from(aiAgents).where(and(eq(aiAgents.id, agentId), eq(aiAgents.organizationId, currentUser.organizationId), eq(aiAgents.isActive, true))).limit(1);
  const agent = rows[0];
  if (!agent) redirect("/chat");
  const role = EXECUTIVE_ROLES.find((item) => item.role === agent.role);
  return <AiChatShell currentUser={currentUser} agent={{ ...agent, emoji: role?.emoji ?? "🤖" }} />;
}
