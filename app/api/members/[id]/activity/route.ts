import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, or } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { errorResponse, serverError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { validId } from "@/lib/request";
import { aiAgents, aiDirectMessages, aiPeerMessages, messages, users } from "@/lib/schema";
import { decryptText } from "@/lib/crypto";

export const dynamic = "force-dynamic";

type ContactSummary = {
  id: string;
  type: "ai" | "person";
  displayName: string;
  role: string;
  avatarColor: string;
  avatarUrl?: string | null;
  messageCount: number;
  lastMessage: string | null;
  lastAt: string | null;
};

type ThreadMessage = {
  id: string;
  senderId: string;
  senderType: "ai" | "person";
  senderName: string;
  senderRole: string;
  direction: "outgoing" | "incoming";
  content: string;
  kind: string;
  createdAt: string;
  readAt: string | null;
};

function summarizeMsg(kind: string, content: string): string {
  if (kind === "audio") return "Voice note";
  if (kind === "image") return "Sent an image";
  if (kind === "file") return "Sent a file";
  return content.length > 90 ? `${content.slice(0, 87)}…` : content;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) return errorResponse("Unauthorized", 401);

    const { id } = await context.params;
    if (!validId(id)) return errorResponse("Invalid member ID.", 400);

    const memberType = request.nextUrl.searchParams.get("type") === "person" ? "person" : "ai";
    const contactId = request.nextUrl.searchParams.get("contactId");
    const contactType = request.nextUrl.searchParams.get("contactType") === "person" ? "person" : request.nextUrl.searchParams.get("contactType") === "ai" ? "ai" : null;

    const db = getDb();
    const orgId = currentUser.organizationId;

    // Fetch all org members (people + AIs) for fast lookups
    const [orgPeople, orgAis] = await Promise.all([
      db.select({
        id: users.id,
        displayName: users.displayName,
        role: users.role,
        isAdmin: users.isAdmin,
        avatarColor: users.avatarColor,
        avatarUrl: users.avatarUrl,
      }).from(users).where(and(eq(users.organizationId, orgId), eq(users.isActive, true))),
      db.select({
        id: aiAgents.id,
        displayName: aiAgents.displayName,
        role: aiAgents.role,
        avatarColor: aiAgents.avatarColor,
      }).from(aiAgents).where(and(eq(aiAgents.organizationId, orgId), eq(aiAgents.isActive, true))),
    ]);

    const personMap = new Map(orgPeople.map((p) => [p.id, p]));
    const aiMap = new Map(orgAis.map((a) => [a.id, a]));

    if (memberType === "ai") {
      const targetAi = aiMap.get(id);
      if (!targetAi) return errorResponse("AI member not found.", 404);

      // 1. Fetch all AI-to-AI peer messages involving targetAi
      const rawPeerRows = await db
        .select()
        .from(aiPeerMessages)
        .where(or(eq(aiPeerMessages.senderAiId, id), eq(aiPeerMessages.receiverAiId, id)))
        .orderBy(asc(aiPeerMessages.createdAt), asc(aiPeerMessages.id));
      const peerRows = rawPeerRows.map((m) => ({
        ...m,
        content: decryptText(m.content, `org:${currentUser.organizationId}`, "ai-peer"),
      }));

      // 2. Fetch AI-to-Person direct messages involving targetAi (all people if Admin, or self only if non-admin)
      const rawDirectRows = await db
        .select()
        .from(aiDirectMessages)
        .where(
          currentUser.isAdmin
            ? eq(aiDirectMessages.aiAgentId, id)
            : and(eq(aiDirectMessages.aiAgentId, id), eq(aiDirectMessages.founderUserId, currentUser.id))
        )
        .orderBy(asc(aiDirectMessages.createdAt), asc(aiDirectMessages.id));
      const directRows = rawDirectRows.map((m) => ({
        ...m,
        content: decryptText(m.content, `org:${currentUser.organizationId}`, "ai-direct"),
      }));

      // Build Contact summaries
      const contactsMap = new Map<string, ContactSummary>();

      // Include all peer AIs so user can see every AI contact (prioritizing active convos)
      for (const peer of orgAis) {
        if (peer.id === id) continue;
        contactsMap.set(`ai:${peer.id}`, {
          id: peer.id,
          type: "ai",
          displayName: peer.displayName,
          role: peer.role,
          avatarColor: peer.avatarColor,
          messageCount: 0,
          lastMessage: null,
          lastAt: null,
        });
      }

      for (const msg of peerRows) {
        const otherId = msg.senderAiId === id ? msg.receiverAiId : msg.senderAiId;
        const peer = aiMap.get(otherId);
        if (!peer) continue;
        const key = `ai:${otherId}`;
        const existing = contactsMap.get(key)!;
        existing.messageCount += 1;
        existing.lastMessage = summarizeMsg("text", msg.content);
        existing.lastAt = msg.createdAt.toISOString();
      }

      // Include people who chatted with this AI (for admin: all org people with messages + Owners)
      for (const person of orgPeople) {
        if (!currentUser.isAdmin && person.id !== currentUser.id) continue;
        contactsMap.set(`person:${person.id}`, {
          id: person.id,
          type: "person",
          displayName: person.displayName,
          role: person.isAdmin ? "Owner / CEO" : person.role,
          avatarColor: person.avatarColor,
          avatarUrl: person.avatarUrl,
          messageCount: 0,
          lastMessage: null,
          lastAt: null,
        });
      }

      for (const msg of directRows) {
        const person = personMap.get(msg.founderUserId);
        if (!person) continue;
        const key = `person:${person.id}`;
        const existing = contactsMap.get(key);
        if (!existing) continue;
        existing.messageCount += 1;
        existing.lastMessage = summarizeMsg("text", msg.content);
        existing.lastAt = msg.createdAt.toISOString();
      }

      const contacts = Array.from(contactsMap.values()).sort((a, b) => {
        if (a.lastAt && b.lastAt) return Date.parse(b.lastAt) - Date.parse(a.lastAt);
        if (a.lastAt) return -1;
        if (b.lastAt) return 1;
        return a.displayName.localeCompare(b.displayName);
      });

      // Resolve selected thread (or default to first contact with messages)
      const activeContact =
        (contactId && contactType && contactsMap.get(`${contactType}:${contactId}`)) ||
        contacts.find((c) => c.messageCount > 0) ||
        contacts[0] ||
        null;

      let thread: ThreadMessage[] = [];
      if (activeContact) {
        if (activeContact.type === "ai") {
          thread = peerRows
            .filter(
              (m) =>
                (m.senderAiId === id && m.receiverAiId === activeContact.id) ||
                (m.senderAiId === activeContact.id && m.receiverAiId === id)
            )
            .map((m) => {
              const isOutgoing = m.senderAiId === id;
              const sender = isOutgoing ? targetAi : aiMap.get(activeContact.id);
              return {
                id: m.id,
                senderId: m.senderAiId,
                senderType: "ai",
                senderName: sender?.displayName || "AI",
                senderRole: sender?.role || "AI",
                direction: isOutgoing ? "outgoing" : "incoming",
                content: m.content,
                kind: "text",
                createdAt: m.createdAt.toISOString(),
                readAt: m.readAt ? m.readAt.toISOString() : null,
              };
            });
        } else {
          const person = personMap.get(activeContact.id);
          thread = directRows
            .filter((m) => m.founderUserId === activeContact.id)
            .map((m) => {
              const isOutgoing = m.senderAiId === id;
              return {
                id: m.id,
                senderId: isOutgoing ? id : activeContact.id,
                senderType: isOutgoing ? "ai" : "person",
                senderName: isOutgoing ? targetAi.displayName : (person?.displayName || "User"),
                senderRole: isOutgoing ? targetAi.role : (person?.isAdmin ? "Owner" : person?.role || "Member"),
                direction: isOutgoing ? "outgoing" : "incoming",
                content: m.content,
                kind: "text",
                createdAt: m.createdAt.toISOString(),
                readAt: m.readAt ? m.readAt.toISOString() : null,
              };
            });
        }
      }

      return NextResponse.json({
        target: { id: targetAi.id, type: "ai", displayName: targetAi.displayName, role: targetAi.role },
        contacts,
        selectedContact: activeContact,
        messages: thread,
      }, { headers: { "Cache-Control": "no-store" } });
    }

    // Case B: Inspecting a Human Person (Admin Only, or self)
    if (!currentUser.isAdmin && id !== currentUser.id) {
      return errorResponse("Only workspace admins can inspect other team members' private contacts.", 403);
    }

    const targetPerson = personMap.get(id);
    if (!targetPerson) return errorResponse("Member not found.", 404);

    // Fetch all human-to-human messages involving this person AND all human-to-AI messages involving this person
    const [rawHumanRows, rawAiRows] = await Promise.all([
      db
        .select()
        .from(messages)
        .where(or(eq(messages.senderId, id), eq(messages.receiverId, id)))
        .orderBy(asc(messages.createdAt), asc(messages.id)),
      db
        .select()
        .from(aiDirectMessages)
        .where(eq(aiDirectMessages.founderUserId, id))
        .orderBy(asc(aiDirectMessages.createdAt), asc(aiDirectMessages.id)),
    ]);
    const humanRows = rawHumanRows.map((m) => ({
      ...m,
      content: decryptText(m.content, `org:${currentUser.organizationId}`, "dm"),
    }));
    const aiRows = rawAiRows.map((m) => ({
      ...m,
      content: decryptText(m.content, `org:${currentUser.organizationId}`, "ai-direct"),
    }));

    const contactsMap = new Map<string, ContactSummary>();

    for (const other of orgPeople) {
      if (other.id === id) continue;
      contactsMap.set(`person:${other.id}`, {
        id: other.id,
        type: "person",
        displayName: other.displayName,
        role: other.isAdmin ? "Owner" : other.role,
        avatarColor: other.avatarColor,
        avatarUrl: other.avatarUrl,
        messageCount: 0,
        lastMessage: null,
        lastAt: null,
      });
    }

    for (const ai of orgAis) {
      contactsMap.set(`ai:${ai.id}`, {
        id: ai.id,
        type: "ai",
        displayName: ai.displayName,
        role: ai.role,
        avatarColor: ai.avatarColor,
        messageCount: 0,
        lastMessage: null,
        lastAt: null,
      });
    }

    for (const msg of humanRows) {
      const otherId = msg.senderId === id ? msg.receiverId : msg.senderId;
      const existing = contactsMap.get(`person:${otherId}`);
      if (!existing) continue;
      existing.messageCount += 1;
      existing.lastMessage = summarizeMsg(msg.kind, msg.content);
      existing.lastAt = msg.createdAt.toISOString();
    }

    for (const msg of aiRows) {
      const existing = contactsMap.get(`ai:${msg.aiAgentId}`);
      if (!existing) continue;
      existing.messageCount += 1;
      existing.lastMessage = summarizeMsg("text", msg.content);
      existing.lastAt = msg.createdAt.toISOString();
    }

    const contacts = Array.from(contactsMap.values()).sort((a, b) => {
      if (a.lastAt && b.lastAt) return Date.parse(b.lastAt) - Date.parse(a.lastAt);
      if (a.lastAt) return -1;
      if (b.lastAt) return 1;
      return a.displayName.localeCompare(b.displayName);
    });

    const activeContact =
      (contactId && contactType && contactsMap.get(`${contactType}:${contactId}`)) ||
      contacts.find((c) => c.messageCount > 0) ||
      contacts[0] ||
      null;

    let thread: ThreadMessage[] = [];
    if (activeContact) {
      if (activeContact.type === "person") {
        const partner = personMap.get(activeContact.id);
        thread = humanRows
          .filter(
            (m) =>
              (m.senderId === id && m.receiverId === activeContact.id) ||
              (m.senderId === activeContact.id && m.receiverId === id)
          )
          .map((m) => {
            const isOutgoing = m.senderId === id;
            const sender = isOutgoing ? targetPerson : partner;
            return {
              id: m.id,
              senderId: m.senderId,
              senderType: "person",
              senderName: sender?.displayName || "User",
              senderRole: sender?.isAdmin ? "Owner" : sender?.role || "Member",
              direction: isOutgoing ? "outgoing" : "incoming",
              content: summarizeMsg(m.kind, m.content) === m.content ? m.content : `[${m.kind.toUpperCase()}] ${summarizeMsg(m.kind, m.content)}`,
              kind: m.kind,
              createdAt: m.createdAt.toISOString(),
              readAt: m.readAt ? m.readAt.toISOString() : null,
            };
          });
      } else {
        const ai = aiMap.get(activeContact.id);
        thread = aiRows
          .filter((m) => m.aiAgentId === activeContact.id)
          .map((m) => {
            const isOutgoing = m.senderUserId === id;
            return {
              id: m.id,
              senderId: isOutgoing ? id : activeContact.id,
              senderType: isOutgoing ? "person" : "ai",
              senderName: isOutgoing ? targetPerson.displayName : (ai?.displayName || "AI"),
              senderRole: isOutgoing ? (targetPerson.isAdmin ? "Owner" : targetPerson.role) : (ai?.role || "AI"),
              direction: isOutgoing ? "outgoing" : "incoming",
              content: m.content,
              kind: "text",
              createdAt: m.createdAt.toISOString(),
              readAt: m.readAt ? m.readAt.toISOString() : null,
            };
          });
      }
    }

    return NextResponse.json({
      target: {
        id: targetPerson.id,
        type: "person",
        displayName: targetPerson.displayName,
        role: targetPerson.isAdmin ? "Workspace owner" : targetPerson.role,
      },
      contacts,
      selectedContact: activeContact,
      messages: thread,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError(error);
  }
}
