"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { Capacitor } from "@capacitor/core";
import { Download, X } from "lucide-react";

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
declare global {
  interface Window { __dovrixaInstall?: InstallPromptEvent | null }
}

const READY_EVENT = "dovrixa-install-ready"; // fired by the inline script in layout.tsx
const OPEN_EVENT = "dovrixa-install-open";
const DISMISS_KEY = "dovrixa_install_dismissed_at";
const DISMISS_MS = 14 * 24 * 60 * 60 * 1000;
const POPUP_DELAY_MS = 4_000;

function subscribe(onChange: () => void) {
  window.addEventListener(READY_EVENT, onChange);
  window.addEventListener("appinstalled", onChange);
  return () => {
    window.removeEventListener(READY_EVENT, onChange);
    window.removeEventListener("appinstalled", onChange);
  };
}

/** Already running as an app: installed web app, Android app, or the desktop bridge. */
function insideApp() {
  return window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
    || Capacitor.isNativePlatform()
    || /Electron/i.test(navigator.userAgent);
}

function installSteps() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
    return "Tap the Share button, then “Add to Home Screen”.";
  }
  if (/Android/i.test(ua)) return "Open the browser menu (⋮), then tap “Install app” or “Add to Home screen”.";
  return "Open this page in Chrome or Edge, then choose “Install Dovrixa” from the browser menu.";
}

function recentlyDismissed() {
  try { return Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < DISMISS_MS; } catch { return false; }
}

/** "Get the app" button for the site header. Hidden when already inside the app. */
export function GetAppButton() {
  const visible = useSyncExternalStore(subscribe, () => !insideApp(), () => true);
  if (!visible) return null;
  return (
    <button type="button" className="get-app-button" aria-label="Get the app" onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
      <Download size={15} /> <span><span className="get-app-long">Get the </span>app</span>
    </button>
  );
}

export default function InstallApp() {
  const pathname = usePathname();
  const canPrompt = useSyncExternalStore(subscribe, () => Boolean(window.__dovrixaInstall), () => false);
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState("");
  const quietPage = pathname.startsWith("/admin") || pathname.startsWith("/chat") || pathname === "/verify-otp" || pathname === "/reset-password";

  const install = useCallback(async () => {
    const event = window.__dovrixaInstall;
    if (!event) {
      setSteps(installSteps());
      return;
    }
    window.__dovrixaInstall = null; // the browser allows one use per event
    await event.prompt();
    const { outcome } = await event.userChoice;
    window.dispatchEvent(new Event(READY_EVENT));
    if (outcome === "accepted") setOpen(false);
  }, []);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, show);
    window.addEventListener("appinstalled", () => setOpen(false), { once: true });
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);

  useEffect(() => {
    if (quietPage || insideApp() || recentlyDismissed()) return;
    const timer = window.setTimeout(() => setOpen(true), POPUP_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [quietPage]);

  function close() {
    setOpen(false);
    setSteps("");
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* private mode */ }
  }

  if (!open || quietPage) return null;
  return (
    <aside className="install-popup" aria-label="Get the Dovrixa app">
      <button type="button" className="install-close" onClick={close} aria-label="Close"><X size={16} /></button>
      <Image src="/brand/app-icon-192.png" alt="" width={52} height={52} unoptimized />
      <div className="install-copy">
        <strong>Get the Dovrixa app</strong>
        <p>{steps || "Open your team and AI chat from your home screen or desktop. Free, with no file to download."}</p>
        {!steps && (
          <button type="button" className="install-action" onClick={() => void install()}>
            <Download size={15} /> {canPrompt ? "Install app" : "How to install"}
          </button>
        )}
      </div>
    </aside>
  );
}
