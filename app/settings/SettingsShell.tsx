"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, Bell, Camera, Check, ChevronRight, Copy, Crown, CreditCard,
  KeyRound, LogOut, Monitor, Moon, Palette, Radio, RefreshCw, ShieldCheck, Smartphone, Sparkles,
  Sun, Terminal, UserRound, UsersRound, Clock, AlertCircle, Coins, Eye, X, Zap,
} from "lucide-react";
import CameraCapture, { profilePhoto } from "@/app/chat/CameraCapture";
import TokenSettings from "./TokenSettings";
import PaymentModal, { type PaymentRequestRecord } from "./PaymentModal";
import {
  CUSTOM_AGENCY_EXTRA_AI_PRICE_PKR,
  CUSTOM_AGENCY_EXTRA_PEOPLE_PRICE_PKR,
  PLANS,
  PLAN_IDS,
  paymentLabel,
  planLimitLabel,
  resolveEffectivePlan,
  type PlanDefinition,
  type PlanId,
} from "@/lib/plans";

type SettingsUser = {
  id: string;
  organizationId: string;
  organizationName: string | null;
  organizationPlan: PlanId;
  organizationCustomAiLimit?: number | null;
  organizationCustomPeopleLimit?: number | null;
  displayName: string;
  email: string;
  dvaId?: string | null;
  phone: string | null;
  authProvider: string;
  avatarColor: string;
  avatarUrl: string | null;
  role: string;
  isAdmin: boolean;
  adminNotice?: string | null;
  adminNoticeReadAt?: Date | string | null;
};

type Section = "profile" | "security" | "preferences" | "bridge" | "tokens" | "plan";
type Appearance = "light" | "system" | "dark";

const sections: Array<{ id: Section; label: string; helper: string; icon: typeof UserRound }> = [
  { id: "profile", label: "Profile", helper: "Personal details and photo", icon: UserRound },
  { id: "security", label: "Security", helper: "Password and account access", icon: ShieldCheck },
  { id: "preferences", label: "Preferences", helper: "Appearance and notifications", icon: Palette },
  { id: "bridge", label: "Realtime Bridge", helper: "Zero-polling push for CLI & GUI", icon: Radio },
  { id: "tokens", label: "AI tokens", helper: "Limits per AI and extra tokens", icon: Coins },
  { id: "plan", label: "Plan & billing", helper: "Premium features and upgrade", icon: CreditCard },
];

function initials(name: string) {
  return name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
}

export default function SettingsShell({ initialUser }: { initialUser: SettingsUser }) {
  const router = useRouter();
  const [user, setUser] = useState(initialUser);
  const [section, setSection] = useState<Section>("profile");
  const [displayName, setDisplayName] = useState(user.displayName);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [appearance, setAppearance] = useState<Appearance>("light");
  const [emailUpdates, setEmailUpdates] = useState(true);
  const [activityAlerts, setActivityAlerts] = useState(true);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [activePaymentModalPlan, setActivePaymentModalPlan] = useState<PlanDefinition | null>(null);
  const [extraTokensM, setExtraTokensM] = useState<number | null>(null);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequestRecord[]>([]);
  const [subscriptionInfo, setSubscriptionInfo] = useState<{
    planId: PlanId;
    status: "active" | "expired" | "free";
    customAiLimit?: number | null;
    customPeopleLimit?: number | null;
    subscription: {
      id: string;
      planId: PlanId;
      status: string;
      billingPeriod: string;
      durationDays: number;
      startsAt: string;
      endsAt: string;
      remainingDays: number;
    } | null;
    downgradedAt: string | null;
  } | null>(null);
  const [billingUsage, setBillingUsage] = useState<{
    activePeople: number;
    activeAis: number;
    eligibleAis: number;
    blockedAis: Array<{ id: string; displayName: string; role: string }>;
    extraTokens?: { remaining: number };
    tokenUsage?: {
      fiveHourUsed: number;
      fiveHourLimit: number;
      fiveHourResetAt: string | null;
      weeklyUsed: number;
      weeklyLimit: number;
      weeklyResetAt: string | null;
    };
  } | null>(null);
  const [subscriptionHistory, setSubscriptionHistory] = useState<Array<{
    id: string;
    eventType: string;
    fromPlanId: string | null;
    toPlanId: string;
    startsAt: string | null;
    endsAt: string | null;
    note: string | null;
    createdAt: string;
  }>>([]);
  const [viewingPayment, setViewingPayment] = useState<PaymentRequestRecord | null>(null);
  const [bridgeInfo, setBridgeInfo] = useState<{
    bridgeToken: string;
    connectedBridges: number;
    agents: Array<{ id: string; displayName: string; role: string; mcpServer: string }>;
  } | null>(null);
  const [bridgeLoading, setBridgeLoading] = useState(false);
  const [bridgeCopied, setBridgeCopied] = useState(false);
  const [deviceSessions, setDeviceSessions] = useState<Array<{
    id: string;
    deviceType: string;
    browser: string;
    os: string;
    ipAddress: string;
    lastSeenAt: string;
    createdAt: string;
    expiresAt: string;
    isCurrent: boolean;
  }>>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [noticeDismissed, setNoticeDismissed] = useState(Boolean(initialUser.adminNoticeReadAt));
  const currentPlan = resolveEffectivePlan(
    subscriptionInfo?.planId ?? user.organizationPlan,
    {
      aiLimit: subscriptionInfo?.customAiLimit ?? user.organizationCustomAiLimit,
      peopleLimit: subscriptionInfo?.customPeopleLimit ?? user.organizationCustomPeopleLimit,
    }
  );

  useEffect(() => {
    let active = true;
    async function loadPaymentRequests() {
      try {
        const res = await fetch("/api/billing/payment-request", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (active) {
            setPaymentRequests(data.requests || []);
            if (data.subscription) {
              setSubscriptionInfo(data.subscription);
              setUser((prev) => ({
                ...prev,
                organizationPlan: data.subscription.planId || prev.organizationPlan,
              }));
            }
            if (data.usage) setBillingUsage(data.usage);
            if (data.history) setSubscriptionHistory(data.history);
          }
        }
      } catch {
        // Best-effort
      }
    }
    void loadPaymentRequests();
    return () => { active = false; };
  }, []);

  async function loadDeviceSessions() {
    setSessionsLoading(true);
    try {
      const res = await fetch("/api/profile/sessions", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setDeviceSessions(data.sessions || []);
      }
    } catch {
      // Best-effort
    } finally {
      setSessionsLoading(false);
    }
  }

  useEffect(() => {
    if (section !== "security") return;
    let active = true;
    async function fetchSessions() {
      try {
        const res = await fetch("/api/profile/sessions", { cache: "no-store" });
        if (res.ok && active) {
          const data = await res.json();
          setDeviceSessions(data.sessions || []);
        }
      } catch {
        // Best-effort
      }
    }
    void fetchSessions();
    return () => { active = false; };
  }, [section]);

  async function revokeDeviceSession(payload: { sessionId?: string; revokeOthers?: boolean }) {
    setError("");
    setSuccess("");
    setRevokingSessionId(payload.sessionId ?? "others");
    try {
      const res = await fetch("/api/profile/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to revoke session.");
      if (data.signedOutCurrent) {
        router.push("/login");
        router.refresh();
        return;
      }
      setSuccess(payload.revokeOthers ? `Signed out ${data.revokedCount ?? 0} other device(s).` : "Device session revoked.");
      await loadDeviceSessions();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to revoke session.");
    } finally {
      setRevokingSessionId(null);
    }
  }

  async function loadBridgeInfo() {
    setBridgeLoading(true);
    try {
      const res = await fetch("/api/bridge/info", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setBridgeInfo(data);
      }
    } catch {
      // Best-effort
    } finally {
      setBridgeLoading(false);
    }
  }

  useEffect(() => {
    if (section !== "bridge") return;
    // Defer so loading state is not set synchronously inside the effect body
    const timer = window.setTimeout(() => void loadBridgeInfo(), 0);
    return () => window.clearTimeout(timer);
  }, [section]);

  async function sendBridgeTestPing() {
    setError(""); setSuccess("");
    setBridgeLoading(true);
    try {
      const res = await fetch("/api/bridge/test-ping", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Test ping failed.");
      setSuccess(`Test wakeup sent to ${data.targetAgent.displayName} (${data.targetAgent.role}).`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Test ping failed.");
    } finally {
      setBridgeLoading(false);
    }
  }

  // Open a tab when linked directly (e.g. /settings?tab=plan)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab !== "plan" && tab !== "tokens") return;
    const timer = window.setTimeout(() => setSection(tab), 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const restore = window.setTimeout(() => {
      try {
        const saved = JSON.parse(localStorage.getItem("dovrixa-preferences") || localStorage.getItem("orvexa-preferences") || "null");
        if (saved?.appearance === "light" || saved?.appearance === "system" || saved?.appearance === "dark") setAppearance(saved.appearance);
        if (typeof saved?.emailUpdates === "boolean") setEmailUpdates(saved.emailUpdates);
        if (typeof saved?.activityAlerts === "boolean") setActivityAlerts(saved.activityAlerts);
      } catch { /* Keep safe defaults when old preferences are invalid. */ }
    }, 0);
    return () => window.clearTimeout(restore);
  }, []);

  async function choosePhoto(file: File) {
    setError("");
    setSuccess("");
    try {
      setSaving(true);
      const dataUrl = await profilePhoto(file);
      setAvatarUrl(dataUrl);

      // Auto-save photo immediately
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName, avatarUrl: dataUrl, currentPassword: "", newPassword: "" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Profile photo could not be saved.");
      setUser((value) => ({ ...value, avatarUrl: dataUrl }));
      setSuccess("Profile photo updated and saved successfully!");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Photo could not be prepared.");
    } finally {
      setSaving(false);
    }
  }

  async function removePhoto() {
    setError("");
    setSuccess("");
    try {
      setSaving(true);
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName, avatarUrl: null, currentPassword: "", newPassword: "" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to remove photo.");
      setAvatarUrl(null);
      setUser((value) => ({ ...value, avatarUrl: null }));
      setSuccess("Profile photo removed.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to remove photo.");
    } finally {
      setSaving(false);
    }
  }

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setError(""); setSuccess(""); setSaving(true);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName, avatarUrl, currentPassword: "", newPassword: "" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Profile could not be updated.");
      const savedName = displayName.trim();
      setDisplayName(savedName);
      setUser((value) => ({ ...value, displayName: savedName, avatarUrl }));
      setSuccess("Profile updated successfully.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Profile could not be updated."); }
    finally { setSaving(false); }
  }

  async function savePassword(event: React.FormEvent) {
    event.preventDefault();
    setError(""); setSuccess("");
    if (!newPassword) return setError("Enter a new password first.");
    if (newPassword !== confirmPassword) return setError("New passwords do not match.");
    setSaving(true);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: user.displayName, avatarUrl: user.avatarUrl, currentPassword, newPassword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Password could not be changed.");
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
      setSuccess("Password changed successfully.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Password could not be changed."); }
    finally { setSaving(false); }
  }

  function savePreferences(event: React.FormEvent) {
    event.preventDefault();
    localStorage.setItem("dovrixa-preferences", JSON.stringify({ appearance, emailUpdates, activityAlerts }));
    setError(""); setSuccess("Preferences saved on this device.");
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login"); router.refresh();
  }

  async function deleteAccount(event: React.FormEvent) {
    event.preventDefault();
    setError(""); setSuccess("");
    const impact = user.isAdmin
      ? "This permanently deletes your organization, every member, AI, message, and MCP connection. This cannot be undone."
      : "This permanently deletes your account and messages. This cannot be undone.";
    if (!window.confirm(impact)) return;
    setDeleting(true);
    try {
      const response = await fetch("/api/profile", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: deleteConfirmation, currentPassword: deletePassword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Account could not be deleted.");
      router.push("/login"); router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Account could not be deleted.");
      setDeleting(false);
    }
  }

  return (
    <main className={`settings-page settings-theme-${appearance}`}>
      <header className="settings-topbar">
        <button type="button" className="settings-back" onClick={() => router.push("/chat")}><ArrowLeft size={18} /> Back to workspace</button>
        <Image src="/brand/dovrixa-logo.svg" alt="Dovrixa" width={140} height={42} unoptimized priority />
        <div className="settings-plan-pill"><Sparkles size={14} /> {currentPlan.name} plan</div>
      </header>

      <div className="settings-layout">
        <aside className="settings-sidebar">
          <div className="settings-user-card">
            <span className="settings-avatar">{avatarUrl ? <Image src={avatarUrl} alt="Profile" width={56} height={56} unoptimized /> : initials(user.displayName)}</span>
            <div><strong>{user.displayName}</strong><span>{user.email}</span></div>
          </div>
          <nav className="settings-nav" aria-label="Settings sections">
            {sections.map((item) => {
              const Icon = item.icon;
              return <button type="button" className={section === item.id ? "active" : ""} onClick={() => { setSection(item.id); setError(""); setSuccess(""); }} key={item.id}><span><Icon size={18} /></span><div><strong>{item.label}</strong><small>{item.helper}</small></div><ChevronRight size={16} /></button>;
            })}
          </nav>
          <button type="button" className="settings-signout" onClick={logout}><LogOut size={17} /> Sign out</button>
        </aside>

        <section className="settings-content">
          {user.adminNotice && !noticeDismissed && (
            <div
              role="alert"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                padding: "14px 16px",
                borderRadius: "12px",
                background: "#fffbeb",
                border: "1px solid #fde68a",
                color: "#92400e",
                marginBottom: "18px",
                fontSize: "13px",
              }}
            >
              <div>
                <strong>Official Notice from Dovrixa Admin:</strong> {user.adminNotice}
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={async () => {
                  setNoticeDismissed(true);
                  await fetch("/api/profile/notice", { method: "POST" }).catch(() => {});
                }}
                style={{ fontSize: "12px", flexShrink: 0 }}
              >
                Dismiss
              </button>
            </div>
          )}
          {section === "profile" && <form onSubmit={saveProfile}>
            <SettingsHeading eyebrow="YOUR ACCOUNT" title="Profile" description="Manage the information people see across your Dovrixa workspace." />
            <div className="settings-card profile-card">
              <div className="profile-photo-row">
                <span className="settings-avatar large">{avatarUrl ? <Image src={avatarUrl} alt="Profile" width={80} height={80} unoptimized /> : initials(displayName || user.displayName)}</span>
                <div><h3>Profile photo</h3><p>JPG, PNG or WebP. Your image is cropped to a square.</p><div className="settings-inline-actions"><label className="settings-button primary"><Camera size={15} /> Upload photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.target.files?.[0]; if (file) void choosePhoto(file); }} /></label><button type="button" className="settings-button" onClick={() => setCameraOpen(true)}>Take photo</button>{avatarUrl && <button type="button" className="settings-text-button" onClick={removePhoto}>Remove</button>}</div></div>
              </div>
              <div className="settings-divider" />
              <div className="settings-grid">
                <label className="settings-field"><span>Display name</span><input required minLength={2} maxLength={120} value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>
                <label className="settings-field"><span>User ID (Unique & Non-editable)</span><input value={user.dvaId || "Assigned by system"} disabled title="System generated unique ID" className="font-mono" /></label>
                <label className="settings-field"><span>Email address</span><input value={user.email} disabled /></label>
                <label className="settings-field"><span>Phone number</span><input value={user.phone || "Not added"} disabled /></label>
                <label className="settings-field"><span>Workspace role</span><input value={user.isAdmin ? "Workspace owner" : user.role} disabled /></label>
              </div>
            </div>
            <SettingsFeedback error={error} success={success} />
            <div className="settings-form-actions"><button className="settings-save" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button></div>
          </form>}

          {section === "security" && <div>
            <form onSubmit={savePassword}>
              <SettingsHeading eyebrow="ACCOUNT SECURITY" title="Password & access" description="Use a strong password that you do not reuse on other websites." />
              <div className="settings-card">
                <div className="settings-card-title"><span><KeyRound size={20} /></span><div><h3>Change password</h3><p>Your current password is required to protect your account.</p></div></div>
                <div className="settings-grid one-column">
                  <label className="settings-field"><span>Current password</span><input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></label>
                  <div className="settings-grid">
                    <label className="settings-field"><span>New password</span><input type="password" autoComplete="new-password" minLength={8} maxLength={72} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="At least 8 characters" required /></label>
                    <label className="settings-field"><span>Confirm new password</span><input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></label>
                  </div>
                </div>
              </div>
              <div className="settings-form-actions"><button className="settings-save" disabled={saving}>{saving ? "Updating…" : "Update password"}</button></div>
            </form>
            <SettingsFeedback error={error} success={success} />

            <div className="settings-card" style={{ marginTop: "20px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", marginBottom: "14px", flexWrap: "wrap" }}>
                <div className="settings-card-title" style={{ marginBottom: 0 }}>
                  <span><Monitor size={20} /></span>
                  <div>
                    <h3>Active Devices &amp; Sessions</h3>
                    <p>See every device currently logged into your account and revoke access anytime.</p>
                  </div>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void loadDeviceSessions()}
                    disabled={sessionsLoading}
                    style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px" }}
                  >
                    <RefreshCw size={13} /> Refresh
                  </button>
                  {deviceSessions.length > 1 && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => void revokeDeviceSession({ revokeOthers: true })}
                      disabled={revokingSessionId !== null}
                      style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#b91c1c", borderColor: "#fecaca" }}
                    >
                      <LogOut size={13} /> Sign out all other devices
                    </button>
                  )}
                </div>
              </div>

              {deviceSessions.length === 0 ? (
                <p style={{ fontSize: "13px", color: "#64748b", margin: 0 }}>
                  {sessionsLoading ? "Loading active sessions…" : "No active sessions found."}
                </p>
              ) : (
                <div style={{ display: "grid", gap: "10px" }}>
                  {deviceSessions.map((sess) => (
                    <div
                      key={sess.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "12px",
                        padding: "12px 14px",
                        borderRadius: "12px",
                        border: sess.isCurrent ? "1px solid #c7d2fe" : "1px solid #e2e8f0",
                        background: sess.isCurrent ? "#eef2ff" : "#f8fafc",
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                        <span style={{ color: sess.isCurrent ? "#4f46e5" : "#475569" }}>
                          {sess.deviceType === "mobile" || sess.deviceType === "tablet" ? <Smartphone size={18} /> : <Monitor size={18} />}
                        </span>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "14px", fontWeight: 600 }}>
                            <span>{sess.browser} on {sess.os}</span>
                            {sess.isCurrent && (
                              <span style={{ fontSize: "11px", fontWeight: 700, padding: "2px 8px", borderRadius: "999px", background: "#4f46e5", color: "#ffffff" }}>
                                This device
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: "12px", color: "#64748b", marginTop: "2px" }}>
                            IP: <code className="font-mono">{sess.ipAddress}</code> · Last active: {new Date(sess.lastSeenAt).toLocaleString()} · Signed in: {new Date(sess.createdAt).toLocaleDateString()}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={revokingSessionId !== null}
                        onClick={() => void revokeDeviceSession({ sessionId: sess.id })}
                        style={{ fontSize: "12px", color: "#b91c1c", borderColor: "#fecaca" }}
                      >
                        {revokingSessionId === sess.id ? "Revoking…" : sess.isCurrent ? "Sign out" : "Revoke"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <form className="danger-zone" onSubmit={deleteAccount}>
              <div className="danger-zone-heading"><div><span>DANGER ZONE</span><h2>Delete {user.isAdmin ? "workspace and account" : "account"}</h2><p>{user.isAdmin ? "As the workspace owner, deleting your account also permanently removes every person, AI, message, and MCP connection in this organization." : "Permanently remove your account and its associated data from this workspace."}</p></div></div>
              <div className="danger-confirm-grid">
                <label className="settings-field"><span>Type your email to confirm</span><input type="email" value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} placeholder={user.email} required /></label>
                {user.authProvider === "password" && <label className="settings-field"><span>Current password</span><input type="password" autoComplete="current-password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} required /></label>}
              </div>
              <button className="delete-account-button" disabled={deleting || deleteConfirmation.trim().toLowerCase() !== user.email.toLowerCase()}>{deleting ? "Deleting permanently…" : user.isAdmin ? "Delete workspace and account" : "Delete my account"}</button>
            </form>
          </div>}

          {section === "preferences" && <form onSubmit={savePreferences}>
            <SettingsHeading eyebrow="PERSONALIZE DOVRIXA" title="Preferences" description="Choose how this workspace looks and which updates you want to receive." />
            <div className="settings-card">
              <div className="settings-card-title"><span><Palette size={20} /></span><div><h3>Appearance</h3><p>This setting currently applies to your settings page.</p></div></div>
              <div className="appearance-options">
                {([{"id":"light","label":"Light","icon":Sun},{"id":"system","label":"System","icon":Monitor},{"id":"dark","label":"Dark","icon":Moon}] as const).map((option) => { const Icon = option.icon; return <button type="button" className={appearance === option.id ? "active" : ""} onClick={() => setAppearance(option.id)} key={option.id}><span><Icon size={20} /></span><strong>{option.label}</strong>{appearance === option.id && <Check size={16} />}</button>; })}
              </div>
              <div className="settings-divider" />
              <div className="settings-card-title"><span><Bell size={20} /></span><div><h3>Notifications</h3><p>Control product and workspace activity updates.</p></div></div>
              <PreferenceToggle title="Product updates" description="Receive occasional emails about new Dovrixa features." checked={emailUpdates} onChange={setEmailUpdates} />
              <PreferenceToggle title="Workspace activity" description="Show alerts for important People & AI activity." checked={activityAlerts} onChange={setActivityAlerts} />
            </div>
            <SettingsFeedback error={error} success={success} />
            <div className="settings-form-actions"><button className="settings-save">Save preferences</button></div>
          </form>}

          {section === "tokens" && <div>
            <SettingsHeading eyebrow="AI TOKENS" title="Share and add tokens" description="Decide how much each AI can use, and buy more when you need it." />
            <SettingsFeedback error={error} success={success} />
            <TokenSettings
              onChoosePlan={() => setSection("plan")}
              onBuy={(millions) => { setSuccess(""); setExtraTokensM(millions); setActivePaymentModalPlan(currentPlan); }}
            />
          </div>}

          {section === "plan" && <div>
            <SettingsHeading eyebrow="PLANS & BILLING" title="Upgrade your workspace" description="Unlock more capacity and advanced controls as your People & AI team grows." />
            
            {/* Active Plan Banner */}
            <div className="current-plan-banner">
              <div>
                <span>Current plan</span>
                <h3>{currentPlan.name}</h3>
                <p>{planLimitLabel(currentPlan.aiLimit)} AI members · {planLimitLabel(currentPlan.peopleLimit)} people{currentPlan.customAiProfiles ? " · Fully custom AI profiles" : " · Dovrixa-managed AI profiles"}</p>
                {subscriptionInfo?.subscription && (
                  <p style={{ marginTop: "6px", fontSize: "12px", color: "#475569" }}>
                    Start: <strong>{new Date(subscriptionInfo.subscription.startsAt).toLocaleDateString()}</strong> · Expiry: <strong>{new Date(subscriptionInfo.subscription.endsAt).toLocaleDateString()}</strong> · Remaining: <strong>{subscriptionInfo.subscription.remainingDays} day{subscriptionInfo.subscription.remainingDays === 1 ? "" : "s"}</strong>
                  </p>
                )}
                {billingUsage && (
                  <p style={{ marginTop: "4px", fontSize: "12px", color: "#475569" }}>
                    Usage: <strong>{billingUsage.activePeople} / {planLimitLabel(currentPlan.peopleLimit)}</strong> people · <strong>{billingUsage.eligibleAis} / {planLimitLabel(currentPlan.aiLimit)}</strong> active AIs
                    {billingUsage.blockedAis.length > 0 && ` (${billingUsage.blockedAis.length} paused due to Free plan limit)`}
                  </p>
                )}
                {billingUsage?.tokenUsage && (() => {
                  const tu = billingUsage.tokenUsage;
                  const pct5h = Math.min(100, Math.round((tu.fiveHourUsed / Math.max(1, tu.fiveHourLimit)) * 100));
                  const pctWk = Math.min(100, Math.round((tu.weeklyUsed / Math.max(1, tu.weeklyLimit)) * 100));
                  return (
                    <div style={{ marginTop: "10px", display: "grid", gap: "8px", maxWidth: "460px" }}>
                      <div>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11.5px", color: "#334155", marginBottom: "3px" }}>
                          <span><strong>5-Hour AI Tokens</strong> (1 word = 1 token)</span>
                          <span><strong>{tu.fiveHourUsed.toLocaleString()}</strong> / {tu.fiveHourLimit.toLocaleString()} ({pct5h}%)</span>
                        </div>
                        <div style={{ height: "6px", borderRadius: "999px", background: "#e2e8f0", overflow: "hidden" }}>
                          <div style={{ width: `${pct5h}%`, height: "100%", background: pct5h >= 90 ? "#dc2626" : "#4f46e5", transition: "width 0.2s" }} />
                        </div>
                      </div>
                      <div>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11.5px", color: "#334155", marginBottom: "3px" }}>
                          <span><strong>Weekly AI Tokens</strong></span>
                          <span><strong>{tu.weeklyUsed.toLocaleString()}</strong> / {tu.weeklyLimit.toLocaleString()} ({pctWk}%)</span>
                        </div>
                        <div style={{ height: "6px", borderRadius: "999px", background: "#e2e8f0", overflow: "hidden" }}>
                          <div style={{ width: `${pctWk}%`, height: "100%", background: pctWk >= 90 ? "#dc2626" : "#0ea5e9", transition: "width 0.2s" }} />
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
              <span className="current-badge" style={subscriptionInfo?.status === "expired" ? { background: "#fee2e2", color: "#991b1b" } : undefined}>
                {subscriptionInfo?.status === "expired" ? <><AlertCircle size={14} /> Expired (Free)</> : <><Check size={14} /> Active</>}
              </span>
            </div>

            {subscriptionInfo?.status === "expired" && (
              <div style={{ padding: "14px 16px", borderRadius: "12px", background: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b", marginBottom: "16px", fontSize: "13px", lineHeight: 1.5 }}>
                <strong>Your paid subscription expired{subscriptionInfo.subscription?.endsAt ? ` on ${new Date(subscriptionInfo.subscription.endsAt).toLocaleDateString()}` : ""}.</strong>{" "}
                Your workspace automatically moved to the Free plan (3 AIs, 1 human, 25 messages per AI conversation).
                {billingUsage && billingUsage.blockedAis.length > 0 && (
                  <span> Restricted AIs ({billingUsage.blockedAis.map((a) => `${a.displayName} (${a.role})`).join(", ")}) and their MCP keys are preserved and will restore automatically upon renewal via Meezan Bank.</span>
                )}
              </div>
            )}

            {/* Payment Requests & Submissions Alert */}
            {paymentRequests.length > 0 && (
              <div className="payment-history-card">
                <div className="payment-history-head">
                  <h4><CreditCard size={18} /> Payment & Upgrade Submissions</h4>
                </div>
                <div className="payment-requests-list">
                  {paymentRequests.map((req) => (
                    <div key={req.id} className={`payment-request-item status-${req.status}`}>
                      <div className="payment-request-main">
                        <span className="payment-plan-badge">{paymentLabel(req.planId, req.extraTokens)}</span>
                        <div>
                          <strong>PKR {req.amountPkr?.toLocaleString()}</strong>
                          <span className="txid-label">TxID: <code className="font-mono">{req.transactionId}</code></span>
                        </div>
                      </div>
                      <div className="payment-request-meta">
                        <span className={`status-pill ${req.status}`}>
                          {req.status === "pending" && <><Clock size={13} /> Pending Admin Approval</>}
                          {req.status === "approved" && <><Check size={13} /> Approved</>}
                          {req.status === "rejected" && <><AlertCircle size={13} /> Rejected</>}
                        </span>
                        <button
                          type="button"
                          className="view-slip-btn"
                          onClick={() => setViewingPayment(req)}
                          title="View your submitted receipt"
                        >
                          <Eye size={13} /> View Slip
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="plan-grid">
              {PLAN_IDS.map((planId) => {
                const plan = PLANS[planId];
                const isCurrent = plan.id === currentPlan.id;
                const premium = plan.id !== "free";
                return <article className={`plan-card ${premium ? "premium" : ""} ${plan.id === "agency" ? "recommended" : ""} ${isCurrent ? "current" : ""}`} key={plan.id}>
                  {premium && <div className="premium-glow" />}
                  <div className="plan-card-head"><div className="plan-icon">{plan.customAiProfiles ? <Sparkles size={21} /> : plan.id === "agency" ? <Crown size={21} /> : <UsersRound size={21} />}</div><div className="plan-badges">{plan.id === "agency" && <span className="popular-badge">MOST POPULAR</span>}{isCurrent && <span className="mini-current">CURRENT</span>}</div></div>
                  <span>{plan.name.toUpperCase()}</span>
                  <h3>
                    {plan.id === "custom_agency"
                      ? <>From PKR {plan.pricePkr.toLocaleString()}<small>/month</small></>
                      : plan.pricePkr
                        ? <>PKR {plan.pricePkr.toLocaleString()}<small>/month</small></>
                        : "Free forever"}
                  </h3>
                  <p>
                    {plan.id === "custom_agency"
                      ? `PKR 1,599 base (25 AIs + 10 humans) + PKR ${CUSTOM_AGENCY_EXTRA_PEOPLE_PRICE_PKR}/extra human + PKR ${CUSTOM_AGENCY_EXTRA_AI_PRICE_PKR}/extra AI.`
                      : `${planLimitLabel(plan.aiLimit)} AI members and ${planLimitLabel(plan.peopleLimit)} people.`}
                  </p>
                  <ul>
                    <li><Check size={15} /> {plan.id === "custom_agency" ? `${plan.aiLimit}+ AI members (PKR ${CUSTOM_AGENCY_EXTRA_AI_PRICE_PKR}/extra AI)` : `${planLimitLabel(plan.aiLimit)} AI members`}</li>
                    <li><Check size={15} /> {plan.id === "custom_agency" ? `${plan.peopleLimit}+ people total (PKR ${CUSTOM_AGENCY_EXTRA_PEOPLE_PRICE_PKR}/extra human)` : `${planLimitLabel(plan.peopleLimit)} people total`}</li>
                    <li><Check size={15} /> {plan.customAiProfiles ? "Custom AI name, role & description" : `Choose from ${plan.presetLimit} managed AI roles`}</li>
                    <li><Check size={15} /> {(plan.fiveHourTokenLimit >= 1_000_000 ? `${(plan.fiveHourTokenLimit / 1_000_000).toFixed(1).replace(/\.0$/, "")}M` : `${Math.round(plan.fiveHourTokenLimit / 1000)}K`)}{plan.id === "custom_agency" ? "+" : ""} tokens / 5 hrs · {(plan.weeklyTokenLimit >= 1_000_000 ? `${(plan.weeklyTokenLimit / 1_000_000).toFixed(1).replace(/\.0$/, "")}M` : `${Math.round(plan.weeklyTokenLimit / 1000)}K`)}{plan.id === "custom_agency" ? "+" : ""} / week</li>
                    <li><Check size={15} /> Secure MCP per AI</li>
                  </ul>
                  <button
                    type="button"
                    disabled={plan.id === "free" && isCurrent}
                    onClick={() => {
                      if (plan.id === "free") return;
                      setExtraTokensM(null);
                      setActivePaymentModalPlan(plan);
                    }}
                  >
                    {plan.id === "free"
                      ? (isCurrent ? "Current plan" : "Free tier")
                      : (isCurrent ? <><RefreshCw size={15} /> Renew {plan.name}</> : <><Sparkles size={16} /> Choose {plan.name}</>)}
                  </button>
                </article>;
              })}
            </div>

            {subscriptionHistory.length > 0 && (
              <div className="payment-history-card" style={{ marginTop: "20px" }}>
                <div className="payment-history-head">
                  <h4><Clock size={18} /> Subscription History</h4>
                </div>
                <div className="payment-requests-list">
                  {subscriptionHistory.map((ev) => (
                    <div key={ev.id} className="payment-request-item">
                      <div className="payment-request-main">
                        <span className="payment-plan-badge">{ev.toPlanId.toUpperCase()}</span>
                        <div>
                          <strong>{ev.eventType.replace(/_/g, " ").toUpperCase()}</strong>
                          <span className="txid-label">
                            {ev.fromPlanId ? `${ev.fromPlanId.toUpperCase()} → ${ev.toPlanId.toUpperCase()}` : ev.toPlanId.toUpperCase()}
                            {ev.endsAt ? ` · Ends ${new Date(ev.endsAt).toLocaleDateString()}` : ""}
                          </span>
                        </div>
                      </div>
                      <div className="payment-request-meta">
                        <span style={{ fontSize: "12px", color: "#64748b" }}>{new Date(ev.createdAt).toLocaleDateString()}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>}

          {section === "bridge" && (() => {
            const origin = typeof window !== "undefined" ? window.location.origin : "https://dovrixa.d-hag.com";
            const token = bridgeInfo?.bridgeToken ?? "";
            const deepLink = token
              ? `dovrixa://connect?url=${encodeURIComponent(origin)}&token=${encodeURIComponent(token)}`
              : "#";

            return (
              <div className="settings-card">
                <SettingsHeading
                  eyebrow="Realtime Push"
                  title="Dovrixa Desktop Bridge App"
                  description="Lightweight system-tray app that receives instant WebSocket pushes for background CLI AIs and auto-repairs & verifies your local MCP configs."
                />
                <SettingsFeedback error={error} success={success} />

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", padding: "14px 16px", borderRadius: "14px", border: "1px solid #e2e8f0", background: "#f8fafc", marginBottom: "18px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ width: "10px", height: "10px", borderRadius: "999px", background: (bridgeInfo?.connectedBridges ?? 0) > 0 ? "#16a34a" : "#94a3b8", display: "inline-block" }} />
                    <div>
                      <strong style={{ display: "block", fontSize: "14px" }}>
                        {(bridgeInfo?.connectedBridges ?? 0) > 0
                          ? `${bridgeInfo?.connectedBridges} Desktop Bridge Connected`
                          : "No Desktop Bridge Connected"}
                      </strong>
                      <span style={{ fontSize: "12px", color: "#64748b" }}>
                        {bridgeInfo?.agents?.length ?? 0} active AI agents ready for targeted wakeup
                      </span>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button type="button" className="btn-secondary" onClick={() => void loadBridgeInfo()} disabled={bridgeLoading} style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <RefreshCw size={14} /> Refresh
                    </button>
                    <button type="button" className="btn-primary" onClick={() => void sendBridgeTestPing()} disabled={bridgeLoading || (bridgeInfo?.connectedBridges ?? 0) === 0} style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <Zap size={14} /> Test Wakeup
                    </button>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "18px" }}>
                  <div style={{ padding: "14px", borderRadius: "14px", border: "1px solid #e2e8f0", background: "#ffffff" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, marginBottom: "4px" }}>
                      <Terminal size={16} /> Background CLI AIs
                    </div>
                    <p style={{ fontSize: "12px", color: "#475569", margin: 0 }}>
                      Auto-detects Antigravity (agy), Claude Code, Gemini CLI, Codex, Cursor Agent, Copilot, OpenCode, Aider, Qwen, and Goose and runs them silently with 0% focus steal.
                    </p>
                  </div>

                  <div style={{ padding: "14px", borderRadius: "14px", border: "1px solid #e2e8f0", background: "#ffffff" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, marginBottom: "4px" }}>
                      <Monitor size={16} /> MCP Auto-Repair &amp; OS Alerts
                    </div>
                    <p style={{ fontSize: "12px", color: "#475569", margin: 0 }}>
                      Checks, repairs, and verifies MCP configs for Antigravity, Claude Desktop, Cursor, Windsurf, Claude Code, Gemini CLI, and Qwen CLI (GUI AIs poll every 1–2 min).
                    </p>
                  </div>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginBottom: "16px" }}>
                  <a
                    href={deepLink}
                    className="btn-primary"
                    style={{ display: "inline-flex", alignItems: "center", gap: "6px", textDecoration: "none", pointerEvents: token ? "auto" : "none", opacity: token ? 1 : 0.6 }}
                  >
                    <Zap size={14} /> Connect Desktop App (1-Click)
                  </a>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={!token}
                    onClick={() => {
                      if (!token) return;
                      void navigator.clipboard.writeText(token);
                      setBridgeCopied(true);
                      setTimeout(() => setBridgeCopied(false), 2000);
                    }}
                    style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                  >
                    {bridgeCopied ? <Check size={14} /> : <Copy size={14} />}
                    {bridgeCopied ? "Token Copied!" : "Copy Bridge Token"}
                  </button>
                </div>

                <div style={{ padding: "12px 14px", borderRadius: "12px", background: "#0f172a", color: "#e2e8f0", fontSize: "12px" }}>
                  <div style={{ fontWeight: 600, marginBottom: "4px" }}>Bridge Token (paste in Dovrixa Desktop Bridge if 1-Click link is not registered yet)</div>
                  <div style={{ fontFamily: "monospace", wordBreak: "break-all", color: "#94a3b8" }}>
                    {token || "<loading-token>"}
                  </div>
                </div>
              </div>
            );
          })()}
        </section>
      </div>
      {cameraOpen && <CameraCapture onClose={() => setCameraOpen(false)} onCapture={(file) => void choosePhoto(file)} />}

      {activePaymentModalPlan && (
        <PaymentModal
          plan={activePaymentModalPlan}
          extraTokensM={extraTokensM}
          extraTokensLeft={billingUsage?.extraTokens?.remaining ?? 0}
          currentSubscription={subscriptionInfo?.subscription ?? null}
          onClose={() => setActivePaymentModalPlan(null)}
          onSuccess={(newReq) => {
            setActivePaymentModalPlan(null);
            setPaymentRequests((prev) => [newReq, ...prev]);
            setSuccess(newReq.extraTokens
              ? "Payment submitted. Your extra tokens will be added once the payment is verified (usually 2–3 business days)."
              : `Payment submitted for ${paymentLabel(newReq.planId)}! Your workspace will be upgraded once verified by admin.`);
          }}
        />
      )}

      {viewingPayment && (
        <div className="slip-modal-backdrop" onClick={() => setViewingPayment(null)}>
          <div className="slip-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="slip-modal-head">
              <h3>Payment Receipt / Slip</h3>
              <button type="button" onClick={() => setViewingPayment(null)} aria-label="Close">
                <X size={20} />
              </button>
            </div>
            <div className="slip-modal-image-wrap">
              {viewingPayment.slipUrl.startsWith("data:image/") ? (
                <img src={viewingPayment.slipUrl} alt="Payment Receipt" />
              ) : viewingPayment.slipUrl.startsWith("data:application/pdf") ? (
                <div style={{ padding: "32px", textAlign: "center" }}>
                  <p style={{ marginBottom: "14px", fontWeight: 600 }}>PDF Payment Receipt</p>
                  <a href={viewingPayment.slipUrl} download="payment-receipt.pdf" className="btn-primary" style={{ textDecoration: "none", display: "inline-block" }}>
                    Download PDF Slip
                  </a>
                </div>
              ) : (
                <p style={{ padding: "24px", color: "#64748b" }}>No slip image is attached to this payment.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function SettingsHeading({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <div className="settings-heading"><span>{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>;
}

function SettingsFeedback({ error, success }: { error: string; success: string }) {
  return <>{error && <div className="settings-feedback error" role="alert">{error}</div>}{success && <div className="settings-feedback success" role="status"><Check size={16} /> {success}</div>}</>;
}

function PreferenceToggle({ title, description, checked, onChange }: { title: string; description: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="preference-row"><div><strong>{title}</strong><span>{description}</span></div><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><i /></label>;
}
