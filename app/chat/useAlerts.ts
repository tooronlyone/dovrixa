"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";

export type AlertSignal = { id: string; agentId: string; kind: "hand" | "question"; name: string; role: string; text: string; createdAt: string };
export type AlertMessage = { id: string; agentId: string; name: string; role: string; channel: "board" | "private"; preview: string; createdAt: string };
export type Alerts = {
  board: number;
  ai: Record<string, number>;
  people: Record<string, number>;
  signals: AlertSignal[];
  latest: AlertMessage[];
};
export type AlertDestination = { channel: "board" } | { channel: "private"; agentId: string };

const EMPTY: Alerts = { board: 0, ai: {}, people: {}, signals: [], latest: [] };
const ACTIVE_POLL_MS = 5_000;
const HIDDEN_POLL_MS = 10_000;
const CHANNEL_ID = "ai-messages";

/** True while the person is really looking at the page: only then do messages count as read. */
export function isWatching() {
  return document.visibilityState === "visible" && document.hasFocus();
}

function numericId(id: string) {
  return Math.abs([...id].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) | 0, 7)) || 1;
}

async function showSystemNotification(id: string, title: string, body: string, destination: AlertDestination, open: (to: AlertDestination) => void) {
  try {
    if (Capacitor.isNativePlatform()) {
      await LocalNotifications.schedule({ notifications: [{ id: numericId(id), title, body, channelId: CHANNEL_ID, extra: destination }] });
      return;
    }
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    let notification: Notification;
    try {
      notification = new Notification(title, { body, tag: id, icon: "/brand/app-icon-192.png" });
    } catch {
      // Phones only allow notifications through a service worker.
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(title, { body, tag: id, icon: "/brand/app-icon-192.png", data: destination });
      return;
    }
    notification.onclick = () => {
      window.focus();
      // The desktop app watches this hash to bring its own window to the front.
      window.history.replaceState(window.history.state, "", `#alert-${Date.now()}`);
      open(destination);
      notification.close();
    };
  } catch { /* Notifications are optional; chat must keep working without them. */ }
}

export function useAlerts(onOpen: (to: AlertDestination) => void) {
  const [alerts, setAlerts] = useState<Alerts>(EMPTY);
  const [canAsk, setCanAsk] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const openRef = useRef(onOpen);
  useEffect(() => { openRef.current = onOpen; }, [onOpen]);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/alerts", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as Alerts;
      setAlerts(data);

      const firstLoad = seen.current === null;
      const known = seen.current ?? new Set<string>();
      seen.current = known;
      const notify = !firstLoad && !isWatching();
      const open = (to: AlertDestination) => openRef.current(to);
      for (const signal of data.signals) {
        if (known.has(signal.id)) continue;
        known.add(signal.id);
        const title = signal.kind === "question" ? `❓ ${signal.name} (${signal.role}) has a question` : `✋ ${signal.name} (${signal.role}) raised a hand`;
        if (notify) void showSystemNotification(signal.id, title, signal.text, { channel: "private", agentId: signal.agentId }, open);
      }
      for (const message of data.latest) {
        if (known.has(message.id)) continue;
        known.add(message.id);
        // A raised hand also arrives as a private message; it was announced above.
        if (!notify || (message.channel === "private" && /^(✋|❓)/.test(message.preview))) continue;
        const title = `${message.name} (${message.role})${message.channel === "board" ? " in Team group" : ""}`;
        void showSystemNotification(message.id, title, message.preview, message.channel === "board" ? { channel: "board" } : { channel: "private", agentId: message.agentId }, open);
      }
    } catch { /* offline: try again on the next poll */ }
  }, []);

  useEffect(() => {
    let timer = 0;
    let stopped = false;
    const loop = async () => {
      await refresh();
      if (!stopped) timer = window.setTimeout(loop, document.visibilityState === "visible" ? ACTIVE_POLL_MS : HIDDEN_POLL_MS);
    };
    timer = window.setTimeout(loop, 0);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => { stopped = true; window.clearTimeout(timer); window.removeEventListener("focus", onFocus); };
  }, [refresh]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      const timer = window.setTimeout(() => setCanAsk("Notification" in window && Notification.permission === "default"), 0);
      const workers = "serviceWorker" in navigator ? navigator.serviceWorker : null;
      const onMessage = (event: MessageEvent) => {
        if (event.data?.type === "open-alert" && event.data.destination) openRef.current(event.data.destination as AlertDestination);
      };
      void workers?.register("/sw.js").catch(() => null);
      workers?.addEventListener("message", onMessage);
      return () => { window.clearTimeout(timer); workers?.removeEventListener("message", onMessage); };
    }
    let remove: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        let permission = await LocalNotifications.checkPermissions();
        if (permission.display.startsWith("prompt")) permission = await LocalNotifications.requestPermissions();
        if (permission.display !== "granted") return;
        await LocalNotifications.createChannel({ id: CHANNEL_ID, name: "AI messages", description: "Messages, raised hands and questions from your AI team", importance: 5, visibility: 0, vibration: true });
        const handle = await LocalNotifications.addListener("localNotificationActionPerformed", (event) => {
          const to = event.notification.extra as AlertDestination | undefined;
          if (to?.channel) openRef.current(to);
        });
        if (cancelled) void handle.remove(); else remove = () => void handle.remove();
      } catch { /* optional */ }
    })();
    return () => { cancelled = true; remove?.(); };
  }, []);

  const patch = useCallback(async (body: Record<string, string>) => {
    await fetch("/api/alerts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  }, []);

  const markBoardRead = useCallback(async () => {
    setAlerts((value) => ({ ...value, board: 0, latest: value.latest.filter((m) => m.channel !== "board") }));
    await patch({ action: "read_board" });
  }, [patch]);

  const dismissSignal = useCallback(async (id: string) => {
    setAlerts((value) => ({ ...value, signals: value.signals.filter((s) => s.id !== id) }));
    await patch({ action: "dismiss", id });
  }, [patch]);

  const askPermission = useCallback(async () => {
    const result = await Notification.requestPermission();
    setCanAsk(result === "default");
  }, []);

  return { alerts, refresh, markBoardRead, dismissSignal, canAsk, askPermission };
}
