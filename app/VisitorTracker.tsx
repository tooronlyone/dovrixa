"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import InstallApp from "./InstallApp";
import { Mail, Sparkles, X } from "lucide-react";

type VisitorNotification = {
  type: "welcome_3rd" | "engage_4th";
  title: string;
  message: string;
  showCtas: boolean;
};

const DHAG_METRICS_ENDPOINT = "https://metrics.d-hag.com/e";
const DHAG_UTM_STORAGE_KEY = "dhag_utm_v1";

function sendToDhagAnalytics(pathname: string, search: string) {
  try {
    let saved: Record<string, string> = {};
    try {
      saved = (JSON.parse(sessionStorage.getItem(DHAG_UTM_STORAGE_KEY) || "{}") as Record<string, string>) || {};
    } catch {}
    const params = new URLSearchParams(search || "");
    const utm = {
      utm_source: params.get("utm_source") || saved.utm_source || "direct",
      utm_medium: params.get("utm_medium") || saved.utm_medium || "",
      utm_campaign: params.get("utm_campaign") || saved.utm_campaign || "",
      utm_content: params.get("utm_content") || saved.utm_content || "",
    };
    try {
      sessionStorage.setItem(DHAG_UTM_STORAGE_KEY, JSON.stringify(utm));
    } catch {}
    let refHost = "";
    try {
      refHost = document.referrer ? new URL(document.referrer).hostname : "";
    } catch {}
    void fetch(DHAG_METRICS_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "page_view",
        site: location.hostname || "dovrixa.d-hag.com",
        path: pathname || "/",
        utm_source: utm.utm_source,
        utm_medium: utm.utm_medium,
        utm_campaign: utm.utm_campaign,
        utm_content: utm.utm_content,
        target: pathname || "/",
        referrer_host: refHost,
      }),
      keepalive: true,
      mode: "cors",
    }).catch(() => {});
  } catch {
    // Best-effort analytics
  }
}

export default function VisitorTracker() {
  const pathname = usePathname();
  const lastTracked = useRef<string | null>(null);
  const isFirstMount = useRef(true);
  const [notification, setNotification] = useState<VisitorNotification | null>(null);

  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin") || pathname.startsWith("/api")) {
      return;
    }
    const search = typeof window !== "undefined" ? window.location.search || "" : "";
    const fullKey = `${pathname}${search}`;
    if (lastTracked.current === fullKey) return;
    lastTracked.current = fullKey;

    const initial = isFirstMount.current;
    isFirstMount.current = false;

    sendToDhagAnalytics(pathname, search);

    void fetch("/api/track-visit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: pathname,
        queryString: search || null,
        method: "GET",
        referrer: typeof document !== "undefined" ? document.referrer || null : null,
        isInitialLoad: initial,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.notification) {
          setNotification(data.notification);
        }
      })
      .catch(() => {
        // Best-effort tracking
      });
  }, [pathname]);

  async function handleDismiss() {
    const current = notification;
    setNotification(null);
    if (!current) return;
    try {
      await fetch("/api/visitor/dismiss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: current.type }),
      });
    } catch {
      // Best-effort dismiss
    }
  }

  // One corner popup at a time.
  if (!notification) return <InstallApp />;

  return (
    <aside
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        bottom: "20px",
        right: "20px",
        zIndex: 90,
        width: "min(380px, calc(100vw - 32px))",
        background: "#0f172a",
        color: "#f8fafc",
        border: "1px solid rgba(99, 102, 241, 0.45)",
        borderRadius: "16px",
        padding: "18px",
        boxShadow: "0 20px 45px rgba(2, 6, 23, 0.55)",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px", marginBottom: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, fontSize: "15px", color: "#ffffff" }}>
          <Sparkles size={16} color="#818cf8" />
          <span>{notification.title}</span>
        </div>
        <button
          type="button"
          onClick={() => void handleDismiss()}
          aria-label="Dismiss notification"
          style={{
            background: "rgba(255,255,255,0.08)",
            border: 0,
            borderRadius: "8px",
            width: "28px",
            height: "28px",
            display: "grid",
            placeItems: "center",
            color: "#94a3b8",
            cursor: "pointer",
            flexShrink: 0,
          }}
        >
          <X size={15} />
        </button>
      </div>

      <p style={{ margin: "0 0 14px", fontSize: "13px", lineHeight: 1.55, color: "#cbd5e1" }}>
        {notification.message}
      </p>

      {notification.showCtas && (
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <Link
            href="/login"
            onClick={() => setNotification(null)}
            style={{
              padding: "8px 14px",
              borderRadius: "9px",
              background: "#4f46e5",
              color: "#ffffff",
              fontSize: "12.5px",
              fontWeight: 700,
              textDecoration: "none",
            }}
          >
            Create Account
          </Link>
          <a
            href="mailto:support@d-hag.com"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              padding: "8px 12px",
              borderRadius: "9px",
              border: "1px solid rgba(255,255,255,0.16)",
              color: "#e2e8f0",
              fontSize: "12.5px",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            <Mail size={13} /> Contact Support
          </a>
        </div>
      )}
    </aside>
  );
}
