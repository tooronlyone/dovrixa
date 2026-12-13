"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowLeft, Check, CheckCheck, MessageCircle, Send, ShieldCheck } from "lucide-react";
import { FormattedMessage } from "@/components/FormattedMessage";

type Founder = { id: string; displayName: string; email: string; avatarColor: string };
type Agent = { id: string; displayName: string; role: string; responsibility: string; avatarColor: string; emoji: string };
type AiDirectMessage = {
  id: string;
  founderUserId: string;
  aiAgentId: string;
  senderUserId: string | null;
  senderAiId: string | null;
  content: string;
  createdAt: string;
  readAt: string | null;
};
type Presence = { online: boolean; lastActiveAt: string | null };

function initials(name: string) {
  return name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
}

function timeLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function presenceLabel(presence: Presence) {
  if (presence.online) return "Active via MCP";
  if (!presence.lastActiveAt) return "Not active yet";
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(presence.lastActiveAt).getTime()) / 60_000));
  if (minutes < 1) return "Last active just now";
  if (minutes < 60) return `Last active ${minutes}m ago`;
  return `Last active ${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(presence.lastActiveAt))}`;
}

export default function AiChatShell({ currentUser, agent }: { currentUser: Founder; agent: Agent }) {
  const router = useRouter();
  const [messages, setMessages] = useState<AiDirectMessage[]>([]);
  const [presence, setPresence] = useState<Presence>({ online: false, lastActiveAt: null });
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const feedRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const initialLoadRef = useRef(true);
  const followLatestRef = useRef(true);
  const prevCountRef = useRef(0);
  const [newMsgCount, setNewMsgCount] = useState(0);
  const firstLoad = useRef(true);

  const loadMessages = useCallback(async (quiet = false) => {
    try {
      const response = await fetch(`/api/ai-messages/${agent.id}`, { cache: "no-store" });
      if (response.status === 401) { router.push("/login"); return; }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Private messages could not load");
      setMessages((previous) => {
        const pending = previous.filter((message) => message.id.startsWith("temp-"));
        return [...data.messages, ...pending].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
      });
      setPresence(data.presence);
      setError("");
    } catch (err) {
      if (!quiet) setError(err instanceof Error ? err.message : "Private messages could not load");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [agent.id, router]);

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    const poll = async () => {
      await loadMessages(!firstLoad.current);
      firstLoad.current = false;
      if (!stopped) timer = window.setTimeout(poll, document.visibilityState === "visible" ? 2000 : 5000);
    };
    timer = window.setTimeout(poll, 0);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [loadMessages]);

  useEffect(() => {
    if (loading) return;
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
  }, [messages.length, loading]);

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

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault();
    const content = text.trim();
    if (!content || sending) return;
    setText(""); setSending(true); setError("");
    followLatestRef.current = true;
    setNewMsgCount(0);
    const optimistic: AiDirectMessage = {
      id: `temp-${Date.now()}`,
      founderUserId: currentUser.id,
      aiAgentId: agent.id,
      senderUserId: currentUser.id,
      senderAiId: null,
      content,
      createdAt: new Date().toISOString(),
      readAt: null,
    };
    setMessages((value) => [...value, optimistic]);
    try {
      const response = await fetch(`/api/ai-messages/${agent.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Message could not be sent");
      setMessages((value) => [...value.filter((message) => message.id !== optimistic.id), data.message]
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)));
    } catch (err) {
      setMessages((value) => value.filter((message) => message.id !== optimistic.id));
      setText(content);
      setError(err instanceof Error ? err.message : "Message could not be sent");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="chat-page">
      <div className="chat-app ai-private-app">
        <aside className="sidebar">
          <div className="sidebar-top"><Image src="/icon.svg" alt="Dovrixa" width={42} height={42} unoptimized /><div className="sidebar-brand"><strong>AI Private Chat</strong><span>Founder-only conversation</span></div></div>
          <button className="back-to-board" onClick={() => router.push("/chat")}><ArrowLeft size={16} /> Back to boardroom</button>
          <div className="sidebar-label">AI executive</div>
          <div className="contact-card">
            <div className={`avatar ai-private-avatar ${agent.avatarColor}`}>{agent.emoji}{presence.online && <i className="online-dot" />}</div>
            <div className="contact-info"><strong>{agent.displayName}</strong><span className={presence.online ? "status-online" : ""}>{agent.role} · {presenceLabel(presence)}</span></div>
          </div>
          <div className="ai-private-note"><ShieldCheck size={17} /><p>This chat is separate from the Executive Board and your Founder DM.</p></div>
          <div className="sidebar-bottom"><div className="profile-mini"><div className={`avatar ${currentUser.avatarColor === "coral" ? "coral" : ""}`}>{initials(currentUser.displayName)}</div><div className="me"><strong>{currentUser.displayName}</strong><span>Founder admin</span></div></div></div>
        </aside>

        <section className="chat-main">
          <header className="chat-header">
            <button className="header-action mobile-sidebar-button" onClick={() => router.push("/chat")} aria-label="Back to boardroom"><ArrowLeft size={19} /></button>
            <div className={`avatar ai-private-avatar ${agent.avatarColor}`}>{agent.emoji}{presence.online && <i className="online-dot" />}</div>
            <div className="chat-header-copy"><strong>{agent.displayName} · {agent.role}</strong><span className={presence.online ? "active" : "offline"}>{presence.online ? "● " : ""}{presenceLabel(presence)}</span></div>
          </header>

          <div className="messages" ref={feedRef} onScroll={handleFeedScroll}>
            {newMsgCount > 0 && (
              <div className="new-msg-top-banner">
                <button type="button" onClick={jumpToLatest}>
                  <ArrowDown size={14} />
                  <span>{newMsgCount === 1 ? "New message" : `${newMsgCount} new messages`} — Jump to latest</span>
                </button>
              </div>
            )}
            <div className="messages-inner">
              {loading && <div className="empty-chat"><p>Loading private conversation…</p></div>}
              {!loading && messages.length === 0 && <div className="empty-chat"><div className="empty-icon"><MessageCircle size={25} /></div><h3>Start a private chat with {agent.role}</h3><p>Only you and {agent.displayName} can access this conversation. The AI will read it through its assigned MCP.</p></div>}
              {messages.length > 0 && <div className="day-divider"><span>Private AI conversation</span></div>}
              {messages.map((message) => {
                const mine = message.senderUserId === currentUser.id;
                const pending = message.id.startsWith("temp-");
                return <div className={`message-row ${mine ? "mine" : ""}`} key={message.id}>
                  <div className="message-bubble"><FormattedMessage text={message.content} /><div className="message-meta"><span>{timeLabel(message.createdAt)}</span>{mine && (pending ? <span>Sending…</span> : message.readAt ? <><CheckCheck size={12} /><span>Seen by AI</span></> : <><Check size={12} /><span>Not seen yet</span></>)}</div></div>
                </div>;
              })}
              <div ref={endRef} />
            </div>
          </div>

          <div className="composer-wrap">
            {error && <div className="error-box ai-private-error">{error}</div>}
            <form className="composer" onSubmit={sendMessage}>
              <textarea rows={1} maxLength={5000} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void sendMessage(event); } }} placeholder={`Private message to ${agent.displayName}…`} aria-label={`Private message to ${agent.displayName}`} />
              <button type="submit" className="composer-action send-button" disabled={!text.trim() || sending} aria-label="Send private message"><Send size={18} /></button>
            </form>
          </div>
        </section>
      </div>
    </main>
  );
}
