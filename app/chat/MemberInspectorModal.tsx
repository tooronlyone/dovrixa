"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { AI_PRESETS } from "@/lib/plans";
import {
  ArrowLeft, Bot, Check, CheckCheck, Crown, Eye, Loader2, MessageCircle,
  MessagesSquare, RefreshCw, Trash2, UserRound, Zap,
} from "lucide-react";

type PersonMember = {
  type: "person";
  id: string;
  displayName: string;
  email: string;
  dvaId?: string | null;
  role: string;
  isAdmin: boolean;
  avatarColor: string;
  avatarUrl?: string | null;
  lastActiveAt?: string | null;
};

type AiMember = {
  type: "ai";
  id: string;
  displayName: string;
  role: string;
  responsibility: string;
  avatarColor: string;
  lastActiveAt?: string | null;
  hasMcp: boolean;
};

type Member = PersonMember | AiMember;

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

const ROLE_META = Object.fromEntries(AI_PRESETS.map((preset) => [preset.role, preset])) as Record<
  string,
  { title: string; emoji: string; responsibility: string }
>;

function initials(name: string) {
  return name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
}

function timeLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export default function MemberInspectorModal({
  member,
  currentUserId,
  canManage,
  onClose,
  onMcp,
  onRemove,
  onPrivateChat,
}: {
  member: Member;
  currentUserId: string;
  canManage: boolean;
  onClose: () => void;
  onMcp: (member: AiMember) => void;
  onRemove: (member: Member) => void;
  onPrivateChat: (member: Member) => void;
}) {
  const ai = member.type === "ai";
  const canInspectContacts = ai || canManage || member.id === currentUserId;
  const [contacts, setContacts] = useState<ContactSummary[]>([]);
  const [selectedContact, setSelectedContact] = useState<ContactSummary | null>(null);
  const [thread, setThread] = useState<ThreadMessage[]>([]);
  const [loading, setLoading] = useState(canInspectContacts);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const fetchActivity = useCallback(
    async (cId?: string, cType?: "ai" | "person", quiet = false) => {
      if (!canInspectContacts) return;
      if (!quiet) setLoading(true);
      try {
        const params = new URLSearchParams({ type: member.type });
        if (cId && cType) {
          params.set("contactId", cId);
          params.set("contactType", cType);
        }
        const res = await fetch(`/api/members/${member.id}/activity?${params.toString()}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load contacts.");
        setContacts(data.contacts || []);
        setSelectedContact(data.selectedContact || null);
        setThread(data.messages || []);
        setError("");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load activity.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [member.id, member.type, canInspectContacts]
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      void fetchActivity(undefined, undefined, false);
    }, 0);
    return () => window.clearTimeout(t);
  }, [fetchActivity]);

  // Auto-poll active thread every 3.5s
  useEffect(() => {
    if (!canInspectContacts) return;
    const timer = window.setInterval(() => {
      void fetchActivity(selectedContact?.id, selectedContact?.type, true);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [canInspectContacts, fetchActivity, selectedContact?.id, selectedContact?.type]);

  function selectContact(contact: ContactSummary) {
    setSelectedContact(contact);
    void fetchActivity(contact.id, contact.type, true);
  }

  const meta = ROLE_META[member.role];

  return (
    <div className="inspector-fullpage">
      {/* Full-Page Top Header */}
      <header className="inspector-full-header">
        <div className="inspector-full-left">
          <button type="button" className="inspector-back-btn" onClick={onClose}>
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>

          <span className={`member-avatar message ${ai ? `ai ${member.avatarColor}` : "person"}`}>
            {member.type === "person" && member.avatarUrl ? (
              <Image src={member.avatarUrl} alt="" width={44} height={44} unoptimized />
            ) : ai ? (
              meta?.emoji || <Bot size={20} />
            ) : (
              initials(member.displayName)
            )}
          </span>

          <div className="inspector-full-title">
            <div className="inspector-name-badges">
              <h2>{member.displayName}</h2>
              <span className={`profile-pill ${ai ? "ai" : "person"}`}>
                {ai ? (
                  <>
                    <Bot size={11} /> {member.role}
                  </>
                ) : member.isAdmin ? (
                  <>
                    <Crown size={11} /> Workspace Owner
                  </>
                ) : (
                  <>
                    <UserRound size={11} /> {member.role}
                  </>
                )}
              </span>
            </div>
            <p className="inspector-subdesc">
              {ai
                ? member.responsibility
                : member.isAdmin
                ? "Workspace owner, team management & billing"
                : `${member.email}${member.dvaId ? ` · ${member.dvaId}` : ""}`}
            </p>
          </div>
        </div>

        <div className="inspector-top-actions">
          {canInspectContacts && (
            <button
              type="button"
              className="inspector-btn secondary"
              onClick={() => {
                setRefreshing(true);
                void fetchActivity(selectedContact?.id, selectedContact?.type, true);
              }}
              disabled={refreshing}
              title="Refresh logs"
            >
              <RefreshCw size={14} className={refreshing ? "spin" : ""} /> Refresh
            </button>
          )}
          {member.id !== currentUserId && (
            <button
              type="button"
              className="inspector-btn primary"
              onClick={() => onPrivateChat(member)}
            >
              <MessageCircle size={15} /> Message {member.displayName}
            </button>
          )}
          {canManage && ai && (
            <button type="button" className="inspector-btn secondary" onClick={() => onMcp(member)}>
              <Zap size={15} /> {member.hasMcp ? "Rotate / Switch Client" : "Setup MCP"}
            </button>
          )}
          {canManage && !(member.type === "person" && member.isAdmin) && (
            <button type="button" className="inspector-btn danger" onClick={() => onRemove(member)}>
              <Trash2 size={15} /> Remove
            </button>
          )}
        </div>
      </header>

      {/* Main Full-Page Two-Column Body */}
      {canInspectContacts ? (
        <div className="inspector-full-body">
          {/* Left Column: Member/AI Contacts */}
          <aside className="inspector-contacts">
            <div className="inspector-pane-head">
              <MessagesSquare size={15} />
              <span>{member.displayName}&rsquo;s Contacts ({contacts.length})</span>
            </div>

            {loading ? (
              <div className="inspector-loading">
                <Loader2 size={18} className="spin" /> Loading contacts…
              </div>
            ) : error ? (
              <div className="board-error">{error}</div>
            ) : contacts.length === 0 ? (
              <p className="inspector-empty-note">No contacts available in this workspace yet.</p>
            ) : (
              <div className="inspector-contact-list">
                {contacts.map((c) => {
                  const isActive = selectedContact?.id === c.id && selectedContact?.type === c.type;
                  return (
                    <button
                      type="button"
                      key={`${c.type}-${c.id}`}
                      className={`inspector-contact-item ${isActive ? "active" : ""}`}
                      onClick={() => selectContact(c)}
                    >
                      <span className={`member-avatar small ${c.type === "ai" ? `ai ${c.avatarColor}` : "person"}`}>
                        {c.type === "person" && c.avatarUrl ? (
                          <Image src={c.avatarUrl} alt="" width={34} height={34} unoptimized />
                        ) : c.type === "ai" ? (
                          ROLE_META[c.role]?.emoji || <Bot size={14} />
                        ) : (
                          initials(c.displayName)
                        )}
                      </span>
                      <div className="inspector-contact-copy">
                        <div className="inspector-contact-row">
                          <strong>{c.displayName}</strong>
                          {c.messageCount > 0 && <span className="msg-count-pill">{c.messageCount}</span>}
                        </div>
                        <small>{c.role}</small>
                        {c.lastMessage && <p className="last-snippet">{c.lastMessage}</p>}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Right Column: Full-Page Sent Messages & Replies */}
          <section className="inspector-thread">
            <div className="inspector-pane-head">
              <Eye size={15} />
              <span>
                {selectedContact
                  ? `${member.displayName} ↔ ${selectedContact.displayName} (${selectedContact.role})`
                  : "Select a contact to view messages"}
              </span>
            </div>

            <div className="inspector-messages-scroll">
              {!selectedContact ? (
                <div className="inspector-no-msgs">
                  <MessagesSquare size={34} />
                  <p>Select any contact from the left to inspect all messages &amp; replies.</p>
                </div>
              ) : thread.length === 0 ? (
                <div className="inspector-no-msgs">
                  <MessagesSquare size={34} />
                  <h4>No messages yet</h4>
                  <p>
                    {member.displayName} and {selectedContact.displayName} haven&rsquo;t exchanged private messages yet.
                  </p>
                </div>
              ) : (
                <div className="inspector-msg-list">
                  {thread.map((m) => (
                    <div
                      key={m.id}
                      className={`inspector-msg-bubble ${m.direction === "outgoing" ? "outgoing" : "incoming"}`}
                    >
                      <div className="inspector-msg-meta">
                        <strong>{m.senderName}</strong>
                        <span className="role-chip">{m.senderRole}</span>
                        <span className="dir-chip">
                          {m.direction === "outgoing" ? "Sent →" : "← Replied"}
                        </span>
                        <time>{timeLabel(m.createdAt)}</time>
                      </div>
                      <p className="inspector-msg-text">{m.content}</p>
                      {m.readAt ? (
                        <div className="inspector-read-row">
                          <CheckCheck size={12} /> Read
                        </div>
                      ) : (
                        <div className="inspector-read-row unread">
                          <Check size={12} /> Sent
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <div className="inspector-private-full">
          <UserRound size={40} />
          <h3>Private Member Profile</h3>
          <p>Only workspace admins can inspect other team members&rsquo; private messages.</p>
          {member.id !== currentUserId && (
            <button
              type="button"
              className="inspector-btn primary"
              onClick={() => onPrivateChat(member)}
            >
              <MessageCircle size={15} /> Send Private Message to {member.displayName}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
