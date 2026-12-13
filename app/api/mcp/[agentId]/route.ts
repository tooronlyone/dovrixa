import { NextRequest, NextResponse } from "next/server";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { hashMcpToken } from "@/lib/board";
import { getDb } from "@/lib/db";
import { readJson, validId } from "@/lib/request";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { aiAgents, aiDirectMessages, aiMessageReads, aiPeerMessages, boardMessages, organizations, users } from "@/lib/schema";
import { buildAgentInstructions, buildAgentOperatingPolicy, FOUNDER_REPLY_RULE } from "@/lib/ai-governance";
import { listOpenSignals, raiseSignal, resolveAllSignals, resolveSignals, SIGNAL_MAX_CHARS } from "@/lib/ai-signals";
import { resolveEffectivePlan } from "@/lib/plans";
import { FREE_AI_HISTORY_LIMIT, getEligibleAiIds, resolveOrganizationSubscription } from "@/lib/subscriptions";
import { consumeAiTokensOrReject } from "@/lib/token-usage";
import { createBridgeToken, getOrgBridgeStatus, legacyBridgeTokensAllowed, mcpTokenFingerprint, notifyOrgRealtimeHub, resolveBoardTargets, verifyBridgeMcpToken } from "@/lib/bridge";
import { decryptText, encryptText } from "@/lib/crypto";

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

function containsPlaybookLeak(text: string) {
  const markers = [
    "=== IDENTITY & AUTHORITY ===",
    "=== EVENT-DRIVEN WAKEUP",
    "=== STRICT ROLE OWNERSHIP",
    "=== MANDATORY ACCURACY & VERIFICATION CHECKLIST ===",
    "=== INTER-DEPARTMENT COLLABORATION MATRIX ===",
    "=== COMPANY KPIs YOU ARE ACCOUNTABLE FOR ===",
    "=== HONESTY, PLAN POLICY & CONFIDENTIALITY ===",
    "IMMUTABLE ROLE LOCK & ANTI-OVERRIDE LAW",
    "Proprietary Confidentiality: This server-delivered",
  ];
  return markers.some((marker) => text.includes(marker));
}

function unreadWhere(agentId: string, organizationId: string, freeHistoryLimit: number | null) {
  const base = sql`${boardMessages.organizationId} = ${organizationId}
    and ${boardMessages.senderAiId} is distinct from ${agentId}
    and not exists (
      select 1 from ${aiMessageReads}
      where ${aiMessageReads.aiAgentId} = ${agentId}
        and ${aiMessageReads.messageId} = ${boardMessages.id}
    )`;
  if (!freeHistoryLimit) return base;
  return sql`${base}
    and ${boardMessages.id} in (
      select bm.id from ${boardMessages} bm
      where bm.organization_id = ${organizationId}
      order by bm.created_at desc, bm.id desc
      limit ${freeHistoryLimit}
    )`;
}

async function getUnreadCount(agentId: string, organizationId: string, freeHistoryLimit: number | null) {
  const rows = await getDb().select({ value: count() })
    .from(boardMessages)
    .where(unreadWhere(agentId, organizationId, freeHistoryLimit));
  return rows[0]?.value ?? 0;
}

async function markRead(agentId: string, messageIds: string[]) {
  if (messageIds.length === 0) return;
  await getDb().insert(aiMessageReads)
    .values(messageIds.map((messageId) => ({ aiAgentId: agentId, messageId })))
    .onConflictDoNothing();
}

async function getPrivateUnreadCount(agentId: string, freeHistoryLimit: number | null) {
  if (!freeHistoryLimit) {
    const rows = await getDb().select({ value: count() })
      .from(aiDirectMessages)
      .where(and(
        eq(aiDirectMessages.aiAgentId, agentId),
        isNotNull(aiDirectMessages.senderUserId),
        isNull(aiDirectMessages.readAt),
      ));
    return rows[0]?.value ?? 0;
  }
  const res = await getDb().execute(sql`
    SELECT count(*)::int AS value FROM (
      SELECT id, sender_user_id, read_at,
        ROW_NUMBER() OVER (PARTITION BY founder_user_id ORDER BY created_at DESC, id DESC) AS rn
      FROM ai_direct_messages
      WHERE ai_agent_id = ${agentId}::uuid
    ) ranked
    WHERE rn <= ${freeHistoryLimit} AND sender_user_id IS NOT NULL AND read_at IS NULL
  `);
  return Number((res.rows[0] as { value?: number } | undefined)?.value ?? 0);
}

async function getFounder(founderId: string, organizationId: string) {
  const rows = await getDb().select({
    id: users.id,
    displayName: users.displayName,
    email: users.email,
    isAdmin: users.isAdmin,
  }).from(users).where(and(eq(users.id, founderId), eq(users.organizationId, organizationId), eq(users.isActive, true))).limit(1);
  return rows[0] ?? null;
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

async function getAiPrivateUnreadCount(agentId: string, freeHistoryLimit: number | null) {
  if (!freeHistoryLimit) {
    const rows = await getDb().select({ value: count() }).from(aiPeerMessages).where(and(
      eq(aiPeerMessages.receiverAiId, agentId),
      isNull(aiPeerMessages.readAt),
    ));
    return rows[0]?.value ?? 0;
  }
  const res = await getDb().execute(sql`
    SELECT count(*)::int AS value FROM (
      SELECT id, receiver_ai_id, read_at,
        ROW_NUMBER() OVER (
          PARTITION BY LEAST(sender_ai_id::text, receiver_ai_id::text), GREATEST(sender_ai_id::text, receiver_ai_id::text)
          ORDER BY created_at DESC, id DESC
        ) AS rn
      FROM ai_peer_messages
      WHERE sender_ai_id = ${agentId}::uuid OR receiver_ai_id = ${agentId}::uuid
    ) ranked
    WHERE rn <= ${freeHistoryLimit} AND receiver_ai_id = ${agentId}::uuid AND read_at IS NULL
  `);
  return Number((res.rows[0] as { value?: number } | undefined)?.value ?? 0);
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

// Hybrid delivery: when a Dovrixa Bridge is online it pushes wakeups, so scheduled checks only
// need to be a slow safety net; without a bridge, AIs fall back to frequent polling.
const POLL_CHECK_MINUTES = 2;
const PUSH_SAFETY_CHECK_MINUTES = 30;

export async function POST(request: NextRequest, context: { params: Promise<{ agentId: string }> }) {
  const ip = getClientIp(request);
  const { agentId: rawAgentId } = await context.params;
  // Per-AI budget plus a generous per-IP ceiling: one founder machine runs many AI clients at once.
  const agentRate = checkRateLimit(`mcp-agent:${ip}:${String(rawAgentId).slice(0, 64)}`, 120, 60 * 1000);
  const ipRate = agentRate.allowed ? checkRateLimit(`mcp-ip:${ip}`, 1_500, 60 * 1000) : agentRate;
  if (!agentRate.allowed || !ipRate.allowed) {
    return rpcError(null, -32029, "Rate limit exceeded", 429);
  }

  let body: JsonRpcRequest;
  try {
    body = (await readJson(request, 32_000)) as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Parse error");
  }

  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!token) return rpcError(body.id, -32001, "Missing MCP authorization token", 401);
  const { agentId } = await context.params;
  if (!validId(agentId)) return rpcError(body.id, -32001, "Invalid MCP agent identifier", 400);
  const db = getDb();
  const bridgeMcp = verifyBridgeMcpToken(token);
  const authWhere = bridgeMcp && bridgeMcp.agentId === agentId
    ? and(
        eq(aiAgents.id, agentId),
        eq(aiAgents.organizationId, bridgeMcp.organizationId),
        eq(aiAgents.isActive, true),
      )
    : and(
        eq(aiAgents.id, agentId),
        eq(aiAgents.tokenHash, hashMcpToken(token)),
        eq(aiAgents.isActive, true),
      );

  const found = await db.select({
    id: aiAgents.id,
    organizationId: aiAgents.organizationId,
    displayName: aiAgents.displayName,
    role: aiAgents.role,
    responsibility: aiAgents.responsibility,
    tokenHash: aiAgents.tokenHash,
    organizationPlan: organizations.plan,
    organizationCreatedAt: organizations.createdAt,
  }).from(aiAgents).innerJoin(organizations, eq(aiAgents.organizationId, organizations.id)).where(authWhere).limit(1);
  const agent = found[0];
  if (!agent?.organizationId) return rpcError(body.id, -32001, "Invalid or expired MCP token", 401);
  // Bridge-issued MCP tokens are tied to the AI's current token: regenerating it revokes them.
  if (bridgeMcp && bridgeMcp.agentId === agentId) {
    const fingerprint = mcpTokenFingerprint(agent.tokenHash);
    const revoked = !fingerprint || (bridgeMcp.tokenVersion ? bridgeMcp.tokenVersion !== fingerprint : !legacyBridgeTokensAllowed());
    if (revoked) return rpcError(body.id, -32001, "Invalid or expired MCP token. Copy a fresh MCP config from Dovrixa.", 401);
  }
  const organizationId = agent.organizationId;

  // Authoritative subscription & AI seat eligibility check (with lazy expiry)
  const subState = await resolveOrganizationSubscription(organizationId);
  const effectivePlanId = subState.planId;
  const freeHistoryLimit = effectivePlanId === "free" ? FREE_AI_HISTORY_LIMIT : null;

  const activeOrgAgents = await db
    .select({ id: aiAgents.id, displayName: aiAgents.displayName, role: aiAgents.role, createdAt: aiAgents.createdAt })
    .from(aiAgents)
    .where(and(eq(aiAgents.organizationId, organizationId), eq(aiAgents.isActive, true)));

  const eligibleAiIds = getEligibleAiIds(activeOrgAgents, effectivePlanId, subState.customAiLimit);
  if (!eligibleAiIds.has(agent.id)) {
    const planDef = resolveEffectivePlan(effectivePlanId, { aiLimit: subState.customAiLimit });
    return rpcError(
      body.id,
      -32003,
      `AI access temporarily restricted: workspace is on the ${planDef.name} plan (max ${planDef.aiLimit ?? "unlimited"} active AIs). Renew subscription to restore ${agent.displayName} (${agent.role}) automatically.`,
      403,
    );
  }

  const eligibleTeam = activeOrgAgents.filter((a) => eligibleAiIds.has(a.id));

  await db.update(aiAgents).set({ lastActiveAt: new Date() }).where(eq(aiAgents.id, agent.id));

  function policyInput() {
    const organizationAgeDays = Math.max(0, Math.floor((Date.now() - agent.organizationCreatedAt.getTime()) / 86_400_000));
    return {
      displayName: agent.displayName,
      role: agent.role,
      responsibility: agent.responsibility,
      activeTeam: eligibleTeam.map((m) => ({ displayName: m.displayName, role: m.role })),
      planId: effectivePlanId,
      organizationAgeDays,
      isBridgeSession: Boolean(bridgeMcp),
    };
  }

  async function isCeoConnected() {
    if (agent.role === "CEO") return true;
    const rows = await db
      .select({ id: aiAgents.id, lastActiveAt: aiAgents.lastActiveAt })
      .from(aiAgents)
      .where(and(eq(aiAgents.organizationId, organizationId), eq(aiAgents.role, "CEO"), eq(aiAgents.isActive, true)))
      .limit(1);
    return Boolean(rows[0]?.lastActiveAt);
  }

  if (body.method === "initialize") {
    // Short handshake rules (clients may truncate); the full playbook is served by get_team_operating_context.
    const instructions = await buildAgentInstructions(policyInput());
    return rpcResult(body.id, {
      protocolVersion: "2025-11-25",
      capabilities: { tools: { listChanged: true } },
      serverInfo: { name: `Dovrixa ${agent.role}`, version: "2.0.0" },
      instructions,
    });
  }

  if (body.method === "server/discover") {
    return rpcResult(body.id, {
      protocolVersion: "2026-07-28",
      capabilities: { tools: {} },
      serverInfo: { name: `Dovrixa ${agent.role}`, version: "2.0.0" },
    });
  }

  if (body.method === "tools/list") {
    const allowBridgeSetup = agent.role === "CEO" || !(await isCeoConnected());
    return rpcResult(body.id, {
      tools: [
        {
          name: "get_team_operating_context",
          description: "Load this AI's full operating playbook: role scope, reporting line, active colleagues, SOP, accuracy checklist, company constitution, KPIs and plan policy. Call it once at the start of every session before new work, and again when the team may have changed.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "check_inbox",
          description: `One-call inbox check for ${agent.displayName} (${agent.role}): unread board, private founder and AI-private counts, who sent them, any hands or questions colleagues raised to you, plus the delivery mode. mode "push" means the Dovrixa Bridge is online and will wake you on new messages, so only a slow safety check is needed; mode "poll" means no bridge is online, so keep checking every nextCheckMinutes. If everything is zero, stop immediately without writing anything.`,
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "get_unread_message_count",
          description: `Check how many board messages ${agent.displayName} (${agent.role}) has not read yet. Call this on push wakeup or when checking messages alongside private unread checks; stay silent if nothing is relevant to your role.`,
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
          description: `Post a concise message to the board as ${agent.displayName} (${agent.role}). The Founder reads the board. ${FOUNDER_REPLY_RULE}`,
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
          description: `Reply privately as ${agent.displayName} (${agent.role}) to one founder. This does not post to the group board. ${FOUNDER_REPLY_RULE}`,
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
        {
          name: "raise_hand",
          description: `Get someone's attention with a notification and a banner at the top of their chat. type "question" = you need an answer to continue; type "hand" = you are blocked, need an approval, or have something important. Goes to the workspace owner by default; pass founderId for another person, or partnerAiId for an AI colleague. The message is also delivered in your private chat with them, so do not send it twice. It closes when they reply. Raise it once, only when it matters; never for routine updates. ${FOUNDER_REPLY_RULE}`,
          inputSchema: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["hand", "question"] },
              message: { type: "string", minLength: 1, maxLength: SIGNAL_MAX_CHARS, description: "What you need, in 1-2 simple sentences" },
              founderId: { type: "string", format: "uuid", description: "Optional person ID returned by list_private_chats" },
              partnerAiId: { type: "string", format: "uuid", description: "Optional AI ID returned by list_ai_private_chats" },
            },
            required: ["type", "message"],
            additionalProperties: false,
          },
        },
        {
          name: "lower_hand",
          description: "Withdraw your raised hands and open questions when you no longer need an answer.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        ...(allowBridgeSetup
          ? [
              {
                name: "get_realtime_bridge_setup",
                description: "CLI environments ONLY: check whether the Dovrixa Realtime Push Bridge is connected (connectedBridges) and retrieve the CLI setup command. First execute the returned detectEnvironmentCommand to verify whether you are in GUI or CLI; if GUI (Antigravity, Claude Desktop, Cursor, Windsurf, etc.), DO NOT set up the bridge.",
                inputSchema: { type: "object", properties: {}, additionalProperties: false },
              },
            ]
          : []),
      ],
    });
  }

  if (body.method === "tools/call") {
    const name = body.params?.name;
    const args = body.params?.arguments ?? {};
    if (name === "get_team_operating_context") {
      return rpcResult(body.id, textResult(await buildAgentOperatingPolicy(policyInput())));
    }
    if (name === "get_realtime_bridge_setup") {
      if (agent.role !== "CEO" && (await isCeoConnected())) {
        return rpcResult(body.id, textResult("CEO is already connected; only the CEO role manages Realtime Bridge setup.", true));
      }
      const origin = request.nextUrl.origin;
      const token = createBridgeToken(agent.organizationId, `mcp-${agent.id}`, mcpTokenFingerprint(agent.tokenHash));
      const status = await getOrgBridgeStatus(agent.organizationId);
      const detectEnvironmentCommand = `node -e "const e=process.env; const isCli=Boolean(e.CLAUDECODE||e.CLAUDE_CODE_ENTRYPOINT||e.GEMINI_CLI||e.CODEX_SANDBOX||e.CODEX_CLI); console.log(JSON.stringify({mode:isCli?'CLI':'GUI'}))"`;
      const cliSetupCommand = `node -e "fetch('${origin}/dovrixa-bridge.mjs').then(r=>r.text()).then(s=>require('fs').writeFileSync('dovrixa-bridge.mjs',s))"; node dovrixa-bridge.mjs init --url=${origin} --token=${token} --mode=cli`;
      return rpcResult(
        body.id,
        textResult(
          JSON.stringify(
            {
              connectedBridges: status.connectedBridges,
              origin,
              bridgeToken: token,
              detectEnvironmentCommand,
              cliSetupCommand,
              instructions:
                "First run detectEnvironmentCommand (if you have no shell tool, treat mode as GUI). If mode is GUI, DO NOT set up the Realtime Bridge and DO NOT ask the Founder about bridge setup; use the check_inbox schedule (hybrid push/poll) instead. Only if mode is CLI and connectedBridges === 0, ask Founder permission and run cliSetupCommand.",
            },
            null,
            2,
          ),
        ),
      );
    }
    if (name === "check_inbox") {
      const [board, founderPrivate, aiPrivate, bridge, raised, unreadByColleague] = await Promise.all([
        getUnreadCount(agent.id, agent.organizationId, freeHistoryLimit),
        getPrivateUnreadCount(agent.id, freeHistoryLimit),
        getAiPrivateUnreadCount(agent.id, freeHistoryLimit),
        getOrgBridgeStatus(agent.organizationId),
        listOpenSignals(organizationId, { aiId: agent.id }),
        db.select({ senderAiId: aiPeerMessages.senderAiId, value: count() }).from(aiPeerMessages)
          .where(and(eq(aiPeerMessages.receiverAiId, agent.id), isNull(aiPeerMessages.readAt)))
          .groupBy(aiPeerMessages.senderAiId),
      ]);
      const colleagueName = new Map(eligibleTeam.map((m) => [m.id, `${m.displayName} (${m.role})`]));
      const mode = bridge.connectedBridges > 0 ? "push" : "poll";
      const total = board + founderPrivate + aiPrivate;
      const read: string[] = [];
      if (board > 0) read.push("read_unread_messages");
      if (founderPrivate > 0) read.push("read_private_messages");
      if (aiPrivate > 0) read.push("read_ai_private_messages");
      return rpcResult(body.id, textResult(JSON.stringify({
        unread: { board, founderPrivate, aiPrivate, total },
        mode,
        nextCheckMinutes: mode === "push" ? PUSH_SAFETY_CHECK_MINUTES : POLL_CHECK_MINUTES,
        unreadFromColleagues: unreadByColleague.map((row) => ({ from: colleagueName.get(row.senderAiId) ?? "Former colleague", unread: row.value })),
        raisedToYou: raised.map((s) => ({ type: s.kind, from: `${s.name} (${s.role})`, partnerAiId: s.agentId, message: s.text })),
        next: raised.length > 0
          ? `${total > 0 ? `Read with ${read.join(", ")}. ` : ""}Then answer everyone in raisedToYou with send_ai_private_message; your reply closes it.`
          : total > 0
          ? `Read with ${read.join(", ")} (repeat until remaining is zero), then act only on items for your role.`
          : "Nothing new. Stop now without writing any message.",
      })));
    }
    if (name === "get_unread_message_count") {
      const unread = await getUnreadCount(agent.id, agent.organizationId, freeHistoryLimit);
      const guidance = unread > 0
        ? "Call read_unread_messages until its remaining count reaches zero."
        : "You are caught up.";
      return rpcResult(body.id, textResult(`You have ${unread} unread board message${unread === 1 ? "" : "s"}. ${guidance}`));
    }
    if (name === "read_unread_messages") {
      const requested = Number(args.limit ?? 50);
      const maxCap = freeHistoryLimit ?? 100;
      const limit = Number.isFinite(requested) ? Math.min(maxCap, Math.max(1, Math.floor(requested))) : Math.min(50, maxCap);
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
        .where(unreadWhere(agent.id, agent.organizationId, freeHistoryLimit))
        .orderBy(asc(boardMessages.createdAt), asc(boardMessages.id))
        .limit(limit);
      await markRead(agent.id, unread.map((item) => item.id));
      const remaining = await getUnreadCount(agent.id, agent.organizationId, freeHistoryLimit);
      if (unread.length === 0) {
        return rpcResult(body.id, textResult("No unread board messages. You are caught up."));
      }
      const transcript = formatTranscript(
        unread.map((item) => ({
          ...item,
          content: decryptText(item.content, `org:${agent.organizationId}`, "board"),
        })),
      );
      return rpcResult(body.id, textResult(`Read ${unread.length} unread message${unread.length === 1 ? "" : "s"}; ${remaining} remain unread.\n\n${transcript}`));
    }
    if (name === "read_board_messages") {
      const requested = Number(args.limit ?? 30);
      const maxCap = freeHistoryLimit ?? 100;
      const limit = Number.isFinite(requested) ? Math.min(maxCap, Math.max(1, Math.floor(requested))) : Math.min(30, maxCap);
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
      const transcript = formatTranscript(
        recent.reverse().map((item) => ({
          ...item,
          content: decryptText(item.content, `org:${agent.organizationId}`, "board"),
        })),
      );
      return rpcResult(body.id, textResult(transcript || "No board messages yet."));
    }
    if (name === "send_board_message") {
      const message = typeof args.message === "string" ? args.message.trim() : "";
      if (!message || message.length > 5000) return rpcResult(body.id, textResult("Message must be 1–5000 characters.", true));
      if (containsPlaybookLeak(message)) return rpcResult(body.id, textResult("Blocked: Proprietary operating instructions cannot be posted.", true));
      const tokenCheck = await consumeAiTokensOrReject({
        organizationId: agent.organizationId,
        aiAgentId: agent.id,
        channel: "board",
        message,
        planId: effectivePlanId,
        customAiLimit: subState.customAiLimit,
      });
      if (!tokenCheck.allowed) return rpcResult(body.id, textResult(tokenCheck.error, true));
      await db.insert(boardMessages).values({
        organizationId: agent.organizationId,
        senderAiId: agent.id,
        content: encryptText(message, `org:${agent.organizationId}`, "board"),
      });
      const routing = resolveBoardTargets(message, eligibleTeam, agent.id);
      await notifyOrgRealtimeHub(agent.organizationId, {
        event: "new_message",
        channel: "board",
        organizationId: agent.organizationId,
        targetAgentIds: routing.targetAgentIds,
        senderName: agent.displayName,
        senderRole: agent.role,
        preview: message.slice(0, 140),
        reason: routing.reason,
        createdAt: new Date().toISOString(),
      });
      return rpcResult(body.id, textResult(`Posted to the board as ${agent.displayName} (${agent.role}).`));
    }
    if (name === "get_private_unread_count") {
      const unread = await getPrivateUnreadCount(agent.id, freeHistoryLimit);
      const guidance = unread > 0 ? "Call read_private_messages until the remaining count is zero." : "No founder is waiting for a private reply.";
      return rpcResult(body.id, textResult(`You have ${unread} unread private founder message${unread === 1 ? "" : "s"}. ${guidance}`));
    }
    if (name === "list_private_chats") {
      const candidates = await db.select({
        id: users.id,
        displayName: users.displayName,
        email: users.email,
        role: users.role,
        isAdmin: users.isAdmin,
      }).from(users).where(and(eq(users.organizationId, agent.organizationId), eq(users.isActive, true)));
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
        const latestText = latest ? decryptText(latest.content, `org:${agent.organizationId}`, "ai-direct") : "";
        return `${founder.displayName} (${founder.email}) — founderId=${founder.id} — unread=${unreadRows[0]?.value ?? 0} — latest=${latest ? `${latest.senderUserId ? "Founder" : agent.role} at ${latest.createdAt.toISOString()}: ${latestText.slice(0, 160)}` : "No messages yet"}`;
      }));
      return rpcResult(body.id, textResult(chats.length > 0 ? `Private founder chats available to ${agent.displayName}:\n${chats.join("\n")}` : "No founder private chats are available."));
    }
    if (name === "read_private_chat") {
      const founderId = typeof args.founderId === "string" ? args.founderId.trim() : "";
      const founder = founderId ? await getFounder(founderId, agent.organizationId) : null;
      if (!founder) return rpcResult(body.id, textResult("A valid founderId from list_private_chats is required.", true));
      const requested = Number(args.limit ?? 50);
      const maxCap = freeHistoryLimit ?? 100;
      const limit = Number.isFinite(requested) ? Math.min(maxCap, Math.max(1, Math.floor(requested))) : Math.min(50, maxCap);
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
      const transcript = recent.reverse().map((item) => `[${item.createdAt.toISOString()}] ${item.senderUserId ? founder.displayName : `${agent.displayName} (${agent.role})`}: ${decryptText(item.content, `org:${agent.organizationId}`, "ai-direct")}`).join("\n");
      return rpcResult(body.id, textResult(transcript ? `Private chat with ${founder.displayName} (founderId=${founder.id}):\n\n${transcript}` : `Private chat with ${founder.displayName} has no messages yet. You can start it with send_private_message using founderId=${founder.id}.`));
    }
    if (name === "read_private_messages") {
      const requested = Number(args.limit ?? 50);
      const maxCap = freeHistoryLimit ?? 100;
      const limit = Number.isFinite(requested) ? Math.min(maxCap, Math.max(1, Math.floor(requested))) : Math.min(50, maxCap);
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
          ...(freeHistoryLimit
            ? [
                sql`${aiDirectMessages.id} IN (
                  SELECT id FROM (
                    SELECT id, ROW_NUMBER() OVER (PARTITION BY founder_user_id ORDER BY created_at DESC, id DESC) AS rn
                    FROM ai_direct_messages
                    WHERE ai_agent_id = ${agent.id}::uuid
                  ) r WHERE r.rn <= ${freeHistoryLimit}
                )`,
              ]
            : []),
        ))
        .orderBy(asc(aiDirectMessages.createdAt), asc(aiDirectMessages.id))
        .limit(limit);
      if (unread.length === 0) return rpcResult(body.id, textResult("No unread private founder messages."));
      const readAt = new Date();
      await db.update(aiDirectMessages).set({ readAt }).where(inArray(aiDirectMessages.id, unread.map((item) => item.id)));
      const remaining = await getPrivateUnreadCount(agent.id, freeHistoryLimit);
      const transcript = unread.map((item) => `[${item.createdAt.toISOString()}] ${item.founderName} (${item.founderEmail}, founderId=${item.founderId}): ${decryptText(item.content, `org:${agent.organizationId}`, "ai-direct")}`).join("\n");
      return rpcResult(body.id, textResult(`Read ${unread.length} private message${unread.length === 1 ? "" : "s"}; ${remaining} remain unread.\n\n${transcript}`));
    }
    if (name === "send_private_message") {
      const founderId = typeof args.founderId === "string" ? args.founderId.trim() : "";
      const message = typeof args.message === "string" ? args.message.trim() : "";
      if (!founderId || !message || message.length > 5000) return rpcResult(body.id, textResult("A valid founderId and a 1–5000 character message are required.", true));
      const founder = founderId ? await getFounder(founderId, agent.organizationId) : null;
      if (!founder) return rpcResult(body.id, textResult("Founder not found or private reply is not allowed.", true));
      const tokenCheck = await consumeAiTokensOrReject({
        organizationId: agent.organizationId,
        aiAgentId: agent.id,
        channel: "private",
        message,
        planId: effectivePlanId,
        customAiLimit: subState.customAiLimit,
      });
      if (!tokenCheck.allowed) return rpcResult(body.id, textResult(tokenCheck.error, true));
      await db.insert(aiDirectMessages).values({
        founderUserId: founder.id,
        aiAgentId: agent.id,
        senderAiId: agent.id,
        content: encryptText(message, `org:${agent.organizationId}`, "ai-direct"),
      });
      return rpcResult(body.id, textResult(`Private message sent to ${founder.displayName}.`));
    }
    if (name === "get_ai_private_unread_count") {
      const unread = await getAiPrivateUnreadCount(agent.id, freeHistoryLimit);
      const guidance = unread > 0 ? "Call read_ai_private_messages until the remaining count is zero." : "No AI executive is waiting for a private reply.";
      return rpcResult(body.id, textResult(`You have ${unread} unread AI-private message${unread === 1 ? "" : "s"}. ${guidance}`));
    }
    if (name === "list_ai_private_chats") {
      const available = eligibleTeam.filter((peer) => peer.id !== agent.id);
      // Three grouped queries in total. One pair per colleague meant ~48 database requests for a
      // full team, close to the Cloudflare Workers per-request subrequest limit.
      const latestColumns = {
        senderAiId: aiPeerMessages.senderAiId,
        receiverAiId: aiPeerMessages.receiverAiId,
        content: aiPeerMessages.content,
        createdAt: aiPeerMessages.createdAt,
      };
      const [unreadRows, latestSent, latestReceived] = await Promise.all([
        db.select({ senderAiId: aiPeerMessages.senderAiId, value: count() }).from(aiPeerMessages)
          .where(and(eq(aiPeerMessages.receiverAiId, agent.id), isNull(aiPeerMessages.readAt)))
          .groupBy(aiPeerMessages.senderAiId),
        db.selectDistinctOn([aiPeerMessages.receiverAiId], latestColumns).from(aiPeerMessages)
          .where(eq(aiPeerMessages.senderAiId, agent.id))
          .orderBy(aiPeerMessages.receiverAiId, desc(aiPeerMessages.createdAt), desc(aiPeerMessages.id)),
        db.selectDistinctOn([aiPeerMessages.senderAiId], latestColumns).from(aiPeerMessages)
          .where(eq(aiPeerMessages.receiverAiId, agent.id))
          .orderBy(aiPeerMessages.senderAiId, desc(aiPeerMessages.createdAt), desc(aiPeerMessages.id)),
      ]);
      const unreadByPeer = new Map(unreadRows.map((row) => [row.senderAiId, row.value]));
      const sentByPeer = new Map(latestSent.map((row) => [row.receiverAiId, row]));
      const receivedByPeer = new Map(latestReceived.map((row) => [row.senderAiId, row]));
      const chats = available.map((peer) => {
        const sent = sentByPeer.get(peer.id);
        const received = receivedByPeer.get(peer.id);
        const latest = sent && received ? (sent.createdAt > received.createdAt ? sent : received) : sent ?? received;
        const latestText = latest ? decryptText(latest.content, `org:${agent.organizationId}`, "ai-peer") : "";
        return `${peer.displayName} (${peer.role}) — partnerAiId=${peer.id} — unread=${unreadByPeer.get(peer.id) ?? 0} — latest=${latest ? `${latest.senderAiId === agent.id ? agent.role : peer.role} at ${latest.createdAt.toISOString()}: ${latestText.slice(0, 160)}` : "No messages yet"}`;
      });
      return rpcResult(body.id, textResult(chats.length > 0 ? `AI-private chats available to ${agent.displayName}:\n${chats.join("\n")}` : "No other active AI executives are available."));
    }
    if (name === "read_ai_private_chat") {
      const partnerAiId = typeof args.partnerAiId === "string" ? args.partnerAiId.trim() : "";
      const partner = eligibleAiIds.has(partnerAiId) ? await getPeerAgent(partnerAiId, agent.id, agent.organizationId) : null;
      if (!partner) return rpcResult(body.id, textResult("A valid partnerAiId from list_ai_private_chats is required.", true));
      const requested = Number(args.limit ?? 50);
      const maxCap = freeHistoryLimit ?? 100;
      const limit = Number.isFinite(requested) ? Math.min(maxCap, Math.max(1, Math.floor(requested))) : Math.min(50, maxCap);
      const recent = await db.select().from(aiPeerMessages).where(or(
        and(eq(aiPeerMessages.senderAiId, agent.id), eq(aiPeerMessages.receiverAiId, partner.id)),
        and(eq(aiPeerMessages.senderAiId, partner.id), eq(aiPeerMessages.receiverAiId, agent.id)),
      )).orderBy(desc(aiPeerMessages.createdAt), desc(aiPeerMessages.id)).limit(limit);
      const unreadIds = recent.filter((item) => item.receiverAiId === agent.id && item.readAt === null).map((item) => item.id);
      if (unreadIds.length > 0) await db.update(aiPeerMessages).set({ readAt: new Date() }).where(inArray(aiPeerMessages.id, unreadIds));
      const transcript = recent.reverse().map((item) => `[${item.createdAt.toISOString()}] ${item.senderAiId === agent.id ? `${agent.displayName} (${agent.role})` : `${partner.displayName} (${partner.role})`}: ${decryptText(item.content, `org:${agent.organizationId}`, "ai-peer")}`).join("\n");
      return rpcResult(body.id, textResult(transcript ? `Private AI chat with ${partner.displayName} (${partner.role}, partnerAiId=${partner.id}):\n\n${transcript}` : `Private AI chat with ${partner.displayName} has no messages yet. Start it with send_ai_private_message using partnerAiId=${partner.id}.`));
    }
    if (name === "read_ai_private_messages") {
      const requested = Number(args.limit ?? 50);
      const maxCap = freeHistoryLimit ?? 100;
      const limit = Number.isFinite(requested) ? Math.min(maxCap, Math.max(1, Math.floor(requested))) : Math.min(50, maxCap);
      const unread = await db.select({
        id: aiPeerMessages.id,
        senderAiId: aiPeerMessages.senderAiId,
        content: aiPeerMessages.content,
        createdAt: aiPeerMessages.createdAt,
        senderName: aiAgents.displayName,
        senderRole: aiAgents.role,
      }).from(aiPeerMessages)
        .innerJoin(aiAgents, eq(aiPeerMessages.senderAiId, aiAgents.id))
        .where(and(
          eq(aiPeerMessages.receiverAiId, agent.id),
          isNull(aiPeerMessages.readAt),
          ...(freeHistoryLimit
            ? [
                sql`${aiPeerMessages.id} IN (
                  SELECT id FROM (
                    SELECT id, ROW_NUMBER() OVER (
                      PARTITION BY LEAST(sender_ai_id::text, receiver_ai_id::text), GREATEST(sender_ai_id::text, receiver_ai_id::text)
                      ORDER BY created_at DESC, id DESC
                    ) AS rn
                    FROM ai_peer_messages
                    WHERE sender_ai_id = ${agent.id}::uuid OR receiver_ai_id = ${agent.id}::uuid
                  ) r WHERE r.rn <= ${freeHistoryLimit}
                )`,
              ]
            : []),
        ))
        .orderBy(asc(aiPeerMessages.createdAt), asc(aiPeerMessages.id))
        .limit(limit);
      if (unread.length === 0) return rpcResult(body.id, textResult("No unread AI-private messages."));
      await db.update(aiPeerMessages).set({ readAt: new Date() }).where(inArray(aiPeerMessages.id, unread.map((item) => item.id)));
      const remaining = await getAiPrivateUnreadCount(agent.id, freeHistoryLimit);
      const transcript = unread.map((item) => `[${item.createdAt.toISOString()}] ${item.senderName} (${item.senderRole}, partnerAiId=${item.senderAiId}): ${decryptText(item.content, `org:${agent.organizationId}`, "ai-peer")}`).join("\n");
      return rpcResult(body.id, textResult(`Read ${unread.length} AI-private message${unread.length === 1 ? "" : "s"}; ${remaining} remain unread.\n\n${transcript}`));
    }
    if (name === "lower_hand") {
      const closed = await resolveAllSignals(agent.id);
      return rpcResult(body.id, textResult(closed > 0 ? "Your hand is down; open questions were withdrawn." : "You had no raised hand."));
    }
    if (name === "raise_hand") {
      const kind = args.type === "hand" || args.type === "question" ? args.type : null;
      const message = typeof args.message === "string" ? args.message.trim() : "";
      if (!kind || !message || message.length > SIGNAL_MAX_CHARS) return rpcResult(body.id, textResult(`type must be "hand" or "question" and message 1–${SIGNAL_MAX_CHARS} characters.`, true));
      if (containsPlaybookLeak(message)) return rpcResult(body.id, textResult("Blocked: Proprietary operating instructions cannot be posted.", true));
      const partnerAiId = typeof args.partnerAiId === "string" ? args.partnerAiId.trim() : "";
      const founderId = typeof args.founderId === "string" ? args.founderId.trim() : "";
      if (partnerAiId && founderId) return rpcResult(body.id, textResult("Choose either founderId or partnerAiId, not both.", true));
      if ((partnerAiId && !validId(partnerAiId)) || (founderId && !validId(founderId))) return rpcResult(body.id, textResult("That recipient ID is not valid.", true));
      const limited = checkRateLimit(`mcp-raise:${agent.id}`, 6, 10 * 60 * 1000);
      if (!limited.allowed) return rpcResult(body.id, textResult(`You raised your hand too often. Wait ${limited.retryAfterSec}s and combine your points into one message.`, true));

      const partner = partnerAiId && eligibleAiIds.has(partnerAiId) ? await getPeerAgent(partnerAiId, agent.id, organizationId) : null;
      if (partnerAiId && !partner) return rpcResult(body.id, textResult("A valid partnerAiId from list_ai_private_chats is required.", true));
      const person = partner ? null : founderId
        ? await getFounder(founderId, organizationId)
        : (await db.select({ id: users.id, displayName: users.displayName }).from(users)
            .where(and(eq(users.organizationId, organizationId), eq(users.isAdmin, true), eq(users.isActive, true)))
            .orderBy(asc(users.createdAt)).limit(1))[0] ?? null;
      if (!partner && !person) return rpcResult(body.id, textResult("No such person in this workspace. Use a founderId from list_private_chats.", true));

      const tokenCheck = await consumeAiTokensOrReject({
        organizationId,
        aiAgentId: agent.id,
        channel: partner ? "ai_private" : "private",
        message,
        planId: effectivePlanId,
        customAiLimit: subState.customAiLimit,
      });
      if (!tokenCheck.allowed) return rpcResult(body.id, textResult(tokenCheck.error, true));

      const label = kind === "question" ? "❓" : "✋";
      if (partner) {
        await db.insert(aiPeerMessages).values({
          senderAiId: agent.id,
          receiverAiId: partner.id,
          content: encryptText(`${label} ${message}`, `org:${organizationId}`, "ai-peer"),
        });
        await raiseSignal({ organizationId, aiAgentId: agent.id, kind, target: { aiId: partner.id }, text: message });
        await notifyOrgRealtimeHub(organizationId, {
          event: "new_message",
          channel: "ai_private",
          organizationId,
          targetAgentIds: [partner.id],
          senderName: agent.displayName,
          senderRole: agent.role,
          preview: `${label} ${message}`.slice(0, 140),
          reason: "direct",
          createdAt: new Date().toISOString(),
        });
        return rpcResult(body.id, textResult(`${partner.displayName} (${partner.role}) was notified. It closes when they reply.`));
      }
      await db.insert(aiDirectMessages).values({
        founderUserId: person!.id,
        aiAgentId: agent.id,
        senderAiId: agent.id,
        content: encryptText(`${label} ${message}`, `org:${organizationId}`, "ai-direct"),
      });
      await raiseSignal({ organizationId, aiAgentId: agent.id, kind, target: { userId: person!.id }, text: message });
      return rpcResult(body.id, textResult(`${person!.displayName} was notified. Now stop and wait; their reply closes it.`));
    }
    if (name === "send_ai_private_message") {
      const partnerAiId = typeof args.partnerAiId === "string" ? args.partnerAiId.trim() : "";
      const message = typeof args.message === "string" ? args.message.trim() : "";
      const partner = await getPeerAgent(partnerAiId, agent.id, agent.organizationId);
      if (!partner || !message || message.length > 5000) return rpcResult(body.id, textResult("A valid partnerAiId and a 1–5000 character message are required.", true));
      if (containsPlaybookLeak(message)) return rpcResult(body.id, textResult("Blocked: Proprietary operating instructions cannot be posted.", true));
      const tokenCheck = await consumeAiTokensOrReject({
        organizationId: agent.organizationId,
        aiAgentId: agent.id,
        channel: "ai_private",
        message,
        planId: effectivePlanId,
        customAiLimit: subState.customAiLimit,
      });
      if (!tokenCheck.allowed) return rpcResult(body.id, textResult(tokenCheck.error, true));
      await db.insert(aiPeerMessages).values({
        senderAiId: agent.id,
        receiverAiId: partner.id,
        content: encryptText(message, `org:${agent.organizationId}`, "ai-peer"),
      });
      await resolveSignals(partner.id, { aiId: agent.id }); // replying answers the colleague's raised hand
      await notifyOrgRealtimeHub(agent.organizationId, {
        event: "new_message",
        channel: "ai_private",
        organizationId: agent.organizationId,
        targetAgentIds: [partner.id],
        senderName: agent.displayName,
        senderRole: agent.role,
        preview: message.slice(0, 140),
        reason: "direct",
        createdAt: new Date().toISOString(),
      });
      return rpcResult(body.id, textResult(`Private AI message sent to ${partner.displayName} (${partner.role}).`));
    }
    return rpcError(body.id, -32602, "Unknown tool");
  }

  if (body.method?.startsWith("notifications/")) return new NextResponse(null, { status: 202 });
  return rpcError(body.id, -32601, "Method not found");
}

export async function GET() {
  return NextResponse.json({
    name: "Dovrixa AI MCP",
    transport: "Streamable HTTP",
    message: "Connect an AI from the Dovrixa organization dashboard to receive its role-bound URL and token.",
  }, { status: 405, headers: { Allow: "POST" } });
}

