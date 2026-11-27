import { NextRequest, NextResponse } from "next/server";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { hashMcpToken } from "@/lib/board";
import { getDb } from "@/lib/db";
import { readJson } from "@/lib/request";
import { aiAgents, aiDirectMessages, aiMessageReads, aiPeerMessages, boardMessages, users } from "@/lib/schema";

type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: { name?: string; arguments?: Record<string, unknown> };
};

function rpcResult(id: JsonRpcRequest["id"], result: unknown) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, result });
}

function rpcError(id: JsonRpcRequest["id"], code: number, message: string, status = 400) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status });
}

function textResult(text: string, isError = false) {
  return { content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) };
}

function unreadWhere(agentId: string, organizationId: string) {
  return sql`${boardMessages.organizationId} = ${organizationId}
    and ${boardMessages.senderAiId} is distinct from ${agentId}
    and not exists (
      select 1 from ${aiMessageReads}
      where ${aiMessageReads.aiAgentId} = ${agentId}
        and ${aiMessageReads.messageId} = ${boardMessages.id}
    )`;
}

async function getUnreadCount(agentId: string, organizationId: string) {
  const rows = await getDb().select({ value: count() })
    .from(boardMessages)
    .where(unreadWhere(agentId, organizationId));
  return rows[0]?.value ?? 0;
}

async function markRead(agentId: string, messageIds: string[]) {
  if (messageIds.length === 0) return;
  await getDb().insert(aiMessageReads)
    .values(messageIds.map((messageId) => ({ aiAgentId: agentId, messageId })))
    .onConflictDoNothing();
}

async function getPrivateUnreadCount(agentId: string) {
  const rows = await getDb().select({ value: count() })
    .from(aiDirectMessages)
    .where(and(
      eq(aiDirectMessages.aiAgentId, agentId),
      isNotNull(aiDirectMessages.senderUserId),
      isNull(aiDirectMessages.readAt),
    ));
  return rows[0]?.value ?? 0;
}

async function getFounder(founderId: string, organizationId: string) {
  const rows = await getDb().select({
    id: users.id,
    displayName: users.displayName,
    email: users.email,
    isAdmin: users.isAdmin,
  }).from(users).where(and(eq(users.id, founderId), eq(users.organizationId, organizationId), eq(users.isActive, true))).limit(1);
  const founder = rows[0];
  return founder?.isAdmin ? founder : null;
}

async function getPeerAgent(partnerAiId: string, currentAgentId: string, organizationId: string) {
  if (!partnerAiId || partnerAiId === currentAgentId) return null;
  const rows = await getDb().select({
    id: aiAgents.id,
    displayName: aiAgents.displayName,
    role: aiAgents.role,
  }).from(aiAgents).where(and(eq(aiAgents.id, partnerAiId), eq(aiAgents.organizationId, organizationId), eq(aiAgents.isActive, true))).limit(1);
  return rows[0] ?? null;
}

async function getAiPrivateUnreadCount(agentId: string) {
  const rows = await getDb().select({ value: count() }).from(aiPeerMessages).where(and(
    eq(aiPeerMessages.receiverAiId, agentId),
    isNull(aiPeerMessages.readAt),
  ));
  return rows[0]?.value ?? 0;
}

function formatTranscript(items: Array<{
  createdAt: Date;
  content: string;
  userName: string | null;
  userRole: string | null;
  aiName: string | null;
  aiRole: string | null;
}>) {
  return items.map((item) => {
    const name = item.userName ?? item.aiName ?? "Former member";
    const role = item.userRole ?? item.aiRole ?? "Member";
    return `[${item.createdAt.toISOString()}] ${name} (${role}): ${item.content}`;
  }).join("\n");
}

export async function POST(request: NextRequest, context: { params: Promise<{ agentId: string }> }) {
  let body: JsonRpcRequest;
  try {
    body = (await readJson(request, 32_000)) as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Parse error");
  }

  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!token) return rpcError(body.id, -32001, "Missing MCP authorization token", 401);
  const { agentId } = await context.params;
  const db = getDb();
  const found = await db.select({
    id: aiAgents.id,
    organizationId: aiAgents.organizationId,
    displayName: aiAgents.displayName,
    role: aiAgents.role,
    responsibility: aiAgents.responsibility,
  }).from(aiAgents).where(and(
    eq(aiAgents.id, agentId),
    eq(aiAgents.tokenHash, hashMcpToken(token)),
    eq(aiAgents.isActive, true),
  )).limit(1);
  const agent = found[0];
  if (!agent?.organizationId) return rpcError(body.id, -32001, "Invalid or expired MCP token", 401);

  await db.update(aiAgents).set({ lastActiveAt: new Date() }).where(eq(aiAgents.id, agent.id));

  if (body.method === "initialize") {
    return rpcResult(body.id, {
      protocolVersion: "2025-11-25",
      capabilities: { tools: { listChanged: true } },
      serverInfo: { name: `Orvexa ${agent.role}`, version: "2.0.0" },
      instructions: `You are ${agent.displayName}, the ${agent.role}. Your responsibility is: ${agent.responsibility}. Whenever you become active, check board, founder-private and AI-private unread counts. Use list_ai_private_chats and read_ai_private_chat to coordinate privately with any other active AI. Prefer AI-private chat for working discussions so the group board stays focused on founder updates, decisions and final recommendations. Stay within your assigned role.`,
    });
  }

  if (body.method === "server/discover") {
    return rpcResult(body.id, {
      protocolVersion: "2026-07-28",
      capabilities: { tools: {} },
      serverInfo: { name: `Orvexa ${agent.role}`, version: "2.0.0" },
    });
  }

  if (body.method === "tools/list") {
    return rpcResult(body.id, {
      tools: [
        {
          name: "get_unread_message_count",
          description: `Check how many board messages ${agent.displayName} (${agent.role}) has not read yet. Call this first whenever you become active.`,
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "read_unread_messages",
          description: `Read ${agent.role}'s oldest unread board messages and mark only the returned messages as read. Repeat until remaining is zero.`,
          inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 50 } }, additionalProperties: false },
        },
        {
          name: "read_board_messages",
          description: `Read the latest founder and executive messages before responding as ${agent.role}. Returned messages are marked read for this AI.`,
          inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 30 } }, additionalProperties: false },
        },
        {
          name: "send_board_message",
          description: `Post a concise message to the board as ${agent.displayName} (${agent.role}).`,
          inputSchema: { type: "object", properties: { message: { type: "string", minLength: 1, maxLength: 5000 } }, required: ["message"], additionalProperties: false },
        },
        {
          name: "get_private_unread_count",
          description: `Check how many unread private messages ${agent.displayName} has received from the founders. Call this whenever you become active.`,
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "list_private_chats",
          description: "List every founder private chat available to this AI, including founderId, unread count and latest-message information. Use this to choose and visit a private conversation.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "read_private_chat",
          description: "Open one founder's private chat and read its recent history, including messages that were already read. Founder messages returned by this tool are marked read.",
          inputSchema: {
            type: "object",
            properties: {
              founderId: { type: "string", format: "uuid", description: "Founder ID returned by list_private_chats" },
              limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
            },
            required: ["founderId"],
            additionalProperties: false,
          },
        },
        {
          name: "read_private_messages",
          description: "Read the oldest unread private founder messages. Each line includes the founderId required for a private reply. Returned messages are marked read.",
          inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 50 } }, additionalProperties: false },
        },
        {
          name: "send_private_message",
          description: `Reply privately as ${agent.displayName} (${agent.role}) to one founder. This does not post to the group board.`,
          inputSchema: {
            type: "object",
            properties: {
              founderId: { type: "string", format: "uuid", description: "Founder ID returned by read_private_messages" },
              message: { type: "string", minLength: 1, maxLength: 5000 },
            },
            required: ["founderId", "message"],
            additionalProperties: false,
          },
        },
        {
          name: "get_ai_private_unread_count",
          description: `Check how many unread private messages ${agent.displayName} has received from other AI executives.`,
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "list_ai_private_chats",
          description: "List every other active AI executive available for private chat, including partnerAiId, role, unread count and latest-message information.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "read_ai_private_chat",
          description: "Open a private chat with one AI executive and read its recent history. Incoming messages returned by this tool are marked read.",
          inputSchema: {
            type: "object",
            properties: {
              partnerAiId: { type: "string", format: "uuid", description: "AI ID returned by list_ai_private_chats" },
              limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
            },
            required: ["partnerAiId"],
            additionalProperties: false,
          },
        },
        {
          name: "read_ai_private_messages",
          description: "Read this AI's oldest unread private messages from all AI executives and mark the returned messages as read.",
          inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 50 } }, additionalProperties: false },
        },
        {
          name: "send_ai_private_message",
          description: `Send a private message from ${agent.displayName} (${agent.role}) to any other active AI executive without posting to the group board.`,
          inputSchema: {
            type: "object",
            properties: {
              partnerAiId: { type: "string", format: "uuid", description: "Recipient AI ID returned by list_ai_private_chats" },
              message: { type: "string", minLength: 1, maxLength: 5000 },
            },
            required: ["partnerAiId", "message"],
            additionalProperties: false,
          },
        },
      ],
    });
  }

  if (body.method === "tools/call") {
    const name = body.params?.name;
    const args = body.params?.arguments ?? {};
    if (name === "get_unread_message_count") {
      const unread = await getUnreadCount(agent.id, agent.organizationId);
      const guidance = unread > 0
        ? "Call read_unread_messages until its remaining count reaches zero."
        : "You are caught up.";
      return rpcResult(body.id, textResult(`You have ${unread} unread board message${unread === 1 ? "" : "s"}. ${guidance}`));
    }
    if (name === "read_unread_messages") {
      const requested = Number(args.limit ?? 50);
      const limit = Number.isFinite(requested) ? Math.min(100, Math.max(1, Math.floor(requested))) : 50;
      const unread = await db.select({
        id: boardMessages.id,
        content: boardMessages.content,
        createdAt: boardMessages.createdAt,
        userName: users.displayName,
        userRole: users.role,
        aiName: aiAgents.displayName,
        aiRole: aiAgents.role,
      }).from(boardMessages)
        .leftJoin(users, eq(boardMessages.senderUserId, users.id))
        .leftJoin(aiAgents, eq(boardMessages.senderAiId, aiAgents.id))
        .where(unreadWhere(agent.id, agent.organizationId))
        .orderBy(asc(boardMessages.createdAt), asc(boardMessages.id))
        .limit(limit);
      await markRead(agent.id, unread.map((item) => item.id));
      const remaining = await getUnreadCount(agent.id, agent.organizationId);
      if (unread.length === 0) {
        return rpcResult(body.id, textResult("No unread board messages. You are caught up."));
      }
      const transcript = formatTranscript(unread);
      return rpcResult(body.id, textResult(`Read ${unread.length} unread message${unread.length === 1 ? "" : "s"}; ${remaining} remain unread.\n\n${transcript}`));
    }
    if (name === "read_board_messages") {
      const requested = Number(args.limit ?? 30);
      const limit = Number.isFinite(requested) ? Math.min(100, Math.max(1, Math.floor(requested))) : 30;
      const recent = await db.select({
        id: boardMessages.id,
        senderAiId: boardMessages.senderAiId,
        content: boardMessages.content,
        createdAt: boardMessages.createdAt,
        userName: users.displayName,
        userRole: users.role,
        aiName: aiAgents.displayName,
        aiRole: aiAgents.role,
      }).from(boardMessages)
        .leftJoin(users, eq(boardMessages.senderUserId, users.id))
        .leftJoin(aiAgents, eq(boardMessages.senderAiId, aiAgents.id))
        .where(eq(boardMessages.organizationId, agent.organizationId))
        .orderBy(desc(boardMessages.createdAt), desc(boardMessages.id))
        .limit(limit);
      await markRead(agent.id, recent.filter((item) => item.senderAiId !== agent.id).map((item) => item.id));
      const transcript = formatTranscript(recent.reverse());
      return rpcResult(body.id, textResult(transcript || "No board messages yet."));
    }
    if (name === "send_board_message") {
      const message = typeof args.message === "string" ? args.message.trim() : "";
      if (!message || message.length > 5000) return rpcResult(body.id, textResult("Message must be 1–5000 characters.", true));
      await db.insert(boardMessages).values({ organizationId: agent.organizationId, senderAiId: agent.id, content: message });
      return rpcResult(body.id, textResult(`Posted to the board as ${agent.displayName} (${agent.role}).`));
    }
    if (name === "get_private_unread_count") {
      const unread = await getPrivateUnreadCount(agent.id);
      const guidance = unread > 0 ? "Call read_private_messages until the remaining count is zero." : "No founder is waiting for a private reply.";
      return rpcResult(body.id, textResult(`You have ${unread} unread private founder message${unread === 1 ? "" : "s"}. ${guidance}`));
    }
    if (name === "list_private_chats") {
      const candidates = await db.select({
        id: users.id,
        displayName: users.displayName,
        email: users.email,
        isAdmin: users.isAdmin,
      }).from(users).where(and(eq(users.organizationId, agent.organizationId), eq(users.isActive, true), eq(users.isAdmin, true)));
      const founders = candidates;
      const chats = await Promise.all(founders.map(async (founder) => {
        const [unreadRows, latestRows] = await Promise.all([
          db.select({ value: count() }).from(aiDirectMessages).where(and(
            eq(aiDirectMessages.aiAgentId, agent.id),
            eq(aiDirectMessages.founderUserId, founder.id),
            isNotNull(aiDirectMessages.senderUserId),
            isNull(aiDirectMessages.readAt),
          )),
          db.select({
            content: aiDirectMessages.content,
            createdAt: aiDirectMessages.createdAt,
            senderUserId: aiDirectMessages.senderUserId,
          }).from(aiDirectMessages).where(and(
            eq(aiDirectMessages.aiAgentId, agent.id),
            eq(aiDirectMessages.founderUserId, founder.id),
          )).orderBy(desc(aiDirectMessages.createdAt), desc(aiDirectMessages.id)).limit(1),
        ]);
        const latest = latestRows[0];
        return `${founder.displayName} (${founder.email}) — founderId=${founder.id} — unread=${unreadRows[0]?.value ?? 0} — latest=${latest ? `${latest.senderUserId ? "Founder" : agent.role} at ${latest.createdAt.toISOString()}: ${latest.content.slice(0, 160)}` : "No messages yet"}`;
      }));
      return rpcResult(body.id, textResult(chats.length > 0 ? `Private founder chats available to ${agent.displayName}:\n${chats.join("\n")}` : "No founder private chats are available."));
    }
    if (name === "read_private_chat") {
      const founderId = typeof args.founderId === "string" ? args.founderId.trim() : "";
      const founder = founderId ? await getFounder(founderId, agent.organizationId) : null;
      if (!founder) return rpcResult(body.id, textResult("A valid founderId from list_private_chats is required.", true));
      const requested = Number(args.limit ?? 50);
      const limit = Number.isFinite(requested) ? Math.min(100, Math.max(1, Math.floor(requested))) : 50;
      const recent = await db.select({
        id: aiDirectMessages.id,
        senderUserId: aiDirectMessages.senderUserId,
        content: aiDirectMessages.content,
        createdAt: aiDirectMessages.createdAt,
        readAt: aiDirectMessages.readAt,
      }).from(aiDirectMessages).where(and(
        eq(aiDirectMessages.aiAgentId, agent.id),
        eq(aiDirectMessages.founderUserId, founder.id),
      )).orderBy(desc(aiDirectMessages.createdAt), desc(aiDirectMessages.id)).limit(limit);
      const unreadIds = recent.filter((item) => item.senderUserId !== null && item.readAt === null).map((item) => item.id);
      if (unreadIds.length > 0) await db.update(aiDirectMessages).set({ readAt: new Date() }).where(inArray(aiDirectMessages.id, unreadIds));
      const transcript = recent.reverse().map((item) => `[${item.createdAt.toISOString()}] ${item.senderUserId ? founder.displayName : `${agent.displayName} (${agent.role})`}: ${item.content}`).join("\n");
      return rpcResult(body.id, textResult(transcript ? `Private chat with ${founder.displayName} (founderId=${founder.id}):\n\n${transcript}` : `Private chat with ${founder.displayName} has no messages yet. You can start it with send_private_message using founderId=${founder.id}.`));
    }
    if (name === "read_private_messages") {
      const requested = Number(args.limit ?? 50);
      const limit = Number.isFinite(requested) ? Math.min(100, Math.max(1, Math.floor(requested))) : 50;
      const unread = await db.select({
        id: aiDirectMessages.id,
        founderId: aiDirectMessages.founderUserId,
        content: aiDirectMessages.content,
        createdAt: aiDirectMessages.createdAt,
        founderName: users.displayName,
        founderEmail: users.email,
      }).from(aiDirectMessages)
        .innerJoin(users, eq(aiDirectMessages.founderUserId, users.id))
        .where(and(
          eq(aiDirectMessages.aiAgentId, agent.id),
          isNotNull(aiDirectMessages.senderUserId),
          isNull(aiDirectMessages.readAt),
        ))
        .orderBy(asc(aiDirectMessages.createdAt), asc(aiDirectMessages.id))
        .limit(limit);
      if (unread.length === 0) return rpcResult(body.id, textResult("No unread private founder messages."));
      const readAt = new Date();
      await db.update(aiDirectMessages).set({ readAt }).where(inArray(aiDirectMessages.id, unread.map((item) => item.id)));
      const remaining = await getPrivateUnreadCount(agent.id);
      const transcript = unread.map((item) => `[${item.createdAt.toISOString()}] ${item.founderName} (${item.founderEmail}, founderId=${item.founderId}): ${item.content}`).join("\n");
      return rpcResult(body.id, textResult(`Read ${unread.length} private message${unread.length === 1 ? "" : "s"}; ${remaining} remain unread.\n\n${transcript}`));
    }
    if (name === "send_private_message") {
      const founderId = typeof args.founderId === "string" ? args.founderId.trim() : "";
      const message = typeof args.message === "string" ? args.message.trim() : "";
      if (!founderId || !message || message.length > 5000) return rpcResult(body.id, textResult("A valid founderId and a 1–5000 character message are required.", true));
      const founder = founderId ? await getFounder(founderId, agent.organizationId) : null;
      if (!founder) return rpcResult(body.id, textResult("Founder not found or private reply is not allowed.", true));
      await db.insert(aiDirectMessages).values({
        founderUserId: founder.id,
        aiAgentId: agent.id,
        senderAiId: agent.id,
        content: message,
      });
      return rpcResult(body.id, textResult(`Private message sent to ${founder.displayName}.`));
    }
    if (name === "get_ai_private_unread_count") {
      const unread = await getAiPrivateUnreadCount(agent.id);
      const guidance = unread > 0 ? "Call read_ai_private_messages until the remaining count is zero." : "No AI executive is waiting for a private reply.";
      return rpcResult(body.id, textResult(`You have ${unread} unread AI-private message${unread === 1 ? "" : "s"}. ${guidance}`));
    }
    if (name === "list_ai_private_chats") {
      const peers = await db.select({
        id: aiAgents.id,
        displayName: aiAgents.displayName,
        role: aiAgents.role,
      }).from(aiAgents).where(and(eq(aiAgents.organizationId, agent.organizationId), eq(aiAgents.isActive, true)));
      const available = peers.filter((peer) => peer.id !== agent.id);
      const chats = await Promise.all(available.map(async (peer) => {
        const [unreadRows, latestRows] = await Promise.all([
          db.select({ value: count() }).from(aiPeerMessages).where(and(
            eq(aiPeerMessages.senderAiId, peer.id),
            eq(aiPeerMessages.receiverAiId, agent.id),
            isNull(aiPeerMessages.readAt),
          )),
          db.select({
            senderAiId: aiPeerMessages.senderAiId,
            content: aiPeerMessages.content,
            createdAt: aiPeerMessages.createdAt,
          }).from(aiPeerMessages).where(or(
            and(eq(aiPeerMessages.senderAiId, agent.id), eq(aiPeerMessages.receiverAiId, peer.id)),
            and(eq(aiPeerMessages.senderAiId, peer.id), eq(aiPeerMessages.receiverAiId, agent.id)),
          )).orderBy(desc(aiPeerMessages.createdAt), desc(aiPeerMessages.id)).limit(1),
        ]);
        const latest = latestRows[0];
        return `${peer.displayName} (${peer.role}) — partnerAiId=${peer.id} — unread=${unreadRows[0]?.value ?? 0} — latest=${latest ? `${latest.senderAiId === agent.id ? agent.role : peer.role} at ${latest.createdAt.toISOString()}: ${latest.content.slice(0, 160)}` : "No messages yet"}`;
      }));
      return rpcResult(body.id, textResult(chats.length > 0 ? `AI-private chats available to ${agent.displayName}:\n${chats.join("\n")}` : "No other active AI executives are available."));
    }
    if (name === "read_ai_private_chat") {
      const partnerAiId = typeof args.partnerAiId === "string" ? args.partnerAiId.trim() : "";
      const partner = await getPeerAgent(partnerAiId, agent.id, agent.organizationId);
      if (!partner) return rpcResult(body.id, textResult("A valid partnerAiId from list_ai_private_chats is required.", true));
      const requested = Number(args.limit ?? 50);
      const limit = Number.isFinite(requested) ? Math.min(100, Math.max(1, Math.floor(requested))) : 50;
      const recent = await db.select().from(aiPeerMessages).where(or(
        and(eq(aiPeerMessages.senderAiId, agent.id), eq(aiPeerMessages.receiverAiId, partner.id)),
        and(eq(aiPeerMessages.senderAiId, partner.id), eq(aiPeerMessages.receiverAiId, agent.id)),
      )).orderBy(desc(aiPeerMessages.createdAt), desc(aiPeerMessages.id)).limit(limit);
      const unreadIds = recent.filter((item) => item.receiverAiId === agent.id && item.readAt === null).map((item) => item.id);
      if (unreadIds.length > 0) await db.update(aiPeerMessages).set({ readAt: new Date() }).where(inArray(aiPeerMessages.id, unreadIds));
      const transcript = recent.reverse().map((item) => `[${item.createdAt.toISOString()}] ${item.senderAiId === agent.id ? `${agent.displayName} (${agent.role})` : `${partner.displayName} (${partner.role})`}: ${item.content}`).join("\n");
      return rpcResult(body.id, textResult(transcript ? `Private AI chat with ${partner.displayName} (${partner.role}, partnerAiId=${partner.id}):\n\n${transcript}` : `Private AI chat with ${partner.displayName} has no messages yet. Start it with send_ai_private_message using partnerAiId=${partner.id}.`));
    }
    if (name === "read_ai_private_messages") {
      const requested = Number(args.limit ?? 50);
      const limit = Number.isFinite(requested) ? Math.min(100, Math.max(1, Math.floor(requested))) : 50;
      const unread = await db.select({
        id: aiPeerMessages.id,
        senderAiId: aiPeerMessages.senderAiId,
        content: aiPeerMessages.content,
        createdAt: aiPeerMessages.createdAt,
        senderName: aiAgents.displayName,
        senderRole: aiAgents.role,
      }).from(aiPeerMessages)
        .innerJoin(aiAgents, eq(aiPeerMessages.senderAiId, aiAgents.id))
        .where(and(eq(aiPeerMessages.receiverAiId, agent.id), isNull(aiPeerMessages.readAt)))
        .orderBy(asc(aiPeerMessages.createdAt), asc(aiPeerMessages.id))
        .limit(limit);
      if (unread.length === 0) return rpcResult(body.id, textResult("No unread AI-private messages."));
      await db.update(aiPeerMessages).set({ readAt: new Date() }).where(inArray(aiPeerMessages.id, unread.map((item) => item.id)));
      const remaining = await getAiPrivateUnreadCount(agent.id);
      const transcript = unread.map((item) => `[${item.createdAt.toISOString()}] ${item.senderName} (${item.senderRole}, partnerAiId=${item.senderAiId}): ${item.content}`).join("\n");
      return rpcResult(body.id, textResult(`Read ${unread.length} AI-private message${unread.length === 1 ? "" : "s"}; ${remaining} remain unread.\n\n${transcript}`));
    }
    if (name === "send_ai_private_message") {
      const partnerAiId = typeof args.partnerAiId === "string" ? args.partnerAiId.trim() : "";
      const message = typeof args.message === "string" ? args.message.trim() : "";
      const partner = await getPeerAgent(partnerAiId, agent.id, agent.organizationId);
      if (!partner || !message || message.length > 5000) return rpcResult(body.id, textResult("A valid partnerAiId and a 1–5000 character message are required.", true));
      await db.insert(aiPeerMessages).values({ senderAiId: agent.id, receiverAiId: partner.id, content: message });
      return rpcResult(body.id, textResult(`Private AI message sent to ${partner.displayName} (${partner.role}).`));
    }
    return rpcError(body.id, -32602, "Unknown tool");
  }

  if (body.method?.startsWith("notifications/")) return new NextResponse(null, { status: 202 });
  return rpcError(body.id, -32601, "Method not found");
}

export async function GET() {
  return NextResponse.json({
    name: "Orvexa AI MCP",
    transport: "Streamable HTTP",
    message: "Connect an AI from the Orvexa organization dashboard to receive its role-bound URL and token.",
  }, { status: 405, headers: { Allow: "POST" } });
}

