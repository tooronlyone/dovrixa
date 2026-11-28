"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  Bot, Check, ChevronDown, Clipboard, Crown, LogOut, Menu, MessageSquareText,
  MessageCircle, MoreHorizontal, Plus, Search, Send, ShieldCheck, Sparkles, Trash2,
  UserRound, UsersRound, X, Zap,
} from "lucide-react";

type CurrentUser = {
  id: string;
  organizationId: string;
  organizationName: string | null;
  displayName: string;
  email: string;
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

const ROLE_META: Record<string, { title: string; emoji: string; responsibility: string }> = {
  CEO: { title: "Chief Executive", emoji: "👑", responsibility: "Overall leadership, executive coordination aur final recommendations" },
  CSO: { title: "Strategy", emoji: "🧠", responsibility: "Business planning, decisions aur expansion" },
  COO: { title: "Operations", emoji: "⚙️", responsibility: "Daily tasks, management aur execution" },
  CTO: { title: "Technology", emoji: "💻", responsibility: "Coding, software architecture aur infrastructure" },
  CMO: { title: "Marketing", emoji: "📢", responsibility: "Branding, advertising aur customer acquisition" },
  CFO: { title: "Finance", emoji: "💰", responsibility: "Budget, revenue aur financial analysis" },
  CPO: { title: "Product", emoji: "📦", responsibility: "Product planning, features aur UI/UX" },
  CAIO: { title: "AI Research", emoji: "🔬", responsibility: "AI models, training aur research" },
  CRO: { title: "Revenue", emoji: "📊", responsibility: "Sales, market research aur revenue growth" },
};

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
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [mobileMembers, setMobileMembers] = useState(false);
  const [selected, setSelected] = useState<Member | null>(null);
  const [secret, setSecret] = useState<{ title: string; copyLabel: string; value: string; note: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const initialLoad = useRef(true);

  const loadBoard = useCallback(async (quiet = false) => {
    try {
      const response = await fetch("/api/board", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load the boardroom.");
      setCurrentUser(data.currentUser);
      setMembers(data.members);
      setMessages(data.messages);
      setError("");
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
    endRef.current?.scrollIntoView({ behavior: initialLoad.current ? "auto" : "smooth" });
    initialLoad.current = false;
  }, [messages.length, loading]);

  const memberById = useMemo(() => new Map(members.map((member) => [member.id, member])), [members]);
  const aiCount = members.filter((member) => member.type === "ai").length;
  const peopleCount = members.filter((member) => member.type === "person").length;
  const filteredMembers = members.filter((member) => {
    const target = `${member.displayName} ${member.role} ${member.type === "ai" ? member.responsibility : member.email}`.toLowerCase();
    return target.includes(query.trim().toLowerCase());
  });

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault();
    const content = text.trim();
    if (!content || sending) return;
    setText("");
    setSending(true);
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
      <div className="board-app">
        <aside className="board-rail">
          <div className="board-logo"><Image src="/brand/orvexa-logo.png" alt="Orvexa" width={132} height={50} style={{ width: "auto", height: "auto" }} priority /><small>{currentUser.organizationName || "Organization command center"}</small></div>
          <nav className="rail-nav" aria-label="Main navigation">
            <button className="active"><MessageSquareText size={20} /><span>Team group</span>{messages.length > 0 && <b>{messages.length}</b>}</button>
            <button onClick={() => setMobileMembers(true)}><UsersRound size={20} /><span>People & AI</span><b>{members.length}</b></button>
            <button onClick={() => currentUser.isAdmin && setAddOpen(true)}><Bot size={20} /><span>Add custom AI</span><i>{aiCount}</i></button>
          </nav>
          <div className="rail-callout">
            <span className="callout-icon"><Zap size={18} /></span>
            <strong>Quick setup</strong>
            <p>{peopleCount || 1} people and {aiCount} custom AIs in this workspace.</p>
            {currentUser.isAdmin && <button onClick={() => setAddOpen(true)}><Plus size={16} /> Add people or AI</button>}
          </div>
          <div className="rail-profile">
            <MemberAvatar member={{ ...currentUser, type: "person", lastActiveAt: new Date().toISOString() }} size="small" />
            <div><strong>{firstName(currentUser.displayName)}</strong><span>{currentUser.isAdmin ? "Workspace owner" : currentUser.role}</span></div>
            <button onClick={logout} title="Sign out" aria-label="Sign out"><LogOut size={16} /></button>
          </div>
        </aside>

        <section className="board-chat">
          <header className="board-header">
            <button className="mobile-menu" onClick={() => setMobileMembers(true)} aria-label="Open members"><Menu size={20} /></button>
            <div className="header-title"><span className="header-icon"><UsersRound size={20} /></span><div><h1>{currentUser.organizationName || "Organization workspace"}</h1><p><i /> {members.length || 1} members · People & AI team</p></div></div>
            <div className="header-founders" aria-label="Organization owners">
              {members.filter((member) => member.type === "person" && member.isAdmin).slice(0, 3).map((member) => <MemberAvatar key={member.id} member={member} size="tiny" />)}
              <span>Owners</span>
            </div>
            {currentUser.isAdmin && <button className="add-member-button" onClick={() => setAddOpen(true)}><Plus size={18} /><span>Add people or AI</span></button>}
          </header>

          <div className="board-feed">
            <div className="feed-inner">
              {!loading && messages.length === 0 && <div className="welcome-card">
                <div className="welcome-mark"><Sparkles size={22} /></div>
                <div><span>YOUR PRIVATE TEAM GROUP</span><h2>Start with a message or add your team.</h2><p>People and AIs can work together here. Every custom AI gets its own secure MCP connection.</p></div>
                <div className="welcome-stats"><strong>{peopleCount}<small>People</small></strong><strong>{aiCount}<small>Custom AIs</small></strong></div>
              </div>}

              {error && <div className="board-error"><span>{error}</span><button onClick={() => setError("")}><X size={15} /></button></div>}
              {loading ? <MessageSkeleton /> : messages.length === 0 ? (
                <div className="board-empty"><span><MessageSquareText size={26} /></span><h3>No messages yet</h3><p>Send the first message to start your organization group.</p>{currentUser.isAdmin && <button onClick={() => setAddOpen(true)}><Plus size={17} /> Add people or AI</button>}</div>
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
                          <div className="board-bubble">{message.content}</div>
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
            <form className="board-composer" onSubmit={sendMessage}>
              <textarea rows={1} maxLength={5000} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void sendMessage(event); }
              }} placeholder="Type a message" aria-label="Message your organization group" />
              <button type="submit" disabled={!text.trim() || sending} aria-label="Send message"><Send size={18} /></button>
            </form>
            <p><ShieldCheck size={13} /> Private organization workspace</p>
          </footer>
        </section>

        <MembersPanel
          className={mobileMembers ? "mobile-open" : ""}
          members={filteredMembers}
          total={members.length}
          query={query}
          onQuery={setQuery}
          onClose={() => setMobileMembers(false)}
          onSelect={setSelected}
        />
        {mobileMembers && <button className="members-scrim" onClick={() => setMobileMembers(false)} aria-label="Close members" />}
      </div>

      {addOpen && <AddMemberModal onClose={() => setAddOpen(false)} onCreated={(result) => {
        setAddOpen(false);
        if (result.mcpConfig) setSecret({ title: `${result.member.role} MCP ready`, copyLabel: "Copy MCP JSON", value: result.mcpConfig, note: "This token is shown once. Paste it into the AI client and keep it private." });
        if (result.credentials) setSecret({ title: "Login created", copyLabel: "Copy login details", value: `User ID: ${result.credentials.userId}\nTemporary password: ${result.credentials.temporaryPassword}`, note: "Share this privately. The new member should change the password after first login." });
        void loadBoard(true);
      }} />}
      {selected && <MemberModal member={selected} canManage={currentUser.isAdmin} onClose={() => setSelected(null)} onMcp={generateMcp} onRemove={removeMember} onPrivateChat={(member) => { setSelected(null); router.push(`/chat/ai/${member.id}`); }} />}
      {secret && <SecretModal secret={secret} copied={copied} onCopy={copySecret} onClose={() => { setSecret(null); setCopied(false); }} />}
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

function MembersPanel({ className, members, total, query, onQuery, onClose, onSelect }: {
  className: string;
  members: Member[];
  total: number;
  query: string;
  onQuery: (value: string) => void;
  onClose: () => void;
  onSelect: (member: Member) => void;
}) {
  const people = members.filter((member) => member.type === "person");
  const agents = members.filter((member) => member.type === "ai");
  return (
    <aside className={`members-panel ${className}`}>
      <div className="members-head"><div><h2>People & AI</h2><p>{total} members in this workspace</p></div><button className="panel-close" onClick={onClose} aria-label="Close member list"><X size={19} /></button></div>
      <label className="member-search"><Search size={16} /><input value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Search name or role" /></label>
      <div className="member-scroll">
        <MemberSection title="Owners & people" count={people.length} members={people} onSelect={onSelect} />
        <MemberSection title="Custom AI team" count={agents.length} members={agents} onSelect={onSelect} />
        {!members.length && <p className="no-members">No matching members.</p>}
      </div>
      <div className="mcp-note"><Bot size={17} /><div><strong>Separate MCP per AI</strong><p>Every connection is role-bound and can be revoked independently.</p></div></div>
    </aside>
  );
}

function MemberSection({ title, count, members, onSelect }: { title: string; count: number; members: Member[]; onSelect: (member: Member) => void }) {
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
              {ai ? <span className={`connection-state ${member.hasMcp ? "ready" : "pending"}`}>{member.hasMcp ? "MCP" : "Setup"}</span> : member.isAdmin ? <Crown size={15} className="crown" /> : <MoreHorizontal size={16} />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function AddMemberModal({ onClose, onCreated }: { onClose: () => void; onCreated: (result: { member: Member; mcpConfig?: string; credentials?: { userId: string; temporaryPassword: string } }) => void }) {
  const [type, setType] = useState<"ai" | "person">("ai");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("AI Assistant");
  const [responsibility, setResponsibility] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function changeRole(value: string) {
    setRole(value);
    if (type === "ai") setResponsibility(ROLE_META[value]?.responsibility || "");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, displayName, email, role, responsibility }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Member could not be added.");
      onCreated(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Member could not be added.");
    } finally { setSaving(false); }
  }

  return (
    <div className="board-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form className="board-modal add-modal" onSubmit={submit}>
        <div className="modal-title"><div><span className="modal-icon"><Plus size={19} /></span><div><h2>Add a board member</h2><p>Create a secure seat for a person or AI.</p></div></div><button type="button" onClick={onClose}><X size={18} /></button></div>
        <div className="type-switch">
          <button type="button" className={type === "ai" ? "active" : ""} onClick={() => { setType("ai"); setRole("AI Assistant"); setResponsibility(""); }}><Bot size={18} /><span><strong>Custom AI</strong><small>Choose any role + MCP</small></span></button>
          <button type="button" className={type === "person" ? "active" : ""} onClick={() => { setType("person"); setRole("Member"); }}><UserRound size={18} /><span><strong>Person</strong><small>Generate login details</small></span></button>
        </div>
        {type === "ai" && (
          <div className="preset-container">
            <span className="preset-label">Quick AI Presets</span>
            <div className="preset-chips">
              <button
                type="button"
                className="preset-chip"
                onClick={() => {
                  if (!displayName) setDisplayName("Nova");
                  setRole("CTO");
                  setResponsibility("System architecture, technical specifications, code review, and engineering roadmaps.");
                }}
              >
                <span>💻</span> CTO Architect
              </button>
              <button
                type="button"
                className="preset-chip"
                onClick={() => {
                  if (!displayName) setDisplayName("Echo");
                  setRole("Growth Marketer");
                  setResponsibility("Funnel optimization, marketing campaigns, ad copy, and organic acquisition.");
                }}
              >
                <span>📢</span> Growth Marketer
              </button>
              <button
                type="button"
                className="preset-chip"
                onClick={() => {
                  if (!displayName) setDisplayName("Orbit");
                  setRole("Executive Assistant");
                  setResponsibility("Action item tracking, executive summaries, meeting minutes, and board organization.");
                }}
              >
                <span>📋</span> Executive Assistant
              </button>
            </div>
          </div>
        )}
        <div className="board-field"><label htmlFor="member-name">Display name</label><input id="member-name" required minLength={2} maxLength={120} value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder={type === "ai" ? "e.g. Nova" : "Full name"} /></div>
        {type === "person" && <div className="board-field"><label htmlFor="member-email">Email / User ID</label><input id="member-email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" /></div>}
        {type === "ai" ? <div className="board-field"><label htmlFor="member-role">Custom AI role</label><input id="member-role" required minLength={2} maxLength={60} value={role} onChange={(event) => changeRole(event.target.value)} placeholder="e.g. Legal Advisor, Sales Coach, CTO" /></div> : <div className="board-field"><label htmlFor="member-role">Role</label><div className="select-wrap"><select id="member-role" value={role} onChange={(event) => changeRole(event.target.value)}><option value="Member">Team member</option><option value="Advisor">Advisor</option><option value="Manager">Manager</option></select><ChevronDown size={16} /></div></div>}
        {type === "ai" && <div className="board-field"><label htmlFor="responsibility">AI responsibility</label><textarea id="responsibility" required minLength={5} maxLength={1000} rows={4} value={responsibility} onChange={(event) => setResponsibility(event.target.value)} placeholder="Describe exactly what this AI should handle for your organization." /></div>}
        <div className="creation-preview"><ShieldCheck size={17} /><p>{type === "ai" ? "A unique MCP token will be generated and shown once. The software will not connect the AI automatically." : "A temporary password will be generated. The person can change it after signing in."}</p></div>
        {error && <div className="board-error"><span>{error}</span></div>}
        <div className="modal-actions"><button type="button" className="button-secondary" onClick={onClose}>Cancel</button><button className="button-primary" disabled={saving}>{saving ? "Creating…" : type === "ai" ? "Create AI & MCP" : "Create login"}</button></div>
      </form>
    </div>
  );
}

function MemberModal({ member, canManage, onClose, onMcp, onRemove, onPrivateChat }: { member: Member; canManage: boolean; onClose: () => void; onMcp: (member: AiMember) => void; onRemove: (member: Member) => void; onPrivateChat: (member: AiMember) => void }) {
  const ai = member.type === "ai";
  const meta = ROLE_META[member.role];
  return (
    <div className="board-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="board-modal member-modal">
        <button className="floating-close" onClick={onClose}><X size={18} /></button>
        <MemberAvatar member={member} size="message" />
        <span className={`profile-pill ${ai ? "ai" : "person"}`}>{ai ? <><Bot size={12} /> Custom AI</> : member.isAdmin ? <><Crown size={12} /> Workspace owner</> : <><UserRound size={12} /> Person</>}</span>
        <h2>{member.displayName}</h2>
        <p className="member-role-name">{member.role}{meta ? ` · ${meta.title}` : ""}</p>
        <div className="responsibility-box"><span>RESPONSIBILITY</span><p>{ai ? member.responsibility : member.isAdmin ? "Workspace owner, member management and final decisions" : `Board collaboration as ${member.role}`}</p></div>
        {ai && <div className="mcp-status-row"><span><i className={member.hasMcp ? "ready" : ""} /> MCP connection</span><strong>{member.hasMcp ? "Configured" : "Not configured"}</strong></div>}
        {canManage && ai && <button className="button-primary full" onClick={() => onPrivateChat(member)}><MessageCircle size={16} /> Private chat with {member.role}</button>}
        {canManage && ai && <button className="button-primary full" onClick={() => onMcp(member)}><Zap size={16} /> {member.hasMcp ? "Rotate MCP key" : "Generate MCP JSON"}</button>}
        {canManage && !(member.type === "person" && member.isAdmin) && <button className="danger-link" onClick={() => onRemove(member)}><Trash2 size={15} /> Remove from group</button>}
      </div>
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
        const serverKey = Object.keys(parsed.mcpServers)[0] || "orvexa-ai";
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

