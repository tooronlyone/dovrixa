"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Check, CheckCircle2, Clock, CreditCard, Download, History,
  ExternalLink, Eye, Globe, RefreshCw, Search,
  UserCheck, Users, X, AlertCircle, LogOut,
} from "lucide-react";
import { SafeUser } from "@/lib/auth";
import { paymentLabel } from "@/lib/plans";
import ExportPdfBar from "./ExportPdfBar";

type PaymentItem = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userPhone: string | null;
  organizationId: string;
  organizationName: string;
  currentPlan: string;
  planId: string;
  extraTokens?: number | null;
  amountPkr: number;
  transactionId: string;
  status: "pending" | "approved" | "rejected";
  adminNote: string | null;
  userIp: string | null;
  createdAt: string;
  reviewedAt: string | null;
  subscriptionStatus?: string | null;
  subscriptionStartsAt?: string | null;
  subscriptionEndsAt?: string | null;
  remainingDays?: number;
};

type SlipView = PaymentItem & { slipUrl: string | null };

type ActivityItem = {
  id: string;
  event: string;
  actor: string;
  email: string | null;
  ipAddress: string | null;
  detail: string | null;
  createdAt: string;
};

type ArchivedPaymentItem = {
  paymentRequestId: string;
  userName: string;
  userEmail: string;
  userPhone: string | null;
  organizationName: string;
  planId: string;
  amountPkr: number;
  transactionId: string;
  status: string;
  submittedAt: string;
  archivedAt: string;
};

type SubscriptionEventItem = {
  id: string;
  organizationName: string;
  eventType: string;
  fromPlanId: string | null;
  toPlanId: string;
  startsAt: string | null;
  endsAt: string | null;
  note: string | null;
  createdAt: string;
};

type VisitorItem = {
  id: string;
  ipAddress: string;
  visitCount: number;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  userAgent: string | null;
  lastPath: string | null;
  lastReferrer?: string | null;
  lastQueryString?: string | null;
  lastUtmSource?: string | null;
  lastUtmMedium?: string | null;
  lastUtmCampaign?: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
};

type RegisteredUserItem = {
  id: string;
  displayName: string;
  email: string;
  dvaId: string | null;
  phone: string | null;
  role: string;
  isAdmin: boolean;
  isActive: boolean;
  accountStatus?: "active" | "suspended" | "blocked" | "under_review";
  moderationReason?: string | null;
  moderatedAt?: string | null;
  adminNotice?: string | null;
  adminNoticeAt?: string | null;
  adminNoticeReadAt?: string | null;
  lastIp: string | null;
  registrationIp: string | null;
  createdAt: string;
  lastActiveAt: string | null;
  organizationName: string | null;
  organizationPlan: string | null;
  workspacePeople: number;
  workspaceAis: number;
  termsVersion: string | null;
  termsAcceptedAt: string | null;
  termsIp: string | null;
  marketingOptIn: boolean;
};

type VisitorProfileItem = {
  id: string;
  visitorId: string;
  firstSeenAt: string;
  lastSeenAt: string;
  totalSessions: number;
  totalPageViews: number;
  lastIp: string | null;
  deviceType: string;
  browser: string | null;
  os: string | null;
  firstReferrer: string | null;
  lastReferrer: string | null;
  firstUtmSource?: string | null;
  firstUtmMedium?: string | null;
  firstUtmCampaign?: string | null;
  lastUtmSource?: string | null;
  lastUtmMedium?: string | null;
  lastUtmCampaign?: string | null;
  lastQueryString?: string | null;
  lastPath: string | null;
  isBot: boolean;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  registeredAt: string | null;
  uniquePagesCount: number;
  engagementStatus: "Registered" | "Highly Engaged" | "Frequently Returning" | "Returning" | "First-Time";
};

type VisitorSessionItem = {
  id: string;
  sessionId: string;
  visitorId: string;
  ipAddress: string | null;
  startedAt: string;
  lastActivityAt: string;
  pageViews: number;
  referrer: string | null;
  entryPath: string | null;
  exitPath: string | null;
};

type VisitorIntelligenceStats = {
  totalUniqueVisitors: number;
  newVisitors: number;
  returningVisitors: number;
  frequentlyReturningVisitors: number;
  highlyEngagedVisitors: number;
  registeredVisitors: number;
  anonymousVisitors: number;
  totalSessions: number;
  totalPageViews: number;
  conversionRate: number;
  botTrafficCount: number;
  funnel: {
    firstVisit: number;
    returningVisit: number;
    productExploration: number;
    visitedRegistration: number;
    registeredAccount: number;
  };
};

type RequestHistoryItem = {
  id: string;
  visitorId?: string | null;
  ipAddress: string;
  method: string;
  path: string;
  queryString?: string | null;
  referrer: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  createdAt: string;
};

type AdminData = {
  stats: {
    totalVisitors: number;
    totalVisits: number;
    botVisitors?: number;
    botVisits?: number;
    totalUsers: number;
    pendingPaymentsCount: number;
  };
  payments: PaymentItem[];
  visitors: VisitorItem[];
  visitorIntelligence?: VisitorIntelligenceStats;
  visitorProfiles?: VisitorProfileItem[];
  visitorSessions?: VisitorSessionItem[];
  requestHistory?: RequestHistoryItem[];
  users: RegisteredUserItem[];
  activity: ActivityItem[];
  archivedPayments: ArchivedPaymentItem[];
  subscriptionHistory: SubscriptionEventItem[];
  currentTermsVersion: string;
};

type TabType = "payments" | "visitors" | "users" | "activity";

function dateTime(value: string | null) {
  return value ? new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—";
}

export default function AdminDashboard({ adminUser: _adminUser }: { adminUser?: SafeUser }) {
  void _adminUser;
  const router = useRouter();
  const [data, setData] = useState<AdminData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>("payments");
  const [paymentFilter, setPaymentFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewingSlip, setViewingSlip] = useState<SlipView | null>(null);
  const [selectedIpHistory, setSelectedIpHistory] = useState<string | null>(null);
  const [selectedVisitorProfile, setSelectedVisitorProfile] = useState<VisitorProfileItem | null>(null);
  const [visitorFilter, setVisitorFilter] = useState<"all" | "First-Time" | "Returning" | "Frequently Returning" | "Highly Engaged" | "Registered" | "Anonymous">("all");
  const [actionProcessing, setActionProcessing] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    void loadData();
  }, []);

  async function handleAdminLogout() {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  }

  async function loadData() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/data");
      if (!res.ok) throw new Error("Failed to load admin data");
      const json = await res.json();
      setData(json);
    } catch (err: unknown) {
      setFeedback({ type: "error", message: err instanceof Error ? err.message : "Failed to load admin data" });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function handlePaymentAction(payment: PaymentItem, action: "accept" | "reject") {
    let adminNote = "";
    if (action === "reject") {
      const input = window.prompt("Reason for rejection (optional):", "Payment verification failed");
      if (input === null) return; // User cancelled
      adminNote = input;
    } else {
      const confirm = window.confirm(`Are you sure you want to approve payment of PKR ${payment.amountPkr.toLocaleString()} for ${payment.userName} (${paymentLabel(payment.planId, payment.extraTokens)})?`);
      if (!confirm) return;
    }

    setActionProcessing(payment.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/payments/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: payment.id,
          action,
          adminNote,
        }),
      });

      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Action failed");

      setFeedback({ type: "success", message: resData.message });
      void loadData();
      if (viewingSlip?.id === payment.id) {
        setViewingSlip((prev) => prev ? { ...prev, status: action === "accept" ? "approved" : "rejected" } : null);
      }
    } catch (err: unknown) {
      setFeedback({ type: "error", message: err instanceof Error ? err.message : "Action failed" });
    } finally {
      setActionProcessing(null);
    }
  }

  async function handleUserModerationAction(
    user: RegisteredUserItem,
    action: "suspend" | "block" | "under_review" | "restore" | "revoke_sessions" | "send_notice" | "clear_notice",
  ) {
    let message = "";
    if (action === "suspend" || action === "block" || action === "under_review") {
      const defaultReason =
        action === "suspend"
          ? "Account temporarily suspended by administration."
          : action === "block"
            ? "Account blocked by administration."
            : "Account placed under review by administration.";
      const actionLabel = action === "under_review" ? "place under review" : action;
      const input = window.prompt(
        `Reason to ${actionLabel} ${user.displayName} (${user.email}):`,
        defaultReason,
      );
      if (input === null) return;
      message = input;
    } else if (action === "send_notice") {
      const input = window.prompt(`Send official notice to ${user.displayName}:`, user.adminNotice || "");
      if (input === null || !input.trim()) return;
      message = input.trim();
    } else if (action === "revoke_sessions") {
      if (!window.confirm(`Revoke all active device sessions for ${user.displayName}? They will be logged out everywhere.`)) return;
    } else if (action === "restore") {
      if (!window.confirm(`Restore ${user.displayName}'s account to active?`)) return;
    }

    setActionProcessing(user.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/users/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id, action, message }),
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Action failed");
      setFeedback({ type: "success", message: resData.message });
      void loadData();
    } catch (err: unknown) {
      setFeedback({ type: "error", message: err instanceof Error ? err.message : "Action failed" });
    } finally {
      setActionProcessing(null);
    }
  }

  async function openSlip(payment: PaymentItem) {
    setViewingSlip({ ...payment, slipUrl: null });
    try {
      const res = await fetch(`/api/admin/payments/slip?id=${payment.id}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Could not load the slip.");
      setViewingSlip((open) => open?.id === payment.id ? { ...open, slipUrl: body.slipUrl } : open);
    } catch (err: unknown) {
      setViewingSlip((open) => open?.id === payment.id ? null : open);
      setFeedback({ type: "error", message: err instanceof Error ? err.message : "Could not load the slip." });
    }
  }

  const query = searchQuery.trim().toLowerCase();
  const filteredActivity = (data?.activity || []).filter((item) =>
    !query || [item.event.replace(/_/g, " "), item.actor, item.email, item.ipAddress, item.detail].some((value) => value?.toLowerCase().includes(query)));

  const filteredPayments = data?.payments.filter((p) => {
    if (paymentFilter !== "all" && p.status !== paymentFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        p.userName?.toLowerCase().includes(q) ||
        p.userEmail?.toLowerCase().includes(q) ||
        p.transactionId?.toLowerCase().includes(q) ||
        p.planId?.toLowerCase().includes(q) ||
        p.userIp?.toLowerCase().includes(q)
      );
    }
    return true;
  }) || [];

  const filteredVisitors = data?.visitors.filter((v) => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        v.ipAddress?.toLowerCase().includes(q) ||
        v.userName?.toLowerCase().includes(q) ||
        v.userEmail?.toLowerCase().includes(q) ||
        v.lastPath?.toLowerCase().includes(q)
      );
    }
    return true;
  }) || [];

  const filteredUsers = data?.users.filter((u) => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        u.displayName?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.phone?.toLowerCase().includes(q) ||
        u.lastIp?.toLowerCase().includes(q) ||
        u.registrationIp?.toLowerCase().includes(q) ||
        u.organizationName?.toLowerCase().includes(q)
      );
    }
    return true;
  }) || [];

  return (
    <div className="admin-root">
      {/* Top Navbar */}
      <header className="admin-header">
        <div className="admin-header-left">
          <div className="admin-brand">
            <Image src="/brand/dovrixa-logo.svg" alt="Dovrixa" width={115} height={34} unoptimized priority />
            <span className="admin-badge">COMPANY MASTER ADMIN</span>
          </div>
          <span className="admin-header-sep">|</span>
          <span className="admin-env-pill">Production Control</span>
        </div>

        <div className="admin-header-right">
          <button
            type="button"
            className="admin-refresh-btn"
            onClick={() => { setRefreshing(true); void loadData(); }}
            disabled={refreshing || loading}
            title="Refresh All Data"
          >
            <RefreshCw size={14} className={refreshing ? "spin" : ""} />
            <span>Refresh</span>
          </button>

          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className="admin-client-view-link"
            title="Open Client App in New Tab"
          >
            <ExternalLink size={14} />
            <span>View Client App</span>
          </a>

          <button
            type="button"
            className="admin-logout-btn"
            onClick={handleAdminLogout}
            title="Lock & Exit Master Console"
          >
            <LogOut size={14} />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      {/* Main Container */}
      <main className="admin-main">
        {feedback && (
          <div className={`admin-alert ${feedback.type}`}>
            {feedback.type === "success" ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
            <span>{feedback.message}</span>
            <button type="button" onClick={() => setFeedback(null)}><X size={15} /></button>
          </div>
        )}

        {/* Stats Grid */}
        <section className="admin-stats-grid">
          <div className={`stat-card ${data?.stats.pendingPaymentsCount ? "highlight" : ""}`}>
            <div className="stat-card-icon payments">
              <CreditCard size={24} />
            </div>
            <div className="stat-card-data">
              <span className="stat-label">Pending Payments</span>
              <strong className="stat-value">{data?.stats.pendingPaymentsCount ?? 0}</strong>
              <small className="stat-sub">Requires verification & approval</small>
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-card-icon users">
              <Users size={24} />
            </div>
            <div className="stat-card-data">
              <span className="stat-label">Registered Accounts</span>
              <strong className="stat-value">{data?.stats.totalUsers ?? 0}</strong>
              <small className="stat-sub">Accounts created in database</small>
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-card-icon visitors">
              <Globe size={24} />
            </div>
            <div className="stat-card-data">
              <span className="stat-label">Unique Visitor IPs</span>
              <strong className="stat-value">{data?.stats.totalVisitors ?? 0}</strong>
              <small className="stat-sub">Tracked by IP address</small>
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-card-icon visits">
              <ActivityIcon size={24} />
            </div>
            <div className="stat-card-data">
              <span className="stat-label">Total Visits Count</span>
              <strong className="stat-value">{data?.stats.totalVisits ?? 0}</strong>
              <small className="stat-sub">Combined page hits</small>
            </div>
          </div>
        </section>

        {/* Navigation Tabs & Controls */}
        <div className="admin-tabs-bar">
          <div className="admin-tabs-group">
            <button
              type="button"
              className={`admin-tab-btn ${activeTab === "payments" ? "active" : ""}`}
              onClick={() => { setActiveTab("payments"); setSearchQuery(""); }}
            >
              <CreditCard size={17} />
              <span>Payment Slips</span>
              {Boolean(data?.stats.pendingPaymentsCount) && (
                <span className="tab-counter-badge">{data?.stats.pendingPaymentsCount}</span>
              )}
            </button>

            <button
              type="button"
              className={`admin-tab-btn ${activeTab === "visitors" ? "active" : ""}`}
              onClick={() => { setActiveTab("visitors"); setSearchQuery(""); }}
            >
              <Globe size={17} />
              <span>Visitor IP Tracking</span>
              <span className="tab-counter-sub">{data?.stats.totalVisitors ?? 0}</span>
            </button>

            <button
              type="button"
              className={`admin-tab-btn ${activeTab === "users" ? "active" : ""}`}
              onClick={() => { setActiveTab("users"); setSearchQuery(""); }}
            >
              <UserCheck size={17} />
              <span>Registered Users</span>
              <span className="tab-counter-sub">{data?.stats.totalUsers ?? 0}</span>
            </button>

            <button
              type="button"
              className={`admin-tab-btn ${activeTab === "activity" ? "active" : ""}`}
              onClick={() => { setActiveTab("activity"); setSearchQuery(""); }}
            >
              <History size={17} />
              <span>Activity Log</span>
            </button>
          </div>

          {/* Search Box */}
          <div className="admin-search-wrap">
            <Search size={16} className="search-icon" />
            <input
              type="text"
              placeholder={
                activeTab === "payments"
                  ? "Search by user, email, TxID, IP…"
                  : activeTab === "visitors"
                  ? "Search by IP, user, path…"
                  : activeTab === "activity"
                  ? "Search by person, email, event, IP…"
                  : "Search users by name, email, phone, IP…"
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="admin-search-input"
            />
            {searchQuery && (
              <button type="button" className="search-clear-btn" onClick={() => setSearchQuery("")}>
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Tab 1: Payments & Slips */}
        {activeTab === "payments" && (
          <div className="admin-content-card">
            <div className="card-top-actions">
              <div className="filter-pill-group">
                {(["all", "pending", "approved", "rejected"] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    className={`filter-pill ${paymentFilter === status ? "active" : ""}`}
                    onClick={() => setPaymentFilter(status)}
                  >
                    {status.toUpperCase()}
                  </button>
                ))}
              </div>
              <span className="result-count">Showing {filteredPayments.length} submissions</span>
            </div>

            {loading ? (
              <div className="admin-loading-state">Loading payment requests…</div>
            ) : filteredPayments.length === 0 ? (
              <div className="admin-empty-state">
                <CreditCard size={40} />
                <p>No payment requests found for this filter.</p>
              </div>
            ) : (
              <div className="admin-table-container">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>User & Contact</th>
                      <th>Plan Requested</th>
                      <th>Amount</th>
                      <th>Transaction ID</th>
                      <th>User IP</th>
                      <th>Slip</th>
                      <th>Status</th>
                      <th>Submitted Date</th>
                      <th style={{ textAlign: "right" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPayments.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <div className="user-cell">
                            <strong>{p.userName}</strong>
                            <small>{p.userEmail}</small>
                            {p.userPhone && <small className="phone-muted">{p.userPhone}</small>}
                          </div>
                        </td>
                        <td>
                          <span className="plan-badge-cell">{paymentLabel(p.planId, p.extraTokens)}</span>
                          <small className="org-label">{p.organizationName} (Now: {p.currentPlan.toUpperCase()})</small>
                          {p.subscriptionEndsAt ? (
                            <small className="org-label" style={{ display: "block", color: "#475569" }}>
                              {p.subscriptionStatus?.toUpperCase() || "ACTIVE"} · {p.subscriptionStartsAt ? new Date(p.subscriptionStartsAt).toLocaleDateString() : ""} → {new Date(p.subscriptionEndsAt).toLocaleDateString()} ({p.remainingDays ?? 0}d left)
                            </small>
                          ) : (
                            <small className="org-label" style={{ display: "block", color: "#94a3b8" }}>
                              No active paid period
                            </small>
                          )}
                        </td>
                        <td>
                          <strong className="amount-cell">PKR {p.amountPkr.toLocaleString()}</strong>
                        </td>
                        <td>
                          <code className="txid-code">{p.transactionId}</code>
                        </td>
                        <td>
                          <code className="ip-code">{p.userIp || "—"}</code>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="view-slip-action-btn"
                            onClick={() => void openSlip(p)}
                          >
                            <Eye size={14} /> View Slip
                          </button>
                        </td>
                        <td>
                          <span className={`status-tag ${p.status}`}>
                            {p.status === "pending" && <Clock size={12} />}
                            {p.status === "approved" && <Check size={12} />}
                            {p.status === "rejected" && <X size={12} />}
                            {p.status.toUpperCase()}
                          </span>
                        </td>
                        <td>
                          <span className="date-cell">
                            {new Date(p.createdAt).toLocaleDateString()}{" "}
                            <small>{new Date(p.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
                          </span>
                          {p.reviewedAt && <small className="org-label" style={{ display: "block" }}>Reviewed {dateTime(p.reviewedAt)}</small>}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          {p.status === "pending" ? (
                            <div className="table-actions-row">
                              <button
                                type="button"
                                className="action-accept-btn"
                                disabled={actionProcessing === p.id}
                                onClick={() => handlePaymentAction(p, "accept")}
                                title="Approve payment and activate plan"
                              >
                                <Check size={14} /> Accept
                              </button>
                              <button
                                type="button"
                                className="action-reject-btn"
                                disabled={actionProcessing === p.id}
                                onClick={() => handlePaymentAction(p, "reject")}
                                title="Reject payment"
                              >
                                <X size={14} /> Reject
                              </button>
                            </div>
                          ) : (
                            <span className="action-done-label">
                              {p.status === "approved" ? "Plan Activated" : "Rejected"}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === "payments" && (data?.archivedPayments.length ?? 0) > 0 && (
          <div className="admin-content-card" style={{ marginTop: "18px" }}>
            <div className="card-top-actions">
              <div>
                <h3>Payments of deleted workspaces</h3>
                <p>Kept as payment proof after the customer deleted their account. The slip image is not kept.</p>
              </div>
            </div>
            <div className="admin-table-container">
              <table className="admin-table">
                <thead><tr><th>Customer</th><th>Workspace</th><th>Plan</th><th>Amount</th><th>Transaction ID</th><th>Status</th><th>Submitted</th><th>Deleted</th></tr></thead>
                <tbody>
                  {data?.archivedPayments.map((p) => (
                    <tr key={p.paymentRequestId}>
                      <td><div className="user-cell"><strong>{p.userName}</strong><small>{p.userEmail}</small>{p.userPhone && <small className="phone-muted">{p.userPhone}</small>}</div></td>
                      <td>{p.organizationName}</td>
                      <td><span className="plan-badge-cell">{paymentLabel(p.planId)}</span></td>
                      <td>PKR {p.amountPkr.toLocaleString()}</td>
                      <td><code className="txid-code">{p.transactionId}</code></td>
                      <td><span className={`status-tag ${p.status}`}>{p.status.toUpperCase()}</span></td>
                      <td>{dateTime(p.submittedAt)}</td>
                      <td>{dateTime(p.archivedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: Visitor Intelligence & IP Tracking */}
        {activeTab === "visitors" && (
          <div className="admin-content-card">
            <ExportPdfBar
              options={[
                { type: "visitors", label: "Visitor IPs PDF" },
                { type: "requests", label: "Request History PDF" },
              ]}
            />
            {data?.visitorIntelligence && (
              <div style={{ marginBottom: "24px", paddingBottom: "20px", borderBottom: "1px solid #e2e8f0" }}>
                <div className="card-top-actions" style={{ marginBottom: "14px" }}>
                  <div>
                    <h3>Visitor Intelligence &amp; Engagement Funnel</h3>
                    <p>First-party anonymous visitor recognition, session tracking, and conversion funnel (bots excluded: {data.visitorIntelligence.botTrafficCount}).</p>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px", marginBottom: "16px" }}>
                  {[
                    { label: "Unique Visitors", value: data.visitorIntelligence.totalUniqueVisitors },
                    { label: "New (1st Visit)", value: data.visitorIntelligence.newVisitors },
                    { label: "Returning", value: data.visitorIntelligence.returningVisitors },
                    { label: "Freq. Returning (3+)", value: data.visitorIntelligence.frequentlyReturningVisitors },
                    { label: "Total Sessions", value: data.visitorIntelligence.totalSessions },
                    { label: "Total Page Views", value: data.visitorIntelligence.totalPageViews },
                    { label: "Registered", value: data.visitorIntelligence.registeredVisitors },
                    { label: "Conversion Rate", value: `${data.visitorIntelligence.conversionRate}%` },
                  ].map((m) => (
                    <div key={m.label} style={{ padding: "12px 14px", borderRadius: "12px", background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                      <div style={{ fontSize: "11px", color: "#64748b", fontWeight: 600 }}>{m.label}</div>
                      <div style={{ fontSize: "20px", fontWeight: 800, color: "#0f172a", marginTop: "2px" }}>{m.value}</div>
                    </div>
                  ))}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", padding: "12px 14px", borderRadius: "12px", background: "#eef2ff", border: "1px solid #c7d2fe", fontSize: "12.5px", color: "#1e1b4b" }}>
                  <strong>Journey Funnel:</strong>
                  <span>First Visit: <strong>{data.visitorIntelligence.funnel.firstVisit}</strong></span>
                  <span>→ Returning: <strong>{data.visitorIntelligence.funnel.returningVisit}</strong></span>
                  <span>→ Multi-Page: <strong>{data.visitorIntelligence.funnel.productExploration}</strong></span>
                  <span>→ Visited Signup: <strong>{data.visitorIntelligence.funnel.visitedRegistration}</strong></span>
                  <span>→ Registered: <strong>{data.visitorIntelligence.funnel.registeredAccount}</strong></span>
                </div>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "14px" }}>
                  {(["all", "First-Time", "Returning", "Frequently Returning", "Highly Engaged", "Registered", "Anonymous"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setVisitorFilter(f)}
                      style={{
                        padding: "6px 12px",
                        borderRadius: "999px",
                        fontSize: "12px",
                        fontWeight: 600,
                        border: visitorFilter === f ? "1px solid #4f46e5" : "1px solid #cbd5e1",
                        background: visitorFilter === f ? "#4f46e5" : "#ffffff",
                        color: visitorFilter === f ? "#ffffff" : "#334155",
                        cursor: "pointer",
                      }}
                    >
                      {f === "all" ? "All Visitors" : f}
                    </button>
                  ))}
                </div>

                {(data.visitorProfiles?.length ?? 0) > 0 && (
                  <div className="admin-table-container" style={{ marginTop: "14px" }}>
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Visitor ID</th>
                          <th>Status</th>
                          <th>Sessions / Views</th>
                          <th>Device / Browser</th>
                          <th>Referrer</th>
                          <th>Last Page</th>
                          <th>Account</th>
                          <th>Journey</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(data.visitorProfiles || [])
                          .filter((p) => !p.isBot)
                          .filter((p) => {
                            if (visitorFilter === "all") return true;
                            if (visitorFilter === "Anonymous") return !p.userId;
                            return p.engagementStatus === visitorFilter;
                          })
                          .map((p) => (
                            <tr key={p.id}>
                              <td>
                                <code className="ip-code main">{p.visitorId.slice(0, 14)}…</code>
                                <div style={{ fontSize: "11px", color: "#64748b" }}>{p.lastIp || "N/A"}</div>
                              </td>
                              <td>
                                <span className={`status-pill ${p.userId ? "approved" : "pending"}`}>
                                  {p.engagementStatus}
                                </span>
                              </td>
                              <td>
                                <strong>{p.totalSessions}</strong> <small>sessions</small> ·{" "}
                                <strong>{p.totalPageViews}</strong> <small>views</small>
                              </td>
                              <td>
                                <span style={{ fontSize: "12px" }}>
                                  {p.deviceType} · {p.browser || "Other"} ({p.os || "Other"})
                                </span>
                              </td>
                              <td>
                                <span className="ua-summary" title={p.firstReferrer || "Direct"}>
                                  {p.firstReferrer || "Direct"}
                                </span>
                                {(p.firstUtmSource || p.lastUtmSource || p.firstUtmCampaign || p.lastUtmCampaign) && (
                                  <div style={{ fontSize: "11px", color: "#4f46e5", marginTop: "2px" }}>
                                    {[
                                      (p.lastUtmSource || p.firstUtmSource) ? `src=${p.lastUtmSource || p.firstUtmSource}` : null,
                                      (p.lastUtmMedium || p.firstUtmMedium) ? `med=${p.lastUtmMedium || p.firstUtmMedium}` : null,
                                      (p.lastUtmCampaign || p.firstUtmCampaign) ? `cmp=${p.lastUtmCampaign || p.firstUtmCampaign}` : null,
                                    ].filter(Boolean).join(" · ")}
                                  </div>
                                )}
                              </td>
                              <td>
                                <code className="path-code">{p.lastPath || "/"}</code>
                              </td>
                              <td>
                                {p.userName ? (
                                  <div className="user-cell">
                                    <strong>{p.userName}</strong>
                                    <small>{p.userEmail}</small>
                                  </div>
                                ) : (
                                  <span className="guest-badge">Anonymous</span>
                                )}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="view-slip-admin-btn"
                                  onClick={() => setSelectedVisitorProfile(p)}
                                >
                                  <Eye size={14} /> Journey
                                </button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <div className="card-top-actions">
              <div>
                <h3>Visitor IP Log & Hit Counts</h3>
                <p>Tracking human visitors by real IP address and counting visits (bots excluded).</p>
              </div>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                <span className="result-count">Total: {filteredVisitors.length} IP records</span>
                <span className="result-count" style={{ background: "#fef3c7", color: "#92400e" }}>
                  Bots: {data?.stats?.botVisitors ?? data?.visitorIntelligence?.botTrafficCount ?? 0} ({data?.stats?.botVisits ?? 0} hits)
                </span>
              </div>
            </div>

            {loading ? (
              <div className="admin-loading-state">Loading visitor logs…</div>
            ) : filteredVisitors.length === 0 ? (
              <div className="admin-empty-state">
                <Globe size={40} />
                <p>No visitor records found.</p>
              </div>
            ) : (
              <div className="admin-table-container">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>IP Address</th>
                      <th>Visit Count (Total Hits)</th>
                      <th>Associated Account</th>
                      <th>Last Visited Page</th>
                      <th>Source / UTM</th>
                      <th>First Seen</th>
                      <th>Last Seen</th>
                      <th>User Agent / Device</th>
                      <th>Request History</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredVisitors.map((v) => (
                      <tr key={v.id}>
                        <td>
                          <div className="ip-cell-wrap">
                            <code className="ip-code main">{v.ipAddress}</code>
                            {v.ipAddress === "127.0.0.1" && <span className="local-pill">Localhost</span>}
                          </div>
                        </td>
                        <td>
                          <div className="visit-counter">
                            <span className="visit-number">{v.visitCount}</span>
                            <small>visits</small>
                          </div>
                        </td>
                        <td>
                          {v.userName ? (
                            <div className="user-cell">
                              <strong className="user-name-link">{v.userName}</strong>
                              <small>{v.userEmail}</small>
                            </div>
                          ) : (
                            <span className="guest-badge">Guest / Anonymous</span>
                          )}
                        </td>
                        <td>
                          <code className="path-code">{v.lastPath || "/"}</code>
                          {v.lastQueryString && (
                            <div style={{ fontSize: "11px", color: "#64748b", marginTop: "2px" }}>{v.lastQueryString}</div>
                          )}
                        </td>
                        <td>
                          <span className="ua-summary" title={v.lastReferrer || "Direct"}>
                            {v.lastReferrer || "Direct"}
                          </span>
                          {(v.lastUtmSource || v.lastUtmMedium || v.lastUtmCampaign) && (
                            <div style={{ fontSize: "11px", color: "#4f46e5", marginTop: "2px" }}>
                              {[
                                v.lastUtmSource ? `src=${v.lastUtmSource}` : null,
                                v.lastUtmMedium ? `med=${v.lastUtmMedium}` : null,
                                v.lastUtmCampaign ? `cmp=${v.lastUtmCampaign}` : null,
                              ].filter(Boolean).join(" · ")}
                            </div>
                          )}
                        </td>
                        <td>
                          <span className="date-cell">
                            {new Date(v.firstSeenAt).toLocaleDateString()}
                          </span>
                        </td>
                        <td>
                          <span className="date-cell">
                            {new Date(v.lastSeenAt).toLocaleDateString()}{" "}
                            <small>{new Date(v.lastSeenAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
                          </span>
                        </td>
                        <td>
                          <span className="ua-summary" title={v.userAgent || ""}>
                            {cleanUserAgent(v.userAgent)}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="view-slip-admin-btn"
                            onClick={() => setSelectedIpHistory(v.ipAddress)}
                          >
                            <Eye size={14} /> Sequence
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Full Request History (Method, Path, Referrer) */}
            {(data?.requestHistory?.length ?? 0) > 0 && (
              <div style={{ marginTop: "28px", paddingTop: "22px", borderTop: "1px solid #e2e8f0" }}>
                <div className="card-top-actions" style={{ marginBottom: "14px" }}>
                  <div>
                    <h3>Full Request History (Method, Referrer &amp; Endpoint Sequence)</h3>
                    <p>Latest requests across all visitors showing HTTP method, source referrer, and accessed path.</p>
                  </div>
                  <span className="result-count">{data?.requestHistory?.length || 0} recent requests</span>
                </div>
                <div className="admin-table-container">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>IP Address</th>
                        <th>Method</th>
                        <th>Path / Endpoint</th>
                        <th>Referrer (Source)</th>
                        <th>User</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data?.requestHistory || []).slice(0, 100).map((req) => (
                        <tr key={req.id}>
                          <td>
                            <span className="date-cell">
                              {new Date(req.createdAt).toLocaleDateString()}{" "}
                              <small>{new Date(req.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</small>
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              onClick={() => setSelectedIpHistory(req.ipAddress)}
                              style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }}
                              title="View full sequence for this IP"
                            >
                              <code className="ip-code main">{req.ipAddress}</code>
                            </button>
                          </td>
                          <td>
                            <span
                              style={{
                                display: "inline-block",
                                padding: "2px 8px",
                                borderRadius: "6px",
                                fontSize: "11px",
                                fontWeight: 700,
                                fontFamily: "monospace",
                                background:
                                  req.method === "GET" ? "#dbeafe" :
                                  req.method === "POST" ? "#dcfce7" :
                                  req.method === "PUT" || req.method === "PATCH" ? "#fef3c7" :
                                  req.method === "DELETE" ? "#fee2e2" : "#f1f5f9",
                                color:
                                  req.method === "GET" ? "#1d4ed8" :
                                  req.method === "POST" ? "#15803d" :
                                  req.method === "PUT" || req.method === "PATCH" ? "#b45309" :
                                  req.method === "DELETE" ? "#b91c1c" : "#334155",
                              }}
                            >
                              {req.method}
                            </span>
                          </td>
                          <td>
                            <code className="path-code">{req.path}</code>
                            {req.queryString && (
                              <div style={{ fontSize: "11px", color: "#64748b", marginTop: "2px" }}>{req.queryString}</div>
                            )}
                          </td>
                          <td>
                            <span className="ua-summary" title={req.referrer || "Direct"}>
                              {req.referrer || "Direct / None"}
                            </span>
                            {(req.utmSource || req.utmMedium || req.utmCampaign) && (
                              <div style={{ fontSize: "11px", color: "#4f46e5", marginTop: "2px" }}>
                                {[
                                  req.utmSource ? `src=${req.utmSource}` : null,
                                  req.utmMedium ? `med=${req.utmMedium}` : null,
                                  req.utmCampaign ? `cmp=${req.utmCampaign}` : null,
                                ].filter(Boolean).join(" · ")}
                              </div>
                            )}
                          </td>
                          <td>
                            {req.userName ? (
                              <span style={{ fontSize: "12px", fontWeight: 600 }}>{req.userName}</span>
                            ) : (
                              <span className="guest-badge">Guest</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Registered Users */}
        {activeTab === "users" && (
          <div className="admin-content-card">
            <div className="card-top-actions">
              <div>
                <h3>Registered User Accounts & IP History</h3>
                <p>All accounts with their registered & last active IP addresses.</p>
              </div>
              <span className="result-count">Total: {filteredUsers.length} accounts</span>
            </div>

            {loading ? (
              <div className="admin-loading-state">Loading user directory…</div>
            ) : filteredUsers.length === 0 ? (
              <div className="admin-empty-state">
                <Users size={40} />
                <p>No users found matching query.</p>
              </div>
            ) : (
              <div className="admin-table-container">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Account Name</th>
                      <th>Email & Phone</th>
                      <th>Workspace</th>
                      <th>Current Plan</th>
                      <th>Registration IP</th>
                      <th>Last Active IP</th>
                      <th>Role</th>
                      <th>Terms</th>
                      <th>Status</th>
                      <th>Created At</th>
                      <th style={{ textAlign: "right" }}>Moderation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((u) => {
                      const acctStatus = u.accountStatus || (u.isActive ? "active" : "suspended");
                      return (
                      <tr key={u.id}>
                        <td>
                          <div className="account-cell">
                            <div className="avatar-mini">
                              {u.displayName.slice(0, 2).toUpperCase()}
                            </div>
                            <div>
                              <strong>{u.displayName}</strong>
                              <div style={{ display: "flex", gap: "4px", alignItems: "center", marginTop: "2px" }}>
                                {u.isAdmin && <span className="owner-badge">Owner</span>}
                                {u.dvaId && <span className="user-id-badge">{u.dvaId}</span>}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="contact-cell">
                            <span>{u.email}</span>
                            {u.phone && <small>{u.phone}</small>}
                          </div>
                        </td>
                        <td>
                          <span className="org-text">{u.organizationName || "—"}</span>
                          <small className="org-label" style={{ display: "block" }}>{u.workspacePeople} people · {u.workspaceAis} AIs</small>
                        </td>
                        <td>
                          <span className="user-plan-tag">{u.organizationPlan?.toUpperCase() || "FREE"}</span>
                        </td>
                        <td>
                          <code className="ip-code">{u.registrationIp || "—"}</code>
                        </td>
                        <td>
                          <code className="ip-code highlighted">{u.lastIp || "—"}</code>
                          <small className="org-label" style={{ display: "block" }}>{dateTime(u.lastActiveAt)}</small>
                        </td>
                        <td>
                          <span className="role-tag">{u.role}</span>
                        </td>
                        <td title={u.termsIp ? `Accepted from IP ${u.termsIp}` : undefined}>
                          <span className={`status-tag ${u.termsVersion === data?.currentTermsVersion ? "approved" : "pending"}`}>
                            {u.termsVersion ? `v${u.termsVersion}` : "NOT YET"}
                          </span>
                          {u.termsAcceptedAt && <small className="org-label" style={{ display: "block" }}>{dateTime(u.termsAcceptedAt)}</small>}
                          {u.marketingOptIn && <small className="org-label" style={{ display: "block" }}>News: yes</small>}
                        </td>
                        <td>
                          <span
                            className={`status-tag ${
                              acctStatus === "active"
                                ? "approved"
                                : acctStatus === "under_review"
                                  ? "pending"
                                  : "rejected"
                            }`}
                            title={u.moderationReason || undefined}
                          >
                            {acctStatus === "under_review" ? "UNDER REVIEW" : acctStatus.toUpperCase()}
                          </span>
                          {u.adminNotice && (
                            <small style={{ display: "block", color: "#4f46e5", marginTop: "2px", maxWidth: "150px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={u.adminNotice}>
                              Notice ({u.adminNoticeReadAt ? "read" : "not read"}): {u.adminNotice}
                            </small>
                          )}
                        </td>
                        <td>
                          <span className="date-cell">
                            {new Date(u.createdAt).toLocaleDateString()}
                          </span>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div style={{ display: "inline-flex", gap: "6px", flexWrap: "wrap", justifyContent: "flex-end" }}>
                            <button
                              type="button"
                              className="view-slip-action-btn"
                              disabled={actionProcessing === u.id}
                              onClick={() => void handleUserModerationAction(u, "send_notice")}
                              title="Send official notice to this user"
                            >
                              Notice
                            </button>
                            {u.adminNotice && (
                              <button
                                type="button"
                                className="view-slip-action-btn"
                                disabled={actionProcessing === u.id}
                                onClick={() => void handleUserModerationAction(u, "clear_notice")}
                                title="Remove the current notice"
                              >
                                Clear notice
                              </button>
                            )}
                            <button
                              type="button"
                              className="view-slip-action-btn"
                              disabled={actionProcessing === u.id}
                              onClick={() => void handleUserModerationAction(u, "revoke_sessions")}
                              title="Log out all active devices for this user"
                            >
                              Revoke
                            </button>
                            {acctStatus === "active" && (
                              <button
                                type="button"
                                className="view-slip-action-btn"
                                disabled={actionProcessing === u.id}
                                onClick={() => void handleUserModerationAction(u, "under_review")}
                                title="Place account under review"
                              >
                                Under Review
                              </button>
                            )}
                            {(acctStatus === "active" || acctStatus === "under_review") && (
                              <>
                                <button
                                  type="button"
                                  className="action-reject-btn"
                                  disabled={actionProcessing === u.id}
                                  onClick={() => void handleUserModerationAction(u, "suspend")}
                                  title="Suspend account"
                                >
                                  Suspend
                                </button>
                                <button
                                  type="button"
                                  className="action-reject-btn"
                                  disabled={actionProcessing === u.id}
                                  onClick={() => void handleUserModerationAction(u, "block")}
                                  title="Block account"
                                >
                                  Block
                                </button>
                              </>
                            )}
                            {acctStatus !== "active" && (
                              <button
                                type="button"
                                className="action-accept-btn"
                                disabled={actionProcessing === u.id}
                                onClick={() => void handleUserModerationAction(u, "restore")}
                                title="Restore account to active"
                              >
                                Restore
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === "activity" && (
          <div className="admin-content-card">
            <ExportPdfBar
              options={[
                { type: "activity", label: "Activity Log PDF" },
                { type: "plans", label: "Plan History PDF" },
              ]}
            />
            <div className="card-top-actions">
              <div>
                <h3>Activity log</h3>
                <p>Sign-ins, password changes, deletions, Terms acceptance and every admin decision. Newest 300.</p>
              </div>
              <span className="result-count">{filteredActivity.length} events</span>
            </div>
            {loading ? (
              <div className="admin-loading-state">Loading activity…</div>
            ) : filteredActivity.length === 0 ? (
              <div className="admin-empty-state"><History size={40} /><p>{query ? "No events match your search." : "No events recorded yet."}</p></div>
            ) : (
              <div className="admin-table-container">
                <table className="admin-table">
                  <thead><tr><th>Time</th><th>Event</th><th>Done by</th><th>Account</th><th>IP</th><th>Details</th></tr></thead>
                  <tbody>
                    {filteredActivity.map((item) => (
                      <tr key={item.id}>
                        <td>{dateTime(item.createdAt)}</td>
                        <td><strong>{item.event.replace(/_/g, " ")}</strong></td>
                        <td>{item.actor}</td>
                        <td>{item.email || "—"}</td>
                        <td><code className="ip-code">{item.ipAddress || "—"}</code></td>
                        <td><span className="admin-detail">{item.detail || "—"}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="card-top-actions admin-subhead">
              <div><h3>Plan history</h3><p>Newest 100 plan starts, renewals, upgrades and expiries.</p></div>
            </div>
            <div className="admin-table-container">
              <table className="admin-table">
                <thead><tr><th>Time</th><th>Workspace</th><th>Event</th><th>Plan</th><th>Period</th></tr></thead>
                <tbody>
                  {(data?.subscriptionHistory || []).map((item) => (
                    <tr key={item.id}>
                      <td>{dateTime(item.createdAt)}</td>
                      <td>{item.organizationName}</td>
                      <td><strong>{item.eventType.replace(/_/g, " ")}</strong></td>
                      <td>{(item.fromPlanId || "free").toUpperCase()} → {item.toPlanId.toUpperCase()}</td>
                      <td>{item.startsAt ? `${new Date(item.startsAt).toLocaleDateString()} → ${item.endsAt ? new Date(item.endsAt).toLocaleDateString() : "—"}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Slip Viewer Modal */}
      {viewingSlip && (
        <div className="slip-viewer-backdrop" onClick={() => setViewingSlip(null)}>
          <div className="slip-viewer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="slip-viewer-header">
              <div>
                <h3>Payment Slip Verification</h3>
                <p>
                  <strong>{viewingSlip.userName}</strong> ({viewingSlip.userEmail}) · For: <strong>{paymentLabel(viewingSlip.planId, viewingSlip.extraTokens)}</strong> · Amount: <strong>PKR {viewingSlip.amountPkr.toLocaleString()}</strong>
                </p>
                <p className="txid-sub">
                  Transaction ID: <code className="font-mono">{viewingSlip.transactionId}</code> · IP: <code className="font-mono">{viewingSlip.userIp || "N/A"}</code>
                </p>
              </div>
              <button
                type="button"
                className="slip-modal-close"
                onClick={() => setViewingSlip(null)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <div className="slip-viewer-image-container">
              {viewingSlip.slipUrl === null ? (
                <p style={{ padding: "24px" }}>Loading slip…</p>
              ) : viewingSlip.slipUrl.startsWith("data:image/") ? (
                <img
                  src={viewingSlip.slipUrl}
                  alt={`Slip for ${viewingSlip.transactionId}`}
                  className="slip-full-image"
                />
              ) : viewingSlip.slipUrl.startsWith("data:application/pdf") ? (
                <div style={{ padding: "36px", textAlign: "center", color: "#0f172a" }}>
                  <p style={{ marginBottom: "14px", fontWeight: 700 }}>PDF Payment Receipt Attached</p>
                  <a
                    href={viewingSlip.slipUrl}
                    download={`slip-${viewingSlip.transactionId}.pdf`}
                    className="slip-accept-btn"
                    style={{ textDecoration: "none" }}
                  >
                    <Download size={16} /> Download PDF Receipt
                  </a>
                </div>
              ) : (
                <p style={{ padding: "24px", color: "#dc2626" }}>Blocked invalid receipt format.</p>
              )}
            </div>

            <div className="slip-viewer-footer">
              <div className="slip-status-display">
                Status: <strong className={`status-text ${viewingSlip.status}`}>{viewingSlip.status.toUpperCase()}</strong>
                {viewingSlip.adminNote && <span> — {viewingSlip.adminNote}</span>}
              </div>

              <div className="slip-action-buttons">
                {viewingSlip.status === "pending" ? (
                  <>
                    <button
                      type="button"
                      className="slip-accept-btn"
                      disabled={actionProcessing === viewingSlip.id}
                      onClick={() => handlePaymentAction(viewingSlip, "accept")}
                    >
                      <Check size={16} /> Accept & Activate Plan
                    </button>
                    <button
                      type="button"
                      className="slip-reject-btn"
                      disabled={actionProcessing === viewingSlip.id}
                      onClick={() => handlePaymentAction(viewingSlip, "reject")}
                    >
                      <X size={16} /> Reject Payment
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn-secondary" onClick={() => setViewingSlip(null)}>
                    Close
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Individual Visitor Journey & Session Timeline Modal */}
      {selectedVisitorProfile && (
        <div className="slip-viewer-backdrop" onClick={() => setSelectedVisitorProfile(null)}>
          <div className="slip-viewer-modal" style={{ maxWidth: "780px" }} onClick={(e) => e.stopPropagation()}>
            <div className="slip-viewer-header">
              <div>
                <h3>Visitor Journey: {selectedVisitorProfile.visitorId}</h3>
                <p>
                  Status: <strong>{selectedVisitorProfile.engagementStatus}</strong> ·{" "}
                  Sessions: <strong>{selectedVisitorProfile.totalSessions}</strong> ·{" "}
                  Page Views: <strong>{selectedVisitorProfile.totalPageViews}</strong>
                </p>
              </div>
              <button
                type="button"
                className="slip-modal-close"
                onClick={() => setSelectedVisitorProfile(null)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>
            <div style={{ maxHeight: "60vh", overflowY: "auto", padding: "12px 0" }}>
              <h4 style={{ margin: "0 0 10px", fontSize: "14px" }}>Sessions Timeline</h4>
              <table className="admin-table" style={{ marginBottom: "20px" }}>
                <thead>
                  <tr>
                    <th>Started</th>
                    <th>Duration</th>
                    <th>Views</th>
                    <th>Entry → Exit</th>
                    <th>Referrer</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.visitorSessions || [])
                    .filter((s) => s.visitorId === selectedVisitorProfile.visitorId)
                    .map((s) => {
                      const durSec = Math.max(
                        0,
                        Math.round((new Date(s.lastActivityAt).getTime() - new Date(s.startedAt).getTime()) / 1000)
                      );
                      return (
                        <tr key={s.id}>
                          <td>{new Date(s.startedAt).toLocaleString()}</td>
                          <td>{durSec}s</td>
                          <td>{s.pageViews}</td>
                          <td>
                            <code className="path-code">{s.entryPath || "/"}</code> →{" "}
                            <code className="path-code">{s.exitPath || "/"}</code>
                          </td>
                          <td>{s.referrer || "Direct"}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* IP Full Request Sequence Modal */}
      {selectedIpHistory && (
        <div className="slip-viewer-backdrop" onClick={() => setSelectedIpHistory(null)}>
          <div className="slip-viewer-modal" style={{ maxWidth: "780px" }} onClick={(e) => e.stopPropagation()}>
            <div className="slip-viewer-header">
              <div>
                <h3>Full Request Sequence for IP: {selectedIpHistory}</h3>
                <p>Chronological sequence of pages, API endpoints, HTTP methods, and referrers.</p>
              </div>
              <button
                type="button"
                className="slip-modal-close"
                onClick={() => setSelectedIpHistory(null)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>
            <div style={{ maxHeight: "60vh", overflowY: "auto", padding: "12px 0" }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Time</th>
                    <th>Method</th>
                    <th>Path / Endpoint</th>
                    <th>Referrer</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.requestHistory || [])
                    .filter((r) => r.ipAddress === selectedIpHistory)
                    .slice()
                    .reverse()
                    .map((r, idx) => (
                      <tr key={r.id}>
                        <td>{idx + 1}</td>
                        <td>
                          <span className="date-cell">
                            {new Date(r.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                          </span>
                        </td>
                        <td>
                          <code style={{ fontWeight: 700 }}>{r.method}</code>
                        </td>
                        <td>
                          <code className="path-code">{r.path}</code>
                        </td>
                        <td>
                          <span className="ua-summary" title={r.referrer || "Direct"}>
                            {r.referrer || "Direct"}
                          </span>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ActivityIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  );
}

function cleanUserAgent(ua: string | null) {
  if (!ua) return "Unknown";
  if (ua.includes("Windows NT 10.0")) return "Windows 10/11";
  if (ua.includes("Macintosh")) return "Mac OS";
  if (ua.includes("Android")) return "Android Device";
  if (ua.includes("iPhone")) return "iPhone";
  if (ua.includes("Linux")) return "Linux";
  return ua.slice(0, 28) + "…";
}
