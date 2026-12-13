import { and, desc, eq, isNull } from "drizzle-orm";
import { decryptText, encryptText } from "./crypto";
import { getDb } from "./db";
import { aiAgents, aiSignals } from "./schema";

/** "hand" = the AI wants attention (blocked, approval, important news); "question" = it needs an answer. */
export type SignalKind = "hand" | "question";
export type SignalTarget = { userId: string } | { aiId: string };

export const SIGNAL_MAX_CHARS = 500;

function targetWhere(target: SignalTarget) {
  return "userId" in target ? eq(aiSignals.targetUserId, target.userId) : eq(aiSignals.targetAiId, target.aiId);
}

/** Closes the open signals one AI has towards a person or another AI (they replied, or it lowered its hand). */
export async function resolveSignals(aiAgentId: string, target: SignalTarget) {
  await getDb().update(aiSignals).set({ resolvedAt: new Date() })
    .where(and(eq(aiSignals.aiAgentId, aiAgentId), targetWhere(target), isNull(aiSignals.resolvedAt)));
}

export async function resolveAllSignals(aiAgentId: string) {
  const rows = await getDb().update(aiSignals).set({ resolvedAt: new Date() })
    .where(and(eq(aiSignals.aiAgentId, aiAgentId), isNull(aiSignals.resolvedAt)))
    .returning({ id: aiSignals.id });
  return rows.length;
}

/** One open signal per AI and recipient: raising again replaces the previous one instead of piling up. */
export async function raiseSignal(input: {
  organizationId: string;
  aiAgentId: string;
  kind: SignalKind;
  target: SignalTarget;
  text: string;
}) {
  await resolveSignals(input.aiAgentId, input.target);
  await getDb().insert(aiSignals).values({
    organizationId: input.organizationId,
    aiAgentId: input.aiAgentId,
    kind: input.kind,
    targetUserId: "userId" in input.target ? input.target.userId : null,
    targetAiId: "aiId" in input.target ? input.target.aiId : null,
    content: encryptText(input.text, `org:${input.organizationId}`, "ai-signal"),
  });
}

export async function listOpenSignals(organizationId: string, target: SignalTarget) {
  const rows = await getDb().select({
    id: aiSignals.id,
    agentId: aiSignals.aiAgentId,
    kind: aiSignals.kind,
    content: aiSignals.content,
    createdAt: aiSignals.createdAt,
    name: aiAgents.displayName,
    role: aiAgents.role,
  }).from(aiSignals)
    .innerJoin(aiAgents, eq(aiSignals.aiAgentId, aiAgents.id))
    .where(and(
      eq(aiSignals.organizationId, organizationId),
      targetWhere(target),
      isNull(aiSignals.resolvedAt),
      eq(aiAgents.isActive, true),
    ))
    .orderBy(desc(aiSignals.createdAt))
    .limit(50);
  return rows.map(({ content, ...row }) => ({
    ...row,
    text: decryptText(content, `org:${organizationId}`, "ai-signal"),
  }));
}
