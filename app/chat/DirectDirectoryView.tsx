"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { AI_PRESETS } from "@/lib/plans";
import {
  ArrowDown, ArrowLeft, Bot, Check, CheckCheck, CircleHelp, Hand, MessageCircle, Search, Send, ShieldCheck, UserRound, UsersRound,
} from "lucide-react";
import { type Alerts, isWatching } from "./useAlerts";
import { FormattedMessage } from "@/components/FormattedMessage";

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

type DirectMessage = {
  id: string;
  senderType: "me" | "them";
  content: string;
  kind?: string;
  createdAt: string;
  readAt?: string | null;
};

type RawAiMsg = {
  id: string;
  senderUserId: string | null;
  content: string;
  createdAt: string;
  readAt?: string | null;
};

type RawUserMsg = {
  id: string;
  senderId: string;
  kind?: string;
  content: string;
  createdAt: string;
  readAt?: string | null;
};

const ROLE_META = Object.fromEntries(AI_PRESETS.map((preset) => [preset.role, preset])) as Record<
  string,
  { title: string; emoji: string; responsibility: string }
>;

function initials(name: string) {
  return name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
}

function timeLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function isOnline(lastActiveAt?: string | null) {
  return !!lastActiveAt && Date.now() - new Date(lastActiveAt).getTime() < 60_000;
}

function parseReadableContent(kind: string | undefined, content: string): string {
  if (kind === "audio") return "🎤 Voice note";
  if (kind === "image" || kind === "file") {
    try {
      const parsed = JSON.parse(content);
      return kind === "image" ? `🖼️ Image: ${parsed.name || "Photo"}` : `📎 File: ${parsed.name || "Attachment"}`;
    } catch {
      return kind === "image" ? "🖼️ Image" : "📎 Attachment";
    }
  }
  return content;
}

export default function DirectDirectoryView({
  currentUserId,
  members,
  initialSelected,
  alerts,
  onSelectedChange,
}: {
  currentUserId: string;
  members: Member[];
  initialSelected?: Member | null;
  alerts: Alerts;
  onSelectedChange: (member: Member | null) => void;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Member | null>(initialSelected || null);
  useEffect(() => { onSelectedChange(selected); }, [selected, onSelectedChange]);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [presenceOnline, setPresenceOnline] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const [sending, setSending] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const initialLoadRef = useRef(true);
  const followLatestRef = useRef(true);
  const prevCountRef = useRef(0);
  const [newMsgCount, setNewMsgCount] = useState(0);

  function selectTarget(member: Member | null) {
    setSelected(member);
    setMessages([]);
    setError("");
    initialLoadRef.current = true;
    followLatestRef.current = true;
    prevCountRef.current = 0;
    setNewMsgCount(0);
    if (member) setLoadingChat(true);
  }

  const otherPeople = useMemo(
    () =>
      members.filter(
        (m): m is PersonMember =>
          m.type === "person" &&
          m.id !== currentUserId &&
          `${m.displayName} ${m.role} ${m.email} ${m.dvaId || ""}`.toLowerCase().includes(search.trim().toLowerCase())
      ),
    [members, currentUserId, search]
  );

  const signalByAgent = useMemo(() => new Map(alerts.signals.map((signal) => [signal.agentId, signal.kind])), [alerts.signals]);

  // AIs that need an answer come first, then unread chats, then the usual order.
  const aiMembers = useMemo(() => {
    const rank = (id: string) => (signalByAgent.has(id) ? 0 : alerts.ai[id] ? 1 : 2);
    return members.filter(
        (m): m is AiMember =>
          m.type === "ai" &&
          `${m.displayName} ${m.role} ${m.responsibility}`.toLowerCase().includes(search.trim().toLowerCase())
      ).sort((a, b) => rank(a.id) - rank(b.id));
  }, [members, search, alerts.ai, signalByAgent]);

  const loadConversation = useCallback(
    async (target: Member, quiet = false) => {
      if (!quiet) setLoadingChat(true);
      try {
        if (target.type === "ai") {
          const res = await fetch(`/api/ai-messages/${target.id}${isWatching() ? "" : "?peek=1"}`, { cache: "no-store" });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Could not load AI chat.");
          const mapped: DirectMessage[] = ((data.messages || []) as RawAiMsg[]).map((m) => ({
            id: m.id,
            senderType: m.senderUserId === currentUserId ? "me" : "them",
            content: m.content,
            createdAt: m.createdAt,
            readAt: m.readAt,
          }));
          setMessages((prev) => {
            const pending = prev.filter((p) => p.id.startsWith("temp-"));
            return [...mapped, ...pending].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
          });
          setPresenceOnline(Boolean(data.presence?.online));
          setError("");
        } else {
          const res = await fetch(`/api/messages?partner=${encodeURIComponent(target.id)}&limit=50`, {
            cache: "no-store",
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Could not load conversation.");
          const mapped: DirectMessage[] = ((data.messages || []) as RawUserMsg[]).map((m) => ({
            id: m.id,
            senderType: m.senderId === currentUserId ? "me" : "them",
            content: parseReadableContent(m.kind, m.content),
            kind: m.kind,
            createdAt: m.createdAt,
            readAt: m.readAt,
          }));
          setMessages((prev) => {
            const pending = prev.filter((p) => p.id.startsWith("temp-"));
            return [...mapped, ...pending].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
          });
          setPresenceOnline(Boolean(data.presence?.online));
          setError("");
        }
      } catch (err) {
        if (!quiet) setError(err instanceof Error ? err.message : "Could not load messages.");
      } finally {
        if (!quiet) setLoadingChat(false);
      }
    },
    [currentUserId]
  );

  useEffect(() => {
    if (!selected) return;
    const initialTimer = window.setTimeout(() => {
      void loadConversation(selected, false);
    }, 0);
    const timer = window.setInterval(() => {
      void loadConversation(selected, true);
    }, 2500);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(timer);
    };
  }, [selected, loadConversation]);

  useEffect(() => {
    if (loadingChat) return;
    if (initialLoadRef.current) {
      endRef.current?.scrollIntoView({ behavior: "auto" });
      initialLoadRef.current = false;
      prevCountRef.current = messages.length;
      return;
    }
    if (messages.length > prevCountRef.current) {
      const added = messages.length - prevCountRef.current;
      prevCountRef.current = messages.length;
      if (followLatestRef.current) {
        endRef.current?.scrollIntoView({ behavior: "smooth" });
        setNewMsgCount(0);
      } else {
        setNewMsgCount((c) => c + added);
      }
    } else {
      prevCountRef.current = messages.length;
    }
  }, [messages.length, loadingChat]);

  function handleFeedScroll() {
    const el = feedRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    followLatestRef.current = nearBottom;
    if (nearBottom) setNewMsgCount(0);
  }

  function jumpToLatest() {
    followLatestRef.current = true;
    setNewMsgCount(0);
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    const content = text.trim();
    if (!content || sending) return;

    setText("");
    setSending(true);
    setError("");
    followLatestRef.current = true;
    setNewMsgCount(0);

    const optimistic: DirectMessage = {
      id: `temp-${Date.now()}`,
      senderType: "me",
      content,
      createdAt: new Date().toISOString(),
      readAt: null,
    };
    setMessages((prev) => [...prev, optimistic]);

    try {
      const endpoint = selected.type === "ai" ? `/api/ai-messages/${selected.id}` : "/api/messages";
      const payload = selected.type === "ai" ? { content } : { kind: "text", content, receiverId: selected.id };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send message.");

      const saved = data.message;
      setMessages((prev) =>
        [
          ...prev.filter((m) => m.id !== optimistic.id),
          {
            id: saved.id,
            senderType: "me" as const,
            content: saved.content,
            kind: saved.kind,
            createdAt: saved.createdAt,
            readAt: saved.readAt,
          },
        ].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      );
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      setText(content);
      setError(err instanceof Error ? err.message : "Failed to send message.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className={`wa-directory ${selected ? "has-active-chat" : ""}`}>
      {/* Left WhatsApp-Style Contacts List */}
      <aside className="wa-contacts-col">
        <div className="wa-contacts-header">
          <div>
            <h2>People &amp; AI</h2>
            <p>Direct 1-on-1 chats with your team &amp; AIs</p>
          </div>
          <span className="wa-total-pill">{otherPeople.length + aiMembers.length}</span>
        </div>

        <label className="wa-search-box">
          <Search size={15} />
          <input
            type="text"
            placeholder="Search people or AI…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>

        <div className="wa-contacts-scroll">
          {/* AI Section */}
          <div className="wa-group-label">
            <Bot size={13} />
            <span>AI TEAM ({aiMembers.length})</span>
          </div>
          {aiMembers.length === 0 ? (
            <p className="wa-empty-hint">No AI members match search.</p>
          ) : (
            aiMembers.map((ai) => {
              const meta = ROLE_META[ai.role];
              const active = selected?.id === ai.id && selected?.type === "ai";
              return (
                <button
                  type="button"
                  key={`ai-${ai.id}`}
                  className={`wa-contact-row ${active ? "active" : ""}`}
                  onClick={() => selectTarget(ai)}
                >
                  <span className={`member-avatar normal ai ${ai.avatarColor}`}>
                    {meta?.emoji || <Bot size={17} />}
                    {isOnline(ai.lastActiveAt) && <i />}
                  </span>
                  <div className="wa-contact-info">
                    <div className="wa-contact-top">
                      <strong>{ai.displayName}</strong>
                      <span className="wa-contact-marks">
                        <span className={`wa-mini-tag ${ai.hasMcp ? "mcp" : ""}`}>{ai.hasMcp ? "MCP" : "AI"}</span>
                        {signalByAgent.has(ai.id) && (
                          <span className={`contact-signal ${signalByAgent.get(ai.id)}`} title={signalByAgent.get(ai.id) === "question" ? "Has a question" : "Raised a hand"}>
                            {signalByAgent.get(ai.id) === "question" ? <CircleHelp size={13} /> : <Hand size={13} />}
                          </span>
                        )}
                        {alerts.ai[ai.id] > 0 && <span className="unread-count" aria-label={`${alerts.ai[ai.id]} unread`}>{alerts.ai[ai.id]}</span>}
                      </span>
                    </div>
                    <small>{ai.role} · Tap to message privately</small>
                  </div>
                </button>
              );
            })
          )}

          {/* Humans Section */}
          <div className="wa-group-label" style={{ marginTop: "12px" }}>
            <UserRound size={13} />
            <span>TEAM MEMBERS ({otherPeople.length})</span>
          </div>
          {otherPeople.length === 0 ? (
            <p className="wa-empty-hint">No other human members in this workspace yet.</p>
          ) : (
            otherPeople.map((person) => {
              const active = selected?.id === person.id && selected?.type === "person";
              return (
                <button
                  type="button"
                  key={`person-${person.id}`}
                  className={`wa-contact-row ${active ? "active" : ""}`}
                  onClick={() => selectTarget(person)}
                >
                  <span className="member-avatar normal person">
                    {person.avatarUrl ? (
                      <Image src={person.avatarUrl} alt="" width={44} height={44} unoptimized />
                    ) : (
                      initials(person.displayName)
                    )}
                    {isOnline(person.lastActiveAt) && <i />}
                  </span>
                  <div className="wa-contact-info">
                    <div className="wa-contact-top">
                      <strong>{person.displayName}</strong>
                      <span className="wa-contact-marks">
                        {person.dvaId && <span className="wa-mini-id">{person.dvaId}</span>}
                        {alerts.people[person.id] > 0 && <span className="unread-count" aria-label={`${alerts.people[person.id]} unread`}>{alerts.people[person.id]}</span>}
                      </span>
                    </div>
                    <small>{person.isAdmin ? "Workspace Owner" : person.role} · Direct message</small>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Active 1-on-1 Chat Pane */}
      <section className="wa-chat-col">
        {!selected ? (
          <div className="wa-no-selection">
            <div className="wa-placeholder-icon">
              <UsersRound size={34} />
            </div>
            <h3>Individual Messages</h3>
            <p>
              Select any <strong>AI leader</strong> or <strong>human team member</strong> from the list on the left to start a
              private 1-on-1 conversation.
            </p>
          </div>
        ) : (
          <>
            <header className="wa-chat-header">
              <button
                type="button"
                className="wa-mobile-back"
                onClick={() => selectTarget(null)}
                aria-label="Back to contacts"
              >
                <ArrowLeft size={19} />
              </button>

              {selected.type === "ai" ? (
                <span className={`member-avatar normal ai ${selected.avatarColor}`}>
                  {ROLE_META[selected.role]?.emoji || <Bot size={18} />}
                  {(presenceOnline || isOnline(selected.lastActiveAt)) && <i />}
                </span>
              ) : (
                <span className="member-avatar normal person">
                  {selected.avatarUrl ? (
                    <Image src={selected.avatarUrl} alt="" width={44} height={44} unoptimized />
                  ) : (
                    initials(selected.displayName)
                  )}
                  {(presenceOnline || isOnline(selected.lastActiveAt)) && <i />}
                </span>
              )}

              <div className="wa-chat-title">
                <div className="wa-chat-name-row">
                  <strong>{selected.displayName}</strong>
                  <span className={selected.type === "ai" ? "ai-role" : "person-role"}>
                    {selected.type === "ai" && <Bot size={11} />}
                    {selected.type === "person" && selected.isAdmin ? "Owner" : selected.role}
                  </span>
                </div>
                <small>
                  {presenceOnline || isOnline(selected.lastActiveAt)
                    ? selected.type === "ai"
                      ? "● Active via MCP"
                      : "● Online"
                    : selected.type === "ai"
                    ? "Private 1-on-1 AI thread"
                    : "Private direct chat"}
                </small>
              </div>
            </header>

            <div className="wa-chat-feed" ref={feedRef} onScroll={handleFeedScroll}>
              {newMsgCount > 0 && (
                <div className="new-msg-top-banner">
                  <button type="button" onClick={jumpToLatest}>
                    <ArrowDown size={14} />
                    <span>{newMsgCount === 1 ? "New message" : `${newMsgCount} new messages`} — Jump to latest</span>
                  </button>
                </div>
              )}
              {error && (
                <div className="board-error">
                  <span>{error}</span>
                </div>
              )}

              {loadingChat ? (
                <div className="wa-chat-loading">Loading messages…</div>
              ) : messages.length === 0 ? (
                <div className="wa-chat-empty">
                  <MessageCircle size={30} />
                  <h4>Start chatting with {selected.displayName}</h4>
                  <p>
                    {selected.type === "ai"
                      ? `Messages sent here go privately to ${selected.displayName} (${selected.role}).`
                      : `Messages here are private between you and ${selected.displayName}.`}
                  </p>
                </div>
              ) : (
                <div className="wa-msg-list">
                  {messages.map((msg) => (
                    <div key={msg.id} className={`wa-bubble-row ${msg.senderType === "me" ? "mine" : "theirs"}`}>
                      <div className={`wa-bubble ${msg.senderType === "me" ? "mine" : "theirs"}`}>
                        <FormattedMessage text={msg.content} />
                        <div className="wa-bubble-meta">
                          <time>{timeLabel(msg.createdAt)}</time>
                          {msg.senderType === "me" &&
                            (msg.readAt ? <CheckCheck size={13} className="read" /> : <Check size={13} />)}
                        </div>
                      </div>
                    </div>
                  ))}
                  <div ref={endRef} />
                </div>
              )}
            </div>

            <footer className="wa-composer-wrap">
              <form className="board-composer" onSubmit={handleSend}>
                <textarea
                  rows={1}
                  maxLength={5000}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleSend(e);
                    }
                  }}
                  placeholder={`Message ${selected.displayName} privately…`}
                />
                <button type="submit" disabled={!text.trim() || sending} aria-label="Send private message">
                  <Send size={18} />
                </button>
              </form>
              <p>
                <ShieldCheck size={13} /> End-to-end private workspace chat
              </p>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
