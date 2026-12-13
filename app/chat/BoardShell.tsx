"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { AI_PRESETS, PLANS, type PlanId, resolveEffectivePlan } from "@/lib/plans";
import AlertsBar from "./AlertsBar";
import DirectDirectoryView from "./DirectDirectoryView";
import { type AlertDestination, isWatching, useAlerts } from "./useAlerts";
import MemberInspectorModal from "./MemberInspectorModal";
import McpSetupPage from "./McpSetupPage";
import StarterMessages from "./StarterMessages";
import { profilePhoto } from "./CameraCapture";
import { FormattedMessage } from "@/components/FormattedMessage";
import {
  ArrowDown, Bell, Bot, Camera, Check, Clipboard, Crown, Lightbulb, LogOut, Menu, MessageSquareText,
  MoreHorizontal, Pencil, Plus, Search, Send, Settings, ShieldCheck,
  UserRound, UsersRound, X, Zap, Mail, AlertCircle, Loader2,
} from "lucide-react";

type PendingInvite = {
  id: string;
  organizationId: string;
  organizationName: string;
  role: string;
  status: string;
  createdAt: string;
  senderName: string;
  senderEmail: string;
};

type CurrentUser = {
  id: string;
  organizationId: string;
  organizationName: string | null;
  organizationAvatarUrl?: string | null;
  organizationPlan: PlanId;
  organizationCustomAiLimit?: number | null;
  organizationCustomPeopleLimit?: number | null;
  displayName: string;
  email: string;
  dvaId?: string | null;
  role: string;
  isAdmin: boolean;
  avatarColor: string;
  avatarUrl?: string | null;
};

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
type BoardMessage = {
  id: string;
  senderUserId: string | null;
  senderAiId: string | null;
  content: string;
  createdAt: string;
};

const ROLE_META = Object.fromEntries(AI_PRESETS.map((preset) => [preset.role, preset])) as Record<string, { title: string; emoji: string; responsibility: string }>;

function initials(name: string) {
  return name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
}

function firstName(name: string) {
  return name.split(/\s+/)[0] || name;
}

function timeLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function isOnline(member: Member) {
  return !!member.lastActiveAt && Date.now() - new Date(member.lastActiveAt).getTime() < 60_000;
}

export default function BoardShell({ initialUser }: { initialUser: CurrentUser }) {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState(initialUser);
  const [members, setMembers] = useState<Member[]>([]);
  const [messages, setMessages] = useState<BoardMessage[]>([]);
  const [text, setText] = useState("");
  const [ideasOpen, setIdeasOpen] = useState(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [activeView, setActiveView] = useState<"group" | "directory" | "inspector">("group");
  const [directTarget, setDirectTarget] = useState<Member | null>(null);
  const [directOpenCount, setDirectOpenCount] = useState(0);
  const [openChat, setOpenChat] = useState<Member | null>(null);
  const [editWorkspaceOpen, setEditWorkspaceOpen] = useState(false);
  const [invitationsOpen, setInvitationsOpen] = useState(false);
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [mobileMembers, setMobileMembers] = useState(false);
  const [selected, setSelected] = useState<Member | null>(null);
  const [secret, setSecret] = useState<{ title: string; copyLabel: string; value: string; note: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const initialLoad = useRef(true);
  const followLatestRef = useRef(true);
  const prevCountRef = useRef(0);
  const [newMsgCount, setNewMsgCount] = useState(0);

  const loadBoard = useCallback(async (quiet = false) => {
    try {
      const [boardRes, invitesRes] = await Promise.all([
        fetch("/api/board", { cache: "no-store" }),
        fetch("/api/members/invitations", { cache: "no-store" }),
      ]);
      const data = await boardRes.json();
      if (!boardRes.ok) throw new Error(data.error || "Could not load the boardroom.");
      setCurrentUser(data.currentUser);
      setMembers(data.members);
      setMessages(data.messages);
      setError("");

      if (invitesRes.ok) {
        const invitesData = await invitesRes.json();
        setPendingInvites(invitesData.invitations || []);
      }
    } catch (err) {
      if (!quiet) setError(err instanceof Error ? err.message : "Could not load the boardroom.");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => void loadBoard(), 0);
    const timer = window.setInterval(() => void loadBoard(true), 3500);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [loadBoard]);

  useEffect(() => {
    if (loading) return;
    if (initialLoad.current) {
      endRef.current?.scrollIntoView({ behavior: "auto" });
      initialLoad.current = false;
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

  function openAlert(to: AlertDestination) {
    setSelected(null);
    setMobileMembers(false);
    if (to.channel === "board") {
      setActiveView("group");
      return;
    }
    const member = members.find((item) => item.type === "ai" && item.id === to.agentId);
    if (!member) return;
    setDirectTarget(member);
    setDirectOpenCount((value) => value + 1);
    setActiveView("directory");
  }
  const { alerts, refresh: refreshAlerts, markBoardRead, dismissSignal, canAsk, askPermission } = useAlerts(openAlert);
  const unreadPrivate = [...Object.values(alerts.ai), ...Object.values(alerts.people)].reduce((sum, value) => sum + value, 0);
  const unreadTotal = unreadPrivate + alerts.board;
  const viewing: AlertDestination | null = activeView === "group"
    ? { channel: "board" }
    : activeView === "directory" && openChat?.type === "ai" ? { channel: "private", agentId: openChat.id } : null;

  // The group counts as read only while someone is actually looking at it.
  useEffect(() => {
    if (activeView !== "group" || alerts.board === 0) return;
    const readIfWatching = () => { if (isWatching()) void markBoardRead(); };
    readIfWatching();
    window.addEventListener("focus", readIfWatching);
    return () => window.removeEventListener("focus", readIfWatching);
  }, [activeView, alerts.board, markBoardRead]);

  // Opening a chat reads it on the server; refresh shortly after so its badge clears.
  useEffect(() => {
    if (!openChat) return;
    const timer = window.setTimeout(() => void refreshAlerts(), 1200);
    return () => window.clearTimeout(timer);
  }, [openChat, refreshAlerts]);

  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, "");
    document.title = unreadTotal > 0 ? `(${unreadTotal}) ${base}` : base;
  }, [unreadTotal]);

  const memberById = useMemo(() => new Map(members.map((member) => [member.id, member])), [members]);
  const aiCount = members.filter((member) => member.type === "ai").length;
  const peopleCount = members.filter((member) => member.type === "person").length;
  const activePlan = resolveEffectivePlan(currentUser.organizationPlan, {
    aiLimit: currentUser.organizationCustomAiLimit,
    peopleLimit: currentUser.organizationCustomPeopleLimit,
  });
  const filteredMembers = members.filter((member) => {
    const target = `${member.displayName} ${member.role} ${member.type === "ai" ? member.responsibility : member.email}`.toLowerCase();
    return target.includes(query.trim().toLowerCase());
  });

  // Fills the box instead of sending, so the person can change the text first.
  function fillStarter(value: string) {
    setText(value);
    setIdeasOpen(false);
    window.setTimeout(() => {
      const box = composerRef.current;
      if (!box) return;
      box.focus();
      const blank = /\[[^\]]+\]/.exec(value); // select the part they need to fill in
      if (blank) box.setSelectionRange(blank.index, blank.index + blank[0].length);
    }, 0);
  }

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault();
    const content = text.trim();
    if (!content || sending) return;
    setText("");
    setSending(true);
    followLatestRef.current = true;
    setNewMsgCount(0);
    const optimistic: BoardMessage = {
      id: `temp-${Date.now()}`,
      senderUserId: currentUser.id,
      senderAiId: null,
      content,
      createdAt: new Date().toISOString(),
    };
    setMessages((value) => [...value, optimistic]);
    try {
      const response = await fetch("/api/board", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Message could not be sent.");
      setMessages((value) => value.map((message) => message.id === optimistic.id ? data.message : message));
    } catch (err) {
      setMessages((value) => value.filter((message) => message.id !== optimistic.id));
      setText(content);
      setError(err instanceof Error ? err.message : "Message could not be sent.");
    } finally {
      setSending(false);
    }
  }

  async function generateMcp(member: AiMember) {
    setError("");
    try {
      const response = await fetch("/api/members", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: member.id, type: "ai" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "MCP config could not be generated.");
      setSecret({
        title: `${member.role} MCP ready`,
        copyLabel: "Copy MCP JSON",
        value: data.mcpConfig,
        note: "This token is shown once. Add the JSON to the AI client, then tell the AI to use its assigned board role.",
      });
      setSelected(null);
      void loadBoard(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "MCP config could not be generated.");
    }
  }

  async function removeMember(member: Member) {
    const message = member.type === "ai"
      ? `Remove ${member.displayName} (${member.role}) and revoke its MCP access?`
      : `Remove ${member.displayName} from the boardroom?`;
    if (!window.confirm(message)) return;
    try {
      const response = await fetch("/api/members", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: member.id, type: member.type }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Member could not be removed.");
      setSelected(null);
      await loadBoard(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Member could not be removed.");
    }
  }

  async function copySecret(customText?: string) {
    if (!secret) return;
    await navigator.clipboard.writeText(customText ?? secret.value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <main className="board-page">
      <AlertsBar alerts={alerts} viewing={viewing} onOpen={openAlert} onDismissSignal={(id) => void dismissSignal(id)} />
      <div className={`board-app ${activeView !== "group" ? "full-subpage" : ""}`}>
        <aside className="board-rail">
          <div className="board-logo"><Image src="/brand/dovrixa-logo.svg" alt="Dovrixa" width={132} height={40} unoptimized priority /><small>{currentUser.organizationName || "Organization command center"}</small></div>
          <nav className="rail-nav" aria-label="Main navigation">
            <button type="button" className={activeView === "group" ? "active" : ""} onClick={() => { setActiveView("group"); setSelected(null); }}><MessageSquareText size={20} /><span>Team group</span>{alerts.board > 0 && <b className="unread-count">{alerts.board}</b>}</button>
            <button type="button" className={activeView === "directory" ? "active" : ""} onClick={() => { setActiveView("directory"); setSelected(null); setMobileMembers(false); }}><UsersRound size={20} /><span>People & AI</span>{unreadPrivate > 0 && <b className="unread-count">{unreadPrivate}</b>}</button>
            <button type="button" onClick={() => currentUser.isAdmin && setAddOpen(true)}><Bot size={20} /><span>Add custom AI</span><i>{aiCount}</i></button>
            <button
              type="button"
              className={`rail-requests-btn ${pendingInvites.length > 0 ? "has-invites" : ""}`}
              onClick={() => setInvitationsOpen(true)}
            >
              <Mail size={20} />
              <span>Requests</span>
              {pendingInvites.length > 0 && <b>{pendingInvites.length}</b>}
            </button>
          </nav>
          <div className="rail-callout">
            <span className="callout-icon"><Zap size={18} /></span>
            <strong>{activePlan.name} workspace</strong>
            <p>{peopleCount || 1}/{activePlan.peopleLimit ?? "∞"} people · {aiCount}/{activePlan.aiLimit ?? "∞"} AI members</p>
            {currentUser.isAdmin && <button type="button" onClick={() => setAddOpen(true)}><Plus size={16} /> Add people or AI</button>}
          </div>
          <div className="rail-profile">
            <button type="button" className="rail-profile-main" onClick={() => router.push("/settings")} aria-label="Open profile settings">
              <MemberAvatar member={{ ...currentUser, type: "person", lastActiveAt: new Date().toISOString() }} size="small" />
              <span className="rail-profile-copy"><strong>{firstName(currentUser.displayName)}</strong><span>{currentUser.isAdmin ? "Workspace owner" : currentUser.role}</span></span>
              <Settings size={16} className="rail-profile-settings" />
            </button>
            <button type="button" className="rail-profile-logout" onClick={logout} title="Sign out" aria-label="Sign out"><LogOut size={16} /></button>
          </div>
        </aside>

        <section className={`board-chat ${activeView === "inspector" ? "inspector-mode" : activeView === "directory" ? "directory-mode" : ""}`}>
          {activeView === "inspector" && selected ? (
            <MemberInspectorModal
              key={selected.id}
              member={selected}
              currentUserId={currentUser.id}
              canManage={currentUser.isAdmin}
              onClose={() => {
                setSelected(null);
                setActiveView("group");
              }}
              onMcp={generateMcp}
              onRemove={removeMember}
              onPrivateChat={(member) => {
                setSelected(null);
                setDirectTarget(member);
                setActiveView("directory");
                setMobileMembers(false);
              }}
            />
          ) : (
            <>
              <header className="board-header">
                <button className="mobile-menu" onClick={() => setMobileMembers(true)} aria-label="Open members"><Menu size={20} /></button>
                <div
                  className={`header-title ${currentUser.isAdmin ? "editable" : ""}`}
                  onClick={() => currentUser.isAdmin && setEditWorkspaceOpen(true)}
                  title={currentUser.isAdmin ? "Click to edit workspace name & DP" : undefined}
                  role={currentUser.isAdmin ? "button" : undefined}
                  tabIndex={currentUser.isAdmin ? 0 : undefined}
                >
                  <span className="header-icon">
                    {currentUser.organizationAvatarUrl ? (
                      <img src={currentUser.organizationAvatarUrl} alt="Workspace DP" className="workspace-dp-img" />
                    ) : (
                      <UsersRound size={20} />
                    )}
                  </span>
                  <div>
                    <h1 className="workspace-name-row">
                      <span>{currentUser.organizationName || "Organization workspace"}</span>
                      {currentUser.isAdmin && <Pencil size={13} className="workspace-edit-pencil" />}
                    </h1>
                    <p><i /> {members.length || 1} members · {activeView === "directory" ? "Direct 1-on-1 messages" : "People & AI team"}</p>
                  </div>
                </div>
                {canAsk && <button type="button" className="notify-enable" onClick={() => void askPermission()} title="Get a notification when an AI writes to you"><Bell size={15} /><span>Turn on notifications</span></button>}
                <div className="header-founders" aria-label="Organization owners">
                  {members.filter((member) => member.type === "person" && member.isAdmin).slice(0, 3).map((member) => <MemberAvatar key={member.id} member={member} size="tiny" />)}
                  <span>Owners</span>
                </div>
                <button
                  type="button"
                  className={`header-requests-button ${pendingInvites.length > 0 ? "has-badge" : ""}`}
                  onClick={() => setInvitationsOpen(true)}
                  title="Workspace join requests"
                >
                  <Mail size={16} />
                  <span>Requests</span>
                  {pendingInvites.length > 0 && <span className="req-counter">{pendingInvites.length}</span>}
                </button>
                {currentUser.isAdmin && <button className="add-member-button" onClick={() => setAddOpen(true)}><Plus size={18} /><span>Add people or AI</span></button>}
              </header>

              {activeView === "directory" ? (
                <DirectDirectoryView
                  key={`${directTarget?.id || "directory"}-${directOpenCount}`}
                  alerts={alerts}
                  onSelectedChange={setOpenChat}
                  currentUserId={currentUser.id}
                  members={members}
                  initialSelected={directTarget}
                />
              ) : (
                <>
                  <div className="board-feed" ref={feedRef} onScroll={handleFeedScroll}>
                    {newMsgCount > 0 && (
                      <div className="new-msg-top-banner">
                        <button type="button" onClick={jumpToLatest}>
                          <ArrowDown size={14} />
                          <span>{newMsgCount === 1 ? "New message" : `${newMsgCount} new messages`} — Jump to latest</span>
                        </button>
                      </div>
                    )}
                    <div className="feed-inner">
                      {error && <div className="board-error"><span>{error}</span><button onClick={() => setError("")}><X size={15} /></button></div>}
                      {loading ? <MessageSkeleton /> : messages.length === 0 ? (
                        <div className="board-empty"><span><MessageSquareText size={26} /></span><small>TEAM CONVERSATION</small><h3>Start the conversation</h3><p>Share an update, ask your team a question, or bring a custom AI into the discussion.</p>{currentUser.isAdmin && <button type="button" onClick={() => setAddOpen(true)}><Plus size={17} /> Add people or AI</button>}</div>
                      ) : (
                        <div className="message-list">
                          <div className="date-separator"><span>Board conversation</span></div>
                          {messages.map((message) => {
                            const member = memberById.get(message.senderUserId || message.senderAiId || "");
                            const mine = message.senderUserId === currentUser.id;
                            const ai = member?.type === "ai";
                            return (
                              <article className={`board-message ${mine ? "mine" : ""}`} key={message.id}>
                                {member ? <MemberAvatar member={member} size="message" /> : <span className="member-avatar message ghost">?</span>}
                                <div className="message-content">
                                  <div className="message-author">
                                    <strong>{member?.displayName || "Former member"}</strong>
                                    <span className={ai ? "ai-role" : "person-role"}>{ai && <Bot size={11} />}{member?.role || "Member"}</span>
                                    <time>{timeLabel(message.createdAt)}</time>
                                  </div>
                                  <div className="board-bubble"><FormattedMessage text={message.content} /></div>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      )}
                      <div ref={endRef} />
                    </div>
                  </div>

                  <footer className="board-composer-wrap">
                    {!loading && (ideasOpen || (messages.length === 0 && !text)) && <StarterMessages onPick={fillStarter} />}
                    <form className="board-composer" onSubmit={sendMessage}>
                      {messages.length > 0 && (
                        <button type="button" className="ideas-button" aria-expanded={ideasOpen} aria-label="Suggested messages" title="Suggested messages" onClick={() => setIdeasOpen((open) => !open)}><Lightbulb size={18} /></button>
                      )}
                      <textarea ref={composerRef} rows={text.length > 90 ? 3 : 1} maxLength={5000} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void sendMessage(event); }
                      }} placeholder="Type a message" aria-label="Message your organization group" />
                      <button type="submit" disabled={!text.trim() || sending} aria-label="Send message"><Send size={18} /></button>
                    </form>
                    <p><ShieldCheck size={13} /> Private organization workspace</p>
                  </footer>
                </>
              )}
            </>
          )}
        </section>

        <MembersPanel
          className={mobileMembers ? "mobile-open" : ""}
          members={filteredMembers}
          total={members.length}
          query={query}
          onQuery={setQuery}
          onClose={() => setMobileMembers(false)}
          onSelect={(member) => {
            setSelected(member);
            setActiveView("inspector");
            setMobileMembers(false);
          }}
          onMcp={currentUser.isAdmin ? (member) => {
            setMobileMembers(false);
            void generateMcp(member);
          } : undefined}
        />
        {mobileMembers && <button className="members-scrim" onClick={() => setMobileMembers(false)} aria-label="Close members" />}

        <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
          <button
            type="button"
            className={activeView === "group" && !mobileMembers ? "active" : ""}
            onClick={() => {
              setActiveView("group");
              setSelected(null);
              setMobileMembers(false);
            }}
          >
            <span className="mobile-nav-icon-wrap"><MessageSquareText size={19} />{alerts.board > 0 && <b className="unread-count">{alerts.board}</b>}</span>
            <span>Group</span>
          </button>
          <button
            type="button"
            className={activeView === "directory" && !mobileMembers ? "active" : ""}
            onClick={() => {
              setActiveView("directory");
              setSelected(null);
              setMobileMembers(false);
            }}
          >
            <span className="mobile-nav-icon-wrap"><UsersRound size={19} />{unreadPrivate > 0 && <b className="unread-count">{unreadPrivate}</b>}</span>
            <span>People &amp; AI</span>
          </button>
          <button
            type="button"
            className={mobileMembers ? "active" : ""}
            onClick={() => setMobileMembers(true)}
          >
            <Bot size={19} />
            <span>Team</span>
          </button>
          <button
            type="button"
            onClick={() => setInvitationsOpen(true)}
          >
            <span className="mobile-nav-icon-wrap">
              <Mail size={19} />
              {pendingInvites.length > 0 && <b className="mobile-nav-badge">{pendingInvites.length}</b>}
            </span>
            <span>Requests</span>
          </button>
          <button
            type="button"
            onClick={() => router.push("/settings")}
          >
            <Settings size={19} />
            <span>Settings</span>
          </button>
        </nav>
      </div>

      {addOpen && <AddMemberModal planId={currentUser.organizationPlan} peopleCount={peopleCount} aiCount={aiCount} existingAiRoles={members.filter((member): member is AiMember => member.type === "ai").map((member) => member.role)} onClose={() => setAddOpen(false)} onCreated={(result) => {
        setAddOpen(false);
        if (result.mcpConfig) setSecret({ title: result.title || `${result.member?.role ?? "AI Team"} MCP ready`, copyLabel: "Copy MCP JSON", value: result.mcpConfig, note: "Combined MCP JSON for all selected AIs. Paste it once into your AI client and keep it private." });
        if (result.credentials) setSecret({ title: "Login created", copyLabel: "Copy login details", value: `User ID: ${result.credentials.userId}\nTemporary password: ${result.credentials.temporaryPassword}`, note: "Share this privately. The new member should change the password after first login." });
        void loadBoard(true);
      }} />}
      {editWorkspaceOpen && (
        <EditWorkspaceModal
          initialName={currentUser.organizationName || ""}
          initialAvatarUrl={currentUser.organizationAvatarUrl || null}
          onClose={() => setEditWorkspaceOpen(false)}
          onSaved={(updated) => {
            setCurrentUser((prev) => ({
              ...prev,
              organizationName: updated.name,
              organizationAvatarUrl: updated.avatarUrl,
            }));
            setEditWorkspaceOpen(false);
          }}
        />
      )}
      {secret && (secret.value.trim().startsWith("{") ? (
        <McpSetupPage
          title={secret.title}
          note={secret.note}
          rawConfig={secret.value}
          onRotate={currentUser.isAdmin ? async () => {
            const match = secret.value.match(/\/api\/mcp\/([^/?#"]+)/);
            const agent = match ? members.find((m): m is AiMember => m.type === "ai" && m.id === match[1]) : undefined;
            if (agent) await generateMcp(agent);
          } : undefined}
          onClose={() => { setSecret(null); setCopied(false); }}
        />
      ) : (
        <SecretModal secret={secret} copied={copied} onCopy={copySecret} onClose={() => { setSecret(null); setCopied(false); }} />
      ))}
      {invitationsOpen && (
        <InvitationsModal
          invitations={pendingInvites}
          onClose={() => setInvitationsOpen(false)}
          onProcessed={() => {
            void loadBoard(true);
          }}
        />
      )}
    </main>
  );
}

function MemberAvatar({ member, size = "normal" }: { member: Member; size?: "tiny" | "small" | "normal" | "message" }) {
  const ai = member.type === "ai";
  const meta = ROLE_META[member.role];
  return (
    <span className={`member-avatar ${size} ${ai ? `ai ${member.avatarColor}` : "person"}`}>
      {member.type === "person" && member.avatarUrl ? <Image src={member.avatarUrl} alt="" width={58} height={58} unoptimized /> : ai ? meta?.emoji || <Bot size={17} /> : initials(member.displayName)}
      {isOnline(member) && <i />}
    </span>
  );
}

function MembersPanel({ className, members, total, query, onQuery, onClose, onSelect, onMcp }: {
  className: string;
  members: Member[];
  total: number;
  query: string;
  onQuery: (value: string) => void;
  onClose: () => void;
  onSelect: (member: Member) => void;
  onMcp?: (member: AiMember) => void;
}) {
  const people = members.filter((member) => member.type === "person");
  const agents = members.filter((member) => member.type === "ai");
  return (
    <aside className={`members-panel ${className}`}>
      <div className="members-head"><div><h2>People & AI</h2><p>{total} members in this workspace</p></div><button className="panel-close" onClick={onClose} aria-label="Close member list"><X size={19} /></button></div>
      <label className="member-search"><Search size={16} /><input value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Search name or role" /></label>
      <div className="member-scroll">
        <MemberSection title="Owners & people" count={people.length} members={people} onSelect={onSelect} />
        <MemberSection title="Custom AI team" count={agents.length} members={agents} onSelect={onSelect} onMcp={onMcp} />
        {!members.length && <p className="no-members">No matching members.</p>}
      </div>
      <div className="mcp-note"><Bot size={17} /><div><strong>Separate MCP per AI</strong><p>Every connection is role-bound and can be revoked independently.</p></div></div>
    </aside>
  );
}

function MemberSection({ title, count, members, onSelect, onMcp }: { title: string; count: number; members: Member[]; onSelect: (member: Member) => void; onMcp?: (member: AiMember) => void }) {
  if (!members.length) return null;
  return (
    <section className="member-section">
      <div className="member-section-title"><span>{title}</span><b>{count}</b></div>
      <div className="member-cards">
        {members.map((member) => {
          const ai = member.type === "ai";
          const meta = ROLE_META[member.role];
          return (
            <button className="member-card" key={member.id} onClick={() => onSelect(member)}>
              <MemberAvatar member={member} />
              <span className="member-copy"><strong>{member.displayName}</strong><small>{ai ? `${member.role} · ${meta?.title || "Custom AI"}` : member.isAdmin ? "Workspace owner" : member.role}</small></span>
              {ai ? (
                onMcp ? (
                  <span
                    role="button"
                    tabIndex={0}
                    title={member.hasMcp ? "Rotate MCP token or switch AI client" : "Setup MCP connection"}
                    className={`connection-state ${member.hasMcp ? "ready" : "pending"}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMcp(member);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        onMcp(member);
                      }
                    }}
                  >
                    {member.hasMcp ? "MCP ↻" : "Setup"}
                  </span>
                ) : (
                  <span className={`connection-state ${member.hasMcp ? "ready" : "pending"}`}>{member.hasMcp ? "MCP" : "Setup"}</span>
                )
              ) : member.isAdmin ? <Crown size={15} className="crown" /> : <MoreHorizontal size={16} />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function AddMemberModal({ planId, peopleCount, aiCount, existingAiRoles, onClose, onCreated }: {
  planId: PlanId;
  peopleCount: number;
  aiCount: number;
  existingAiRoles: string[];
  onClose: () => void;
  onCreated: (result: { member?: Member; title?: string; mcpConfig?: string; credentials?: { userId: string; temporaryPassword: string } }) => void;
}) {
  const plan = PLANS[planId];
  const availablePresets = AI_PRESETS.slice(0, plan.presetLimit);
  const firstAvailablePreset = availablePresets.find((preset) => !existingAiRoles.includes(preset.role)) ?? availablePresets[0];
  const [type, setType] = useState<"ai" | "person">("ai");
  const [selectedRoles, setSelectedRoles] = useState<string[]>(() => {
    const initial = new Set<string>(["CEO", ...existingAiRoles]);
    return Array.from(initial);
  });
  const [displayName, setDisplayName] = useState(plan.customAiProfiles ? "" : firstAvailablePreset.displayName);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [foundUser, setFoundUser] = useState<{
    id: string;
    displayName: string;
    email: string;
    dvaId: string;
    avatarColor?: string;
    avatarUrl?: string | null;
    isAlreadyMember: boolean;
    hasPendingInvitation: boolean;
    isSelf: boolean;
  } | null>(null);
  const [searchError, setSearchError] = useState("");
  const [role, setRole] = useState(plan.customAiProfiles ? "AI Assistant" : firstAvailablePreset.role);
  const [responsibility, setResponsibility] = useState(plan.customAiProfiles ? "" : firstAvailablePreset.responsibility);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [inviteSuccess, setInviteSuccess] = useState("");
  const aiAtLimit = plan.aiLimit !== null && aiCount >= plan.aiLimit;
  const peopleAtLimit = plan.peopleLimit !== null && peopleCount >= plan.peopleLimit;

  function togglePresetRole(targetRole: string) {
    if (targetRole === "CEO" || existingAiRoles.includes(targetRole)) return;
    setSelectedRoles((prev) =>
      prev.includes(targetRole) ? prev.filter((r) => r !== targetRole) : [...prev, targetRole],
    );
  }

  function selectAllAvailable() {
    const allRoles = availablePresets.map((p) => p.role);
    const limit = plan.aiLimit ?? allRoles.length;
    setSelectedRoles(allRoles.slice(0, limit));
  }

  useEffect(() => {
    if (type !== "person") return;
    const clean = searchQuery.trim();
    if (!clean || clean.length < 2) {
      const resetTimer = setTimeout(() => {
        setFoundUser(null);
        setSearchError("");
      }, 0);
      return () => clearTimeout(resetTimer);
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError("");
      try {
        const res = await fetch(`/api/users/find?query=${encodeURIComponent(clean)}`);
        const json = await res.json();
        if (json.found && json.user) {
          setFoundUser(json.user);
          setSearchError("");
        } else {
          setFoundUser(null);
          setSearchError("No user found with this Email or User ID. Make sure the user has an account.");
        }
      } catch {
        setFoundUser(null);
        setSearchError("Failed to search user.");
      } finally {
        setSearching(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchQuery, type]);

  function changeRole(value: string) {
    setRole(value);
    if (type === "ai") {
      const preset = availablePresets.find((item) => item.role === value);
      if (preset && !plan.customAiProfiles) {
        setDisplayName(preset.displayName);
        setResponsibility(preset.responsibility);
      }
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");

    if (type === "person") {
      if (!foundUser) {
        setError("Please search and select a registered user by Email or User ID.");
        return;
      }
      if (foundUser.isAlreadyMember) {
        setError("This user is already a member of your workspace.");
        return;
      }
      if (foundUser.isSelf) {
        setError("You cannot invite yourself.");
        return;
      }
      if (foundUser.hasPendingInvitation) {
        setError("An invitation has already been sent to this user.");
        return;
      }
      if (!role.trim()) {
        setError("Please specify the role for this person.");
        return;
      }

      setSaving(true);
      try {
        const response = await fetch("/api/members/invite", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            receiverUserId: foundUser.id,
            role: role.trim(),
          }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Failed to send invitation.");
        setInviteSuccess(data.message || "Invitation request sent!");
        setTimeout(() => {
          onClose();
        }, 1500);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to send invitation.");
      } finally {
        setSaving(false);
      }
      return;
    }

    // AI Member Creation
    setSaving(true);
    try {
      if (!plan.customAiProfiles) {
        const response = await fetch("/api/members/batch-ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roles: selectedRoles }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "AI members could not be configured.");
        onCreated({
          title: `${data.totalActive} AI${data.totalActive === 1 ? "" : "s"} Combined MCP Ready`,
          mcpConfig: data.mcpConfig,
        });
        return;
      }

      const response = await fetch("/api/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "ai",
          displayName,
          role,
          responsibility,
          presetRole: undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "AI member could not be added.");
      onCreated(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI member could not be added.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="board-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form className="board-modal add-modal" onSubmit={submit}>
        <div className="modal-title">
          <div>
            <span className="modal-icon"><Plus size={19} /></span>
            <div>
              <h2>{type === "person" ? "Invite a team member" : "Add an AI leader"}</h2>
              <p>{plan.name} · {aiCount}/{plan.aiLimit ?? "∞"} AI · {peopleCount}/{plan.peopleLimit ?? "∞"} people</p>
            </div>
          </div>
          <button type="button" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="type-switch">
          <button
            type="button"
            className={type === "ai" ? "active" : ""}
            onClick={() => {
              setType("ai");
              setError("");
              if (plan.customAiProfiles) {
                setDisplayName("");
                setRole("AI Assistant");
                setResponsibility("");
              } else {
                setRole(firstAvailablePreset.role);
                setDisplayName(firstAvailablePreset.displayName);
                setResponsibility(firstAvailablePreset.responsibility);
              }
            }}
          >
            <Bot size={18} />
            <span><strong>{plan.customAiProfiles ? "Custom AI" : "AI team member"}</strong><small>{plan.customAiProfiles ? "Create any role + MCP" : `${plan.presetLimit} managed roles`}</small></span>
          </button>

          <button
            type="button"
            className={type === "person" ? "active" : ""}
            onClick={() => {
              setType("person");
              setRole("");
              setError("");
            }}
          >
            <UserRound size={18} />
            <span><strong>Person</strong><small>Find by Email or User ID</small></span>
          </button>
        </div>

        {((type === "ai" && aiAtLimit) || (type === "person" && peopleAtLimit)) && (
          <div className="plan-limit-warning">
            <Crown size={17} />
            <div>
              <strong>{plan.name} limit reached</strong>
              <p>Upgrade your plan from Settings → Plan & billing to add more {type === "ai" ? "AI members" : "people"}.</p>
            </div>
          </div>
        )}

        {/* AI Selection Mode (Multi-select with CEO always locked) */}
        {type === "ai" && !plan.customAiProfiles && (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
              <span style={{ fontSize: "13px", fontWeight: 600 }}>
                Select AI team ({selectedRoles.length}/{plan.aiLimit ?? availablePresets.length} in {plan.name})
              </span>
              <button
                type="button"
                className="button-secondary"
                onClick={selectAllAvailable}
                style={{ padding: "4px 10px", fontSize: "12px" }}
              >
                Select All Available
              </button>
            </div>
            <div style={{ maxHeight: "270px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px", paddingRight: "4px" }}>
              {availablePresets.map((preset) => {
                const isCeo = preset.role === "CEO";
                const alreadyAdded = existingAiRoles.includes(preset.role);
                const checked = selectedRoles.includes(preset.role);
                const locked = isCeo || alreadyAdded;
                return (
                  <label
                    key={preset.role}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "10px",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      border: checked ? "1.5px solid #4f46e5" : "1px solid #e2e8f0",
                      background: checked ? "#eef2ff" : "#ffffff",
                      cursor: locked ? "default" : "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={locked}
                      onChange={() => togglePresetRole(preset.role)}
                      style={{ marginTop: "3px" }}
                    />
                    <span style={{ fontSize: "18px", lineHeight: 1 }}>{preset.emoji}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                        <strong style={{ fontSize: "13px", color: "#0f172a" }}>{preset.displayName} · {preset.title} ({preset.role})</strong>
                        {isCeo ? (
                          <span style={{ fontSize: "11px", fontWeight: 700, color: "#4f46e5" }}>Required</span>
                        ) : alreadyAdded ? (
                          <span style={{ fontSize: "11px", fontWeight: 700, color: "#16a34a" }}>Added</span>
                        ) : null}
                      </div>
                      <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#475569" }}>{preset.responsibility}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {type === "ai" && plan.customAiProfiles && (
          <>
            <div className="board-field">
              <label htmlFor="member-name">AI Display name</label>
              <input id="member-name" required minLength={2} maxLength={120} value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="e.g. Nova" />
            </div>
            <div className="board-field">
              <label htmlFor="member-role">Custom AI role</label>
              <input id="member-role" required minLength={2} maxLength={60} value={role} onChange={(event) => changeRole(event.target.value)} placeholder="e.g. Legal Advisor, Sales Coach, CTO" />
            </div>
            <div className="board-field">
              <label htmlFor="responsibility">AI responsibility</label>
              <textarea id="responsibility" required minLength={5} maxLength={1000} rows={4} value={responsibility} onChange={(event) => setResponsibility(event.target.value)} placeholder="Describe exactly what this AI should handle for your organization." />
            </div>
          </>
        )}

        {/* Person Invitation Mode */}
        {type === "person" && (
          <>
            <div className="board-field">
              <label htmlFor="member-search-input">Email / User ID</label>
              <div className="input-with-icon">
                <input
                  id="member-search-input"
                  required
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Enter User ID (e.g. DVA_8703) or Email address"
                  autoComplete="off"
                />
                {searching && <Loader2 size={16} className="input-spinner" />}
              </div>
            </div>

            {/* Found User Preview Box */}
            {foundUser && (
              <div className={`found-user-card ${foundUser.isAlreadyMember ? "warning" : "success"}`}>
                <div className="found-user-avatar">
                  {foundUser.displayName.slice(0, 2).toUpperCase()}
                </div>
                <div className="found-user-info">
                  <div className="found-user-header">
                    <strong>{foundUser.displayName}</strong>
                    <span className="found-user-id">{foundUser.dvaId}</span>
                  </div>
                  <small>{foundUser.email}</small>
                  {foundUser.isAlreadyMember ? (
                    <span className="user-status-pill warn"><AlertCircle size={12} /> Already a member of this workspace</span>
                  ) : foundUser.hasPendingInvitation ? (
                    <span className="user-status-pill info"><Mail size={12} /> Invitation already sent (Pending)</span>
                  ) : foundUser.isSelf ? (
                    <span className="user-status-pill warn"><AlertCircle size={12} /> This is your own account</span>
                  ) : (
                    <span className="user-status-pill ready"><Check size={12} /> User found · Ready to invite</span>
                  )}
                </div>
              </div>
            )}

            {searchError && !searching && (
              <div className="search-not-found-alert">
                <AlertCircle size={14} />
                <span>{searchError}</span>
              </div>
            )}

            <div className="board-field">
              <label htmlFor="member-role">Assign Role (Designation) *</label>
              <input
                id="member-role"
                required
                minLength={2}
                maxLength={60}
                value={role}
                onChange={(event) => setRole(event.target.value)}
                placeholder="e.g. Developer, Project Manager, Accountant, HR"
              />
            </div>

            <div className="creation-preview">
              <ShieldCheck size={17} />
              <p>The user will receive an invitation request. Once they accept it, they will join your workspace with this role.</p>
            </div>
          </>
        )}

        {error && <div className="board-error"><span>{error}</span></div>}
        {inviteSuccess && <div className="board-success"><span>✓ {inviteSuccess}</span></div>}

        <div className="modal-actions">
          <button type="button" className="button-secondary" onClick={onClose}>Cancel</button>
          <button
            className="button-primary"
            disabled={
              saving ||
              (type === "ai" && plan.customAiProfiles ? aiAtLimit : false) ||
              (type === "person" && (peopleAtLimit || !foundUser || foundUser.isAlreadyMember || foundUser.hasPendingInvitation || foundUser.isSelf || !role.trim()))
            }
          >
            {saving
              ? (type === "person" ? "Sending request…" : "Generating MCP…")
              : type === "person"
                ? <><Send size={15} /> Send Request</>
                : plan.customAiProfiles
                  ? "Create AI & MCP"
                  : `Save & Get Combined JSON (${selectedRoles.length})`}
          </button>
        </div>
      </form>
    </div>
  );
}

function InvitationsModal({
  invitations,
  onClose,
  onProcessed,
}: {
  invitations: PendingInvite[];
  onClose: () => void;
  onProcessed: () => void;
}) {
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  async function handleAction(invitationId: string, action: "accept" | "reject") {
    setProcessingId(invitationId);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/members/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invitationId, action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Action failed.");
      setStatusMsg({ type: "success", text: data.message });
      onProcessed();
      if (action === "accept") {
        setTimeout(() => {
          window.location.reload();
        }, 1200);
      }
    } catch (err: unknown) {
      setStatusMsg({ type: "error", text: err instanceof Error ? err.message : "Failed to process invitation." });
    } finally {
      setProcessingId(null);
    }
  }

  return (
    <div className="board-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="board-modal invitations-modal">
        <div className="modal-title">
          <div>
            <span className="modal-icon"><Mail size={19} /></span>
            <div>
              <h2>Workspace Invitations</h2>
              <p>Join requests sent to your account</p>
            </div>
          </div>
          <button type="button" onClick={onClose}><X size={18} /></button>
        </div>

        {statusMsg && (
          <div className={`board-${statusMsg.type === "success" ? "success" : "error"}`}>
            <span>{statusMsg.text}</span>
          </div>
        )}

        {invitations.length === 0 ? (
          <div className="invitations-empty">
            <Mail size={36} />
            <p>You have no pending workspace requests.</p>
          </div>
        ) : (
          <div className="invitations-list">
            {invitations.map((inv) => (
              <div key={inv.id} className="invitation-item-card">
                <div className="inv-header">
                  <div>
                    <span className="inv-org-tag">WORKSPACE INVITATION</span>
                    <h3>{inv.organizationName}</h3>
                  </div>
                  <span className="inv-role-badge">{inv.role}</span>
                </div>
                <div className="inv-body">
                  <p>
                    Invited by <strong>{inv.senderName}</strong> ({inv.senderEmail})
                  </p>
                  <small>Received on {new Date(inv.createdAt).toLocaleDateString()}</small>
                </div>
                <div className="inv-actions">
                  <button
                    type="button"
                    className="inv-accept-btn"
                    disabled={processingId === inv.id}
                    onClick={() => handleAction(inv.id, "accept")}
                  >
                    <Check size={15} /> Accept Request
                  </button>
                  <button
                    type="button"
                    className="inv-reject-btn"
                    disabled={processingId === inv.id}
                    onClick={() => handleAction(inv.id, "reject")}
                  >
                    <X size={15} /> Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function EditWorkspaceModal({
  initialName,
  initialAvatarUrl,
  onClose,
  onSaved,
}: {
  initialName: string;
  initialAvatarUrl: string | null;
  onClose: () => void;
  onSaved: (org: { name: string; avatarUrl: string | null }) => void;
}) {
  const [name, setName] = useState(initialName);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(initialAvatarUrl);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handlePhotoUpload(file: File) {
    setError("");
    try {
      const dataUrl = await profilePhoto(file);
      setAvatarUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process image.");
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    if (cleanName.length < 2 || cleanName.length > 140) {
      setError("Workspace name must be between 2 and 140 characters.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/organization", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: cleanName, avatarUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update workspace.");
      onSaved(data.organization);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update workspace.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="board-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="board-modal add-modal" onSubmit={handleSave}>
        <div className="modal-title">
          <div>
            <span className="modal-icon"><UsersRound size={19} /></span>
            <div>
              <h2>Edit Workspace Profile</h2>
              <p>Update your workspace name and group display picture (DP)</p>
            </div>
          </div>
          <button type="button" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="workspace-dp-editor">
          <div className="workspace-dp-preview">
            {avatarUrl ? (
              <img src={avatarUrl} alt="Workspace DP" />
            ) : (
              <UsersRound size={28} />
            )}
          </div>
          <div className="workspace-dp-actions">
            <strong>Workspace DP</strong>
            <p>PNG, JPG, or WebP square icon shown in your workspace header.</p>
            <div className="workspace-dp-btns">
              <label className="dp-upload-btn">
                <Camera size={14} /> Upload DP
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handlePhotoUpload(file);
                  }}
                  style={{ display: "none" }}
                />
              </label>
              {avatarUrl && (
                <button type="button" className="dp-remove-btn" onClick={() => setAvatarUrl(null)}>
                  Remove DP
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="board-field">
          <label htmlFor="workspace-name-input">Workspace Name *</label>
          <input
            id="workspace-name-input"
            required
            minLength={2}
            maxLength={140}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. D-HAG Engineering"
          />
        </div>

        {error && <div className="board-error"><span>{error}</span></div>}

        <div className="modal-actions">
          <button type="button" className="button-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="button-primary" disabled={saving}>
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </form>
    </div>
  );
}

function SecretModal({
  secret,
  copied,
  onCopy,
  onClose,
}: {
  secret: { title: string; copyLabel: string; value: string; note: string };
  copied: boolean;
  onCopy: (customText?: string) => void;
  onClose: () => void;
}) {
  const [activeTab, setActiveTab] = useState<"cursor" | "claude" | "antigravity" | "raw">("cursor");
  const [isOnline, setIsOnline] = useState(false);

  const mcpInfo = useMemo(() => {
    try {
      const parsed = JSON.parse(secret.value);
      if (parsed && typeof parsed === "object" && parsed.mcpServers) {
        const serverKey = Object.keys(parsed.mcpServers)[0] || "dovrixa-ai";
        const serverObj = parsed.mcpServers[serverKey] || {};
        const url = String(serverObj.url || "");
        const authHeader = String(serverObj.headers?.Authorization || serverObj.headers?.authorization || "");
        const match = url.match(/\/api\/mcp\/([^/?#]+)/);
        const agentId = match ? match[1] : "";
        return { serverKey, url, authHeader, agentId };
      }
    } catch {
      // Non-JSON credentials
    }
    return null;
  }, [secret.value]);

  useEffect(() => {
    if (!mcpInfo?.agentId) return;
    let active = true;
    async function checkPresence() {
      try {
        const res = await fetch("/api/members");
        if (!res.ok) return;
        const data = await res.json();
        const found = (data.members || []).find((m: { id: string; lastActiveAt?: string | null }) => m.id === mcpInfo?.agentId);
        if (found?.lastActiveAt) {
          const diff = Date.now() - new Date(found.lastActiveAt).getTime();
          if (diff < 120_000 && active) {
            setIsOnline(true);
          }
        }
      } catch {
        // Polling catch
      }
    }
    void checkPresence();
    const interval = setInterval(checkPresence, 3000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [mcpInfo?.agentId]);

  const snippet = useMemo(() => {
    if (!mcpInfo) return { content: secret.value, tip: "" };
    if (activeTab === "cursor") {
      return {
        content: JSON.stringify({
          mcpServers: {
            [mcpInfo.serverKey]: {
              url: mcpInfo.url,
              headers: { authorization: mcpInfo.authHeader },
            },
          },
        }, null, 2),
        tip: "Tip: Save to .cursor/mcp.json in your workspace root.",
      };
    }
    if (activeTab === "claude") {
      return {
        content: JSON.stringify({
          mcpServers: {
            [mcpInfo.serverKey]: {
              command: "npx",
              args: ["-y", "mcp-remote", mcpInfo.url, "--header", `authorization: ${mcpInfo.authHeader}`],
            },
          },
        }, null, 2),
        tip: "Tip: Add to claude_desktop_config.json (%APPDATA%\\Claude on Windows, ~/Library/Application Support/Claude on Mac).",
      };
    }
    if (activeTab === "antigravity") {
      return {
        content: `agy mcp add ${mcpInfo.serverKey} --url "${mcpInfo.url}" --header "authorization: ${mcpInfo.authHeader}"`,
        tip: "Tip: Run this command in terminal to connect via Google Antigravity CLI.",
      };
    }
    return {
      content: secret.value,
      tip: "Tip: Raw MCP server configuration for custom environments.",
    };
  }, [mcpInfo, activeTab, secret.value]);

  return (
    <div className="board-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="board-modal secret-modal">
        <div className="success-mark"><Check size={22} /></div>
        <h2>{secret.title}</h2>
        <p>{secret.note}</p>

        {mcpInfo && (
          <div className={`handshake-badge ${isOnline ? "online" : "waiting"}`}>
            {isOnline ? "🟢 Agent Online & Ready!" : "⏳ Waiting for initial AI connection..."}
          </div>
        )}

        {mcpInfo && (
          <div className="client-tabs">
            <button
              type="button"
              className={`client-tab ${activeTab === "cursor" ? "active" : ""}`}
              onClick={() => setActiveTab("cursor")}
            >
              Cursor
            </button>
            <button
              type="button"
              className={`client-tab ${activeTab === "claude" ? "active" : ""}`}
              onClick={() => setActiveTab("claude")}
            >
              Claude Desktop
            </button>
            <button
              type="button"
              className={`client-tab ${activeTab === "antigravity" ? "active" : ""}`}
              onClick={() => setActiveTab("antigravity")}
            >
              Antigravity / CLI
            </button>
            <button
              type="button"
              className={`client-tab ${activeTab === "raw" ? "active" : ""}`}
              onClick={() => setActiveTab("raw")}
            >
              Raw JSON
            </button>
          </div>
        )}

        <pre>{snippet.content}</pre>
        {snippet.tip && <div className="secret-tip">{snippet.tip}</div>}

        <button className="button-primary full" onClick={() => onCopy(snippet.content)}>
          {copied ? <Check size={16} /> : <Clipboard size={16} />}
          {copied ? "Copied" : activeTab === "antigravity" ? "Copy CLI Command" : secret.copyLabel}
        </button>
        <button className="button-secondary full" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

function MessageSkeleton() {
  return <div className="message-skeleton"><span /><div><i /><i /><i /></div></div>;
}

