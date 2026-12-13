"use client";

import { useEffect, useState } from "react";
import { CircleHelp, Hand, MessageSquareText, X } from "lucide-react";
import type { AlertDestination, Alerts } from "./useAlerts";

type Row = {
  key: string;
  kind: "hand" | "question" | "message";
  who: string;
  label: string;
  text: string;
  at: string;
  to: AlertDestination;
  signalId?: string;
  messageIds?: string[];
};

/** Message popups close by themselves; raised hands and questions stay until closed or answered. */
const MESSAGE_POPUP_MS = 8_000;

/** Small popup floating over the top bar. Shows the newest alert; the rest open with "more". */
export default function AlertsBar({ alerts, viewing, onOpen, onDismissSignal }: {
  alerts: Alerts;
  /** The chat on screen now; its new messages need no strip. */
  viewing: AlertDestination | null;
  onOpen: (to: AlertDestination) => void;
  onDismissSignal: (id: string) => void;
}) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState(false);

  const rows: Row[] = alerts.signals.map((signal) => ({
    key: signal.id,
    kind: signal.kind,
    who: `${signal.name} (${signal.role})`,
    label: signal.kind === "question" ? "has a question" : "raised a hand",
    text: signal.text,
    at: signal.createdAt,
    to: { channel: "private", agentId: signal.agentId },
    signalId: signal.id,
  }));

  const signalAgents = new Set(alerts.signals.map((signal) => signal.agentId));
  const chats = new Map<string, Row>();
  for (const message of alerts.latest) {
    const isBoard = message.channel === "board";
    if (hidden.has(message.id)) continue;
    if (isBoard ? viewing?.channel === "board" : viewing?.channel === "private" && viewing.agentId === message.agentId) continue;
    if (!isBoard && signalAgents.has(message.agentId)) continue;
    const key = isBoard ? "board" : message.agentId;
    const existing = chats.get(key);
    if (existing) { existing.messageIds!.push(message.id); continue; }
    const total = isBoard ? alerts.board : alerts.ai[message.agentId] ?? 1;
    chats.set(key, {
      key,
      kind: "message",
      who: `${message.name} (${message.role})`,
      label: `${isBoard ? "in Team group" : "sent a message"}${total > 1 ? ` · ${total} new` : ""}`,
      text: message.preview,
      at: message.createdAt,
      to: isBoard ? { channel: "board" } : { channel: "private", agentId: message.agentId },
      messageIds: [message.id],
    });
  }
  rows.push(...chats.values());
  rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const front = rows[0];
  const autoCloseIds = !expanded && front?.messageIds ? front.messageIds.join(",") : "";
  useEffect(() => {
    if (!autoCloseIds) return;
    const timer = window.setTimeout(() => setHidden((value) => new Set([...value, ...autoCloseIds.split(",")])), MESSAGE_POPUP_MS);
    return () => window.clearTimeout(timer);
  }, [autoCloseIds]);

  if (!front) return null;
  const showAll = expanded && rows.length > 1;
  const visible = showAll ? rows : [front];
  return (
    <div className="alerts-bar" role="status" aria-live="polite">
      {visible.map((row) => (
        <div key={row.key} className={`alert-row ${row.kind}`}>
          <button type="button" className="alert-main" onClick={() => { setExpanded(false); onOpen(row.to); }}>
            <span className="alert-icon">{row.kind === "hand" ? <Hand size={18} /> : row.kind === "question" ? <CircleHelp size={18} /> : <MessageSquareText size={18} />}</span>
            <span className="alert-copy">
              <span className="alert-title"><strong>{row.who}</strong> {row.label}</span>
              <span className="alert-text">{row.text}</span>
            </span>
            <span className="alert-action">{row.signalId ? "Reply" : "Open"}</span>
          </button>
          <button
            type="button"
            className="alert-close"
            aria-label={`Dismiss ${row.who}`}
            onClick={() => row.signalId ? onDismissSignal(row.signalId) : setHidden((value) => new Set([...value, ...(row.messageIds ?? [])]))}
          >
            <X size={15} />
          </button>
        </div>
      ))}
      {rows.length > 1 && (
        <button type="button" className="alerts-more" onClick={() => setExpanded((value) => !value)}>
          {showAll ? "Show less" : `${rows.length - 1} more`}
        </button>
      )}
    </div>
  );
}
