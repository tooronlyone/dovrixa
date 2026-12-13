"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { MAX_FILE_SIZE, attachmentMime, validAttachment, validSignature } from '@/lib/attachments';
import { forgetUpload, uploadFile } from '@/lib/upload-client';
import { compareMessages, historyPageSize } from '@/lib/chat-history';
import CameraCapture, { profilePhoto } from './CameraCapture';
import EmojiPanel from './EmojiPanel';
import { SupportApp } from '@/lib/native';
import { FormattedMessage } from '@/components/FormattedMessage';
import { ArrowLeft, Camera, Copy, Pencil, Check, CheckCheck, Download, FileText, LogOut, MessageCircle, Mic, MoreHorizontal, Paperclip, Send, Settings, SmilePlus, Square, X } from "lucide-react";

type ChatUser = { id: string; displayName: string; email: string; avatarColor: string; avatarUrl?: string | null };
type ChatReaction = { id: string; messageId: string; userId: string; emoji: string };
type ChatMessage = { id: string; senderId: string; receiverId: string; kind: string; content: string; createdAt: string; updatedAt: string; editedAt?: string | null; readAt: string | null; reactions: ChatReaction[] };
type AttachmentPayload = { name: string; mime: string; size: number; data: string; fileId?: string; caption?: string };
type Presence = { online: boolean; lastActiveAt: string | null };

const REACTION_OPTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

function fileSizeLabel(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function parseAttachment(content: string): AttachmentPayload | null {
  try {
    const value = JSON.parse(content) as AttachmentPayload;
    if (!validAttachment(value, value.mime?.startsWith('image/') ? 'image' : 'file')) return null;
    return value;
  } catch {
    return null;
  }
}

function initials(name: string) {
  return name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
}

function timeLabel(date: string) {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(date));
}

function presenceLabel(presence: Presence) {
  if (presence.online) return "Active now";
  if (!presence.lastActiveAt) return "Offline";
  const lastSeen = new Date(presence.lastActiveAt);
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - lastSeen.getTime()) / 60_000));
  if (elapsedMinutes < 1) return "Last seen just now";
  if (elapsedMinutes < 60) return `Last seen ${elapsedMinutes}m ago`;
  const today = new Date();
  if (lastSeen.toDateString() === today.toDateString()) return `Last seen ${timeLabel(presence.lastActiveAt)}`;
  return `Last seen ${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(lastSeen)}`;
}

function notificationPreview(message: ChatMessage) {
  if (message.kind === "audio") return "Voice note";
  if (message.kind === "image") return "Sent an image";
  if (message.kind === "file") {
    const file = parseAttachment(message.content);
    return file ? `Sent ${file.name}` : "Sent a file";
  }
  return message.content.length > 140 ? `${message.content.slice(0, 137)}…` : message.content;
}

function notificationId(messageId: string) {
  let hash = 0;
  for (let index = 0; index < messageId.length; index += 1) hash = ((hash << 5) - hash + messageId.charCodeAt(index)) | 0;
  return Math.max(1, Math.abs(hash));
}

export default function ChatShell({ currentUser: initialUser, partner: initialPartner }: { currentUser: ChatUser; partner: ChatUser }) {
  const [currentUser, setCurrentUser] = useState(initialUser);
  const [partner, setPartner] = useState(initialPartner);
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [initialError, setInitialError] = useState('');
  const oldestLoadedId = useRef<string | null>(null);
  const beforeCursor = useRef<string | null>(null);
  const olderInFlight = useRef(false);
  const lastPageMs = useRef<number | undefined>(undefined);
  const nextChanges = useRef<{ time: string; id: string } | null>(null);
  const syncBatchStarted = useRef<string | null>(null);
  const historyAnchor = useRef<{ id: string; offset: number } | null>(null);
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const uploadAbort = useRef<AbortController | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [emojiOrder, setEmojiOrder] = useState(REACTION_OPTIONS);
  const [editing, setEditing] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const firstScroll = useRef(true);
  const followLatest = useRef(true);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number; held: boolean } | null>(null);
  const lastTap = useRef({ id: '', time: 0 });
  const [presence, setPresence] = useState<Presence>({ online: false, lastActiveAt: null });
  const [reactionPicker, setReactionPicker] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chunksRef = useRef<Blob[]>([]);
  const initialLoad = useRef(true);
  const syncInFlight = useRef(false);
  const lastSyncAt = useRef<string | null>(null);
  const knownMessageIds = useRef(new Set<string>());
  const nativeNotificationsReady = useRef(false);

  function pageLimit() {
    const connection = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean } }).connection;
    return historyPageSize(connection, lastPageMs.current);
  }
  const fetchPage = useCallback(async (query: URLSearchParams) => {
    query.set("partner", initialPartner.id);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(`/api/messages?${query}`, { cache:'no-store', signal:controller.signal });
      if (response.status === 401) { router.push('/login'); router.refresh(); throw new Error('Please sign in again.'); }
      if (!response.ok) throw new Error('Messages could not load. Please retry.');
      return await response.json();
    } finally { clearTimeout(timeout); }
  }, [router, initialPartner.id]);

  useEffect(() => {
    const restore = setTimeout(() => { try { const saved = JSON.parse(localStorage.getItem(`reaction-order-${initialUser.id}`) || 'null'); if (Array.isArray(saved) && saved.length && saved.length <= 8 && saved.every(e => typeof e === 'string' && e.length <= 64)) setEmojiOrder([...new Set(saved)]); } catch {} }, 0);
    let stopped = false;
    async function profiles() {
      try { const response = await fetch('/api/profile', { cache: 'no-store' }); if (!response.ok) return; const data = await response.json(); if (!stopped) { const me = data.profiles.find((p: ChatUser) => p.id === initialUser.id); const other = data.profiles.find((p: ChatUser) => p.id === initialPartner.id); if(me) setCurrentUser(me); if(other) setPartner(other); } } catch {}
    }
    const timer = setInterval(profiles, 30000);
    return () => { stopped = true; clearTimeout(restore); clearInterval(timer); uploadAbort.current?.abort(); if(press.current) clearTimeout(press.current.timer); };
  }, [initialUser.id, initialPartner.id]);
  function reorderEmojis(order: string[]) { setEmojiOrder(order); try { localStorage.setItem(`reaction-order-${currentUser.id}`, JSON.stringify(order)); } catch {} }

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;
    const enableNotifications = async () => {
      try {
        let permission = await LocalNotifications.checkPermissions();
        if (permission.display === "prompt" || permission.display === "prompt-with-rationale") {
          permission = await LocalNotifications.requestPermissions();
        }
        if (permission.display !== "granted" || cancelled) return;
        await LocalNotifications.createChannel({
          id: "messages",
          name: "Chat messages",
          description: "Notifications for new D-HAG Support messages",
          importance: 5,
          visibility: 1,
          vibration: true,
        });
        nativeNotificationsReady.current = true;
      } catch { /* Notifications remain optional if Android denies access. */ }
    };
    void enableNotifications();
    return () => { cancelled = true; };
  }, []);

  const notifyIncomingMessage = useCallback(async (message: ChatMessage) => {
    if (document.visibilityState === "visible") return;
    const body = notificationPreview(message);
    try {
      if (Capacitor.isNativePlatform() && nativeNotificationsReady.current) {
        await LocalNotifications.schedule({ notifications: [{
          id: notificationId(message.id),
          title: partner.displayName,
          body,
          channelId: "messages",
          schedule: { at: new Date(Date.now() + 100) },
          extra: { messageId: message.id },
        }] });
      } else if ("Notification" in window && Notification.permission === "granted") {
        new Notification(partner.displayName, { body, tag: message.id });
      }
    } catch { /* A denied notification must never interrupt chat syncing. */ }
  }, [partner.displayName]);

  const loadMessages = useCallback(async () => {
    if (syncInFlight.current) return;
    syncInFlight.current = true;
    try {
      const query = new URLSearchParams();
      query.set('limit', String(pageLimit()));
      if (lastSyncAt.current) query.set("since", lastSyncAt.current);
      if (oldestLoadedId.current) query.set('from', oldestLoadedId.current);
      if (nextChanges.current) { query.set('afterTime',nextChanges.current.time); query.set('afterId',nextChanges.current.id); }
      if (document.visibilityState !== "visible") query.set("passive", "1");
      const started = performance.now();
      const data = await fetchPage(query);
      if (initialLoad.current) lastPageMs.current = performance.now()-started;
      if (data.nextChanges) {
        syncBatchStarted.current ??= data.syncAt;
        nextChanges.current = data.nextChanges;
      } else {
        lastSyncAt.current = syncBatchStarted.current || data.syncAt || lastSyncAt.current;
        syncBatchStarted.current = null;
        nextChanges.current = null;
      }
      const serverMessages = data.messages as ChatMessage[];
      if (data.full) {
        oldestLoadedId.current = data.beforeCursor;
        beforeCursor.current = data.beforeCursor;
        setHasOlder(data.hasMore);
      } else if (!oldestLoadedId.current && serverMessages.length) oldestLoadedId.current = data.beforeCursor;
      if (!initialLoad.current) {
        serverMessages
          .filter((message) => message.senderId !== currentUser.id && !knownMessageIds.current.has(message.id))
          .forEach((message) => { void notifyIncomingMessage(message); });
      }
      serverMessages.forEach((message) => knownMessageIds.current.add(message.id));
      setMessages((previous) => {
        const pendingMessages = previous.filter((message) => message.id.startsWith("temp-"));
        const confirmedMessages = data.full
          ? serverMessages
          : (() => {
              const merged = new Map(previous.filter((message) => !message.id.startsWith("temp-")).map((message) => [message.id, message]));
              serverMessages.forEach((message) => { const existing=merged.get(message.id); if(!existing || Date.parse(message.updatedAt)>=Date.parse(existing.updatedAt)) merged.set(message.id, message); });
              return [...merged.values()];
            })();
        const nextMessages = [...confirmedMessages, ...pendingMessages]
          .sort(compareMessages);
        const unchanged = previous.length === nextMessages.length && previous.every((message, index) => {
          const next = nextMessages[index];
          const currentReactions = (message.reactions ?? []).map((reaction) => `${reaction.userId}:${reaction.emoji}`).sort().join("|");
          const nextReactions = (next?.reactions ?? []).map((reaction) => `${reaction.userId}:${reaction.emoji}`).sort().join("|");
          return message.id === next?.id && message.content === next?.content && message.editedAt === next?.editedAt && message.readAt === next?.readAt && currentReactions === nextReactions;
        });
        return unchanged ? previous : nextMessages;
      });
      setPresence(data.presence ?? { online: false, lastActiveAt: null });
      if (initialLoad.current) {
        initialLoad.current = false;
        setLoadingInitial(false);
        setInitialError('');
      }
    } catch { if(initialLoad.current) setInitialError('Connection is slow or unavailable. Retrying…'); }
    finally { syncInFlight.current = false; }
  }, [currentUser.id, notifyIncomingMessage, fetchPage]);

  async function loadOlderMessages() {
    if (initialLoad.current || olderInFlight.current || !hasOlder || !beforeCursor.current) return;
    olderInFlight.current = true; setHistoryLoading(true); setHistoryError('');
    followLatest.current = false;
    try {
      const query=new URLSearchParams({ before:beforeCursor.current, limit:String(pageLimit()) });
      if(document.hidden) query.set('passive','1');
      const started=performance.now();
      const data=await fetchPage(query);
      lastPageMs.current=performance.now()-started;
      const older=data.messages as ChatMessage[];
      // Capture a visible row immediately before inserting history, so concurrent
      // incoming messages or user scrolling during the request cannot move it.
      const container=scrollRef.current;
      if(container) {
        const top=container.getBoundingClientRect().top;
        const row=Array.from(container.querySelectorAll<HTMLElement>('[data-message-id]')).find(el=>el.getBoundingClientRect().bottom>top);
        if(row) historyAnchor.current={id:row.dataset.messageId!,offset:row.getBoundingClientRect().top-top};
      }
      older.forEach(message=>knownMessageIds.current.add(message.id));
      beforeCursor.current=data.beforeCursor;
      if(data.beforeCursor) oldestLoadedId.current=data.beforeCursor;
      setHasOlder(data.hasMore);
      setMessages(previous=>{
        const merged=new Map(previous.map(message=>[message.id,message]));
        older.forEach(message=>{const existing=merged.get(message.id);if(!existing || Date.parse(message.updatedAt)>=Date.parse(existing.updatedAt)) merged.set(message.id,message);});
        return [...merged.values()].sort(compareMessages);
      });
    } catch { setHistoryError('Older messages could not load. Tap to retry.'); }
    finally { olderInFlight.current=false;setHistoryLoading(false); }
  }

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    const poll = async () => {
      await loadMessages();
      if (!stopped) timer = window.setTimeout(poll, document.visibilityState === "visible" ? 150 : 2500);
    };
    timer = window.setTimeout(poll, 0);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") loadMessages();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [loadMessages]);

  useLayoutEffect(() => {
    if (!messages.length || !scrollRef.current) return;
    if(historyAnchor.current) {
      const anchor=historyAnchor.current; historyAnchor.current=null;
      const row=scrollRef.current.querySelector<HTMLElement>(`[data-message-id="${anchor.id}"]`);
      if(row) scrollRef.current.scrollTop+=row.getBoundingClientRect().top-scrollRef.current.getBoundingClientRect().top-anchor.offset;
      return;
    }
    if (firstScroll.current || followLatest.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    firstScroll.current = false;
  }, [messages.length, hasOlder]);
  useEffect(() => {
    if (!contentRef.current) return;
    const observer = new ResizeObserver(() => { if (followLatest.current && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; });
    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, []);

  async function sendMessage(content: string, kind: "text" | "audio" | "image" | "file") {
    if (!content) return;
    setError("");
    followLatest.current = true;
    const temporaryId = `temp-${Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')}`;
    const optimisticMessage: ChatMessage = {
      id: temporaryId,
      senderId: currentUser.id,
      receiverId: partner.id,
      kind,
      content,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      readAt: null,
      reactions: [],
    };
    setMessages((previous) => [...previous, optimisticMessage]);
    setText("");
    if (kind === "image" || kind === "file") {
      setAttachment(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
    try {
      const response = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, kind, receiverId: partner.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Message could not be sent.");
      setMessages((previous) => [...previous.filter((message) => message.id !== temporaryId && message.id !== data.message.id), data.message]
        .sort(compareMessages));
    } catch (err) {
      setMessages((previous) => previous.filter((message) => message.id !== temporaryId));
      setError(err instanceof Error ? err.message : "Message could not be sent.");
      if (kind === 'text') setText(previous => previous || content);
      return false;
    }
    return true;
  }

  async function submit(e: React.SyntheticEvent) {
    e.preventDefault();
    textareaRef.current?.focus({ preventScroll: true });
    if (uploadAbort.current || savingEdit) return;
    if (editing) {
      if (!text.trim()) return;
      setSavingEdit(true);
      try {
        const response = await fetch(`/api/messages/${editing}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: text }) });
        const data = await response.json(); if (!response.ok) throw new Error(data.error);
        setEditing(null); setText(''); await loadMessages();
      } catch (err) { setError(err instanceof Error ? err.message : 'Edit failed'); }
      finally { setSavingEdit(false); }
      return;
    }
    if (attachment) {
      const file = attachment;
      const caption = text.trim();
      const controller = new AbortController(); uploadAbort.current = controller; setUploadProgress(0); setError('');
      try {
        const uploaded = await uploadFile(file, controller.signal, setUploadProgress);
        const sent = await sendMessage(JSON.stringify({ ...uploaded, caption: caption || undefined }), uploaded.mime.startsWith('image/') ? 'image' : 'file');
        if (sent) await forgetUpload(file);
        else { setAttachment(file); setText(caption); }
      } catch (err) { setError(controller.signal.aborted ? 'Upload paused. The file is still selected; tap send to resume.' : err instanceof Error ? `${err.message}. Saved chunks will resume when you try again.` : 'Upload paused. Tap send to resume saved chunks.'); }
      finally { uploadAbort.current = null; setUploadProgress(null); }
      return;
    }
    sendMessage(text.trim(), "text");
  }

  async function selectFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    await chooseFile(file);
    event.target.value = '';
  }
  async function chooseFile(file: File) {
    setError('');
    if (!file.size || file.size > MAX_FILE_SIZE) {
      setError("Choose a file between 1 byte and 500 MB.");
      return;
    }
    const mime = attachmentMime(file.name);
    if (!mime) {
      setError("This file type is not allowed for security reasons.");
      return;
    }
    try {
      const bytes = new Uint8Array(await file.slice(0,24).arrayBuffer());
      if (!validSignature(file.name, String.fromCharCode(...bytes))) throw new Error('This file does not match its extension.');
      setAttachment(file);
    } catch (err) { setError(err instanceof Error ? err.message : 'Cannot read file'); }
  }

  function removeAttachment() {
    setAttachment(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function reactToMessage(messageId: string, emoji: string, action = 'toggle') {
    if (messageId.startsWith('temp-')) return;
    setError("");
    try {
      const response = await fetch(`/api/messages/${messageId}/reactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emoji, action }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Reaction could not be saved.");
      setReactionPicker(null);
      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reaction could not be saved.");
    }
  }

  function pressStart(e: React.PointerEvent, message: ChatMessage) {
    if ((e.target as HTMLElement).closest('button,a,audio,video') || message.id.startsWith('temp-')) return;
    const state = { x: e.clientX, y: e.clientY, held: false, timer: setTimeout(() => { state.held = true; setReactionPicker(message.id); }, 450) };
    press.current = state;
  }
  function pressCancel() { if (press.current) clearTimeout(press.current.timer); press.current = null; }
  function pressEnd(e: React.PointerEvent, message: ChatMessage) {
    const state = press.current; pressCancel();
    if (!state || state.held || e.pointerType === 'mouse') return;
    if (lastTap.current.id === message.id && Date.now() - lastTap.current.time < 320) { void reactToMessage(message.id,emojiOrder[0],'set'); lastTap.current = { id:'', time:0 }; }
    else lastTap.current = { id:message.id, time:Date.now() };
  }
  async function copyMessage(message: ChatMessage) {
    const content = message.kind === 'text' ? message.content : parseAttachment(message.content)?.caption || parseAttachment(message.content)?.name || '';
    try { await navigator.clipboard.writeText(content); } catch {
      const input = document.createElement('textarea'); input.value=content; document.body.appendChild(input); input.select(); const ok=document.execCommand('copy'); input.remove(); if(!ok) setError('Copy is unavailable. Select the message text to copy it.');
    }
  }

  async function toggleRecording() {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        setRecording(false);
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size > 3_500_000) {
          setError("Voice note is too large. Please keep it under about 2 minutes.");
          return;
        }
        const reader = new FileReader();
        reader.onloadend = () => sendMessage(String(reader.result), "audio");
        reader.readAsDataURL(blob);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError("Microphone access was denied or is not available in this browser.");
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <main className="chat-page">
      <div className="chat-app">
        <aside className="sidebar">
          <div className="sidebar-top"><Image src="/icon.svg" alt="Dovrixa" width={42} height={42} unoptimized /><div className="sidebar-brand"><strong>Founder DM</strong><span>Hassan & Mansoor only</span></div></div>
          <button className="back-to-board" onClick={() => router.push("/chat")}><ArrowLeft size={16} /> Back to boardroom</button>
          <div className="sidebar-label">Private conversation</div>
          <div className="contact-card">
            <div className={`avatar ${partner.avatarColor === "coral" ? "coral" : ""}`}>{partner.avatarUrl ? <Image src={partner.avatarUrl} alt="Profile" width={44} height={44} unoptimized /> : initials(partner.displayName)}{presence.online && <i className="online-dot" />}</div>
            <div className="contact-info"><strong>{partner.displayName}</strong><span className={presence.online ? "status-online" : ""}>{presenceLabel(presence)}</span></div>
            <MoreHorizontal size={17} color="#86938f" />
          </div>
          <div className="sidebar-bottom">
            <div className="profile-mini">
              <div className={`avatar ${currentUser.avatarColor === "coral" ? "coral" : ""}`}>{currentUser.avatarUrl ? <Image src={currentUser.avatarUrl} alt="Your profile" width={44} height={44} unoptimized /> : initials(currentUser.displayName)}</div>
              <div className="me"><strong>{currentUser.displayName}</strong><span>{currentUser.email}</span></div>
              <button className="icon-button" aria-label="Open settings" onClick={() => setSettingsOpen(true)}><Settings size={17} /></button>
            </div>
          </div>
        </aside>

        <section className="chat-main">
          <header className="chat-header">
            <button className="header-action mobile-sidebar-button" onClick={() => router.push("/chat")} aria-label="Back to boardroom"><ArrowLeft size={19} /></button>
            <div className={`avatar ${partner.avatarColor === "coral" ? "coral" : ""}`}>{partner.avatarUrl ? <Image src={partner.avatarUrl} alt="Profile" width={44} height={44} unoptimized /> : initials(partner.displayName)}{presence.online && <i className="online-dot" />}</div>
            <div className="chat-header-copy"><strong>{partner.displayName}</strong><span className={presence.online ? "active" : "offline"}>{presence.online ? "● " : ""}{presenceLabel(presence)}</span></div>
            <button className="header-action" aria-label="Chat information" onClick={() => setSettingsOpen(true)}><Settings size={18} /></button>
          </header>

          <div className="messages" ref={scrollRef} onScroll={() => { const el = scrollRef.current; if(el) { followLatest.current = el.scrollHeight-el.scrollTop-el.clientHeight<100; if(el.scrollTop<120 && !firstScroll.current && !historyError) void loadOlderMessages(); } }}>
            <div className="messages-inner" ref={contentRef}>
              {hasOlder && <button type="button" className="load-history" disabled={historyLoading} onClick={() => void loadOlderMessages()}>{historyLoading ? 'Loading earlier messages…' : historyError || 'Load earlier messages'}</button>}
              {loadingInitial && <div className="empty-chat" role="status"><p>{initialError || 'Loading latest messages…'}</p>{initialError && <button type="button" className="load-history" onClick={() => void loadMessages()}>Retry now</button>}</div>}
              {messages.length > 0 && <div className="day-divider"><span>Conversation</span></div>}
              {!loadingInitial && messages.length === 0 && (
                <div className="empty-chat"><div className="empty-icon"><MessageCircle size={25} /></div><h3>Start your founder chat</h3><p>This personal conversation is separate from the AI Executive Board and visible only to Hassan and Mansoor.</p></div>
              )}
              {messages.map((message) => {
                const mine = message.senderId === currentUser.id;
                const pending = message.id.startsWith("temp-");
                const groupedReactions = Object.entries((message.reactions ?? []).reduce<Record<string, ChatReaction[]>>((groups, reaction) => {
                  (groups[reaction.emoji] ??= []).push(reaction);
                  return groups;
                }, {}));
                return (
                  <div className={`message-row ${mine ? "mine" : ""}`} key={message.id} data-message-id={message.id}>
                    <div className="message-bubble"
                      onPointerDown={e => pressStart(e,message)}
                      onPointerMove={e => { if(press.current && Math.hypot(e.clientX-press.current.x,e.clientY-press.current.y)>10) pressCancel(); }}
                      onPointerUp={e => pressEnd(e,message)} onPointerCancel={pressCancel}
                      onDoubleClick={e => { if (!(e.target as HTMLElement).closest('button,a,audio,video')) void reactToMessage(message.id,emojiOrder[0],'set'); }}
                      onContextMenu={e => { if (!(e.target as HTMLElement).closest('a,audio,video')) { e.preventDefault(); if(!pending) setReactionPicker(message.id); } }}>
                      {message.kind === "audio" ? (
                        <div className="voice-message"><Mic size={16} /><audio controls preload="metadata" src={message.content}>Your browser does not support audio.</audio></div>
                      ) : message.kind === "image" || message.kind === "file" ? (
                        <AttachmentMessage kind={message.kind} content={message.content} />
                      ) : <FormattedMessage text={message.content} />}
                      {groupedReactions.length > 0 && (
                        <div className="message-reactions">
                          {groupedReactions.map(([emoji, reactions]) => (
                            <button
                              type="button"
                              className={`reaction-chip ${reactions.some((reaction) => reaction.userId === currentUser.id) ? "mine-reacted" : ""}`}
                              key={emoji}
                              onClick={() => reactToMessage(message.id, emoji)}
                              aria-label={`React with ${emoji}`}
                            >
                              <span>{emoji}</span>{reactions.length > 1 && <small>{reactions.length}</small>}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="message-meta">
                        <span>{timeLabel(message.createdAt)}</span>
                        {message.editedAt && <span>Edited</span>}
                        {mine && (pending ? <span className="sending-status">Sending…</span> : message.readAt ? <><CheckCheck size={12} /><span>Seen</span></> : <><Check size={12} /><span>Not seen yet</span></>)}
                        {!pending && <button type="button" className="reaction-trigger" onClick={() => setReactionPicker(reactionPicker === message.id ? null : message.id)} aria-label="React to message"><SmilePlus size={13} /></button>}
                        {message.kind !== 'audio' && <button type="button" className="reaction-trigger" onClick={() => copyMessage(message)} aria-label="Copy message"><Copy size={13} /></button>}
                        {mine && !pending && message.kind === 'text' && <button type="button" className="reaction-trigger" disabled={uploadProgress !== null} onClick={() => { setEditing(message.id); setText(message.content); removeAttachment(); textareaRef.current?.focus(); }} aria-label="Edit message"><Pencil size={13} /></button>}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>
          </div>

          <div className="composer-wrap">
            {editing && <div className="selected-file"><span>Editing message</span><button type="button" onClick={() => { setEditing(null); setText(''); }} aria-label="Cancel edit"><X size={16} /></button></div>}
            {error && <div className="error-box" style={{ maxWidth: 900, margin: "0 auto 8px" }}>{error}</div>}
            {attachment && (
              <div className="selected-file">
                <div className="selected-file-icon"><FileText size={19} /></div>
                <div className="selected-file-copy"><strong>{attachment.name}</strong><span>{fileSizeLabel(attachment.size)} · {uploadProgress === null ? 'ready to send · max 500 MB' : `Uploading ${uploadProgress}% · resumable`}</span>{uploadProgress !== null && <progress max={100} value={uploadProgress} aria-label="Upload progress" />}</div>
                <button type="button" className="selected-file-remove" onClick={() => uploadAbort.current ? uploadAbort.current.abort() : removeAttachment()} aria-label={uploadProgress === null ? 'Remove selected file' : 'Pause upload'}><X size={17} /></button>
              </div>
            )}
            <form className="composer" onSubmit={submit}>
              <input
                ref={fileInputRef}
                className="file-input"
                type="file"
                onChange={selectFile}
                accept="*/*"
              />
              <button type="button" className="composer-action" aria-label="Attach a file" title="Attach a file (up to 500 MB)" onClick={() => fileInputRef.current?.click()} disabled={recording || !!editing || uploadProgress !== null}>
                <Paperclip size={19} />
              </button>
              <button type="button" className="composer-action" aria-label="Take photo" onClick={() => setCameraOpen(true)} disabled={recording || !!editing || uploadProgress !== null}><Camera size={19} /></button>
              <button type="button" className="composer-action" aria-label="Choose emoji" onClick={() => setEmojiOpen(true)} disabled={recording || uploadProgress !== null}><SmilePlus size={19} /></button>
              <button type="button" className={`composer-action ${recording ? "recording" : ""}`} aria-label={recording ? "Stop recording" : "Record voice note"} onClick={toggleRecording} disabled={!!editing || uploadProgress !== null}>
                {recording ? <Square size={16} fill="currentColor" /> : <Mic size={19} />}
              </button>
              {recording ? <span className="recording-label">Recording… tap stop</span> : (
                <textarea ref={textareaRef} readOnly={uploadProgress !== null} rows={1} maxLength={attachment ? 1000 : 5000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(e); }
                }} placeholder={`Private message to ${partner.displayName.split(" ")[0]}…`} aria-label="Message" />
              )}
              <button type="submit" className="composer-action send-button" onPointerDown={e => e.preventDefault()} disabled={(!text.trim() && !attachment) || recording || uploadProgress !== null || savingEdit} aria-label={editing ? 'Save edit' : 'Send message'}><Send size={18} /></button>
            </form>
          </div>
        </section>
      </div>
      {(emojiOpen || reactionPicker) && <EmojiPanel reaction={!!reactionPicker} order={emojiOrder} onOrder={reorderEmojis} onClose={() => { setEmojiOpen(false); setReactionPicker(null); }} onChoose={emoji => { if(reactionPicker) void reactToMessage(reactionPicker,emoji,'set'); else { setText(value => (value+emoji).slice(0,5000)); setEmojiOpen(false); textareaRef.current?.focus({ preventScroll: true }); } }} />}
      {cameraOpen && <CameraCapture onClose={() => setCameraOpen(false)} onCapture={file => void chooseFile(file)} />}
      {settingsOpen && <SettingsModal user={currentUser} onClose={() => setSettingsOpen(false)} onLogout={logout} onSaved={setCurrentUser} />}
    </main>
  );
}

function AttachmentMessage({ kind, content }: { kind: string; content: string }) {
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const payload = parseAttachment(content);
  if (!payload) return <span>Attachment unavailable</span>;
  async function save(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!payload) return;
    if (payload.fileId && !Capacitor.isNativePlatform()) return;
    event.preventDefault();
    if (downloading) return;
    setDownloadError('');
    setDownloading(true);
    try {
      if (Capacitor.isNativePlatform()) {
        if (payload.fileId) {
          const version = await SupportApp.version();
          if (version.versionCode < 5) throw new Error('Update the Android app to save large files.');
          await SupportApp.saveFile({ name: payload.name, url: `${window.location.origin}${payload.data}?download=1` });
        } else await SupportApp.saveFile({ name: payload.name, data: payload.data.split(',')[1] });
      } else {
        const bytes = Uint8Array.from(atob(payload.data.split(',')[1]), c => c.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
        const link = document.createElement('a');
        link.href = url; link.download = payload.name; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (error) { setDownloadError(error instanceof Error ? error.message : 'Could not save. Install the app update and retry.'); }
    finally { setDownloading(false); }
  }

  if (kind === "image") {
    return (
      <div className="attachment-message image-attachment">
        <a href={payload.fileId ? `${payload.data}?download=1` : '#'} onClick={save} download={payload.name} className="image-preview-link" title={`Download ${payload.name}`}>
          <Image src={payload.data} alt={payload.name} width={420} height={280} unoptimized />
        </a>
        <div className="attachment-caption-row">
          <div><strong>{payload.name}</strong><span>{fileSizeLabel(payload.size)}</span></div>
          <a href={payload.fileId ? `${payload.data}?download=1` : '#'} onClick={save} download={payload.name} aria-label={`Download ${payload.name}`}><Download size={17} /></a>
        </div>
        {payload.caption && <p className="attachment-caption">{payload.caption}</p>}
        {downloading && <p>Saving file… keep the app open.</p>}{downloadError && <p role="alert">{downloadError}</p>}
      </div>
    );
  }

  return (
    <div><a className="attachment-message file-attachment" href={payload.fileId ? `${payload.data}?download=1` : '#'} onClick={save} download={payload.name}>
      <span className="file-card-icon"><FileText size={22} /></span>
      <span className="file-card-copy"><strong>{payload.name}</strong><small>{fileSizeLabel(payload.size)}{payload.caption ? ` · ${payload.caption}` : ""}</small></span>
      <Download size={18} />
    </a>{downloading && <p>Saving file… keep the app open.</p>}{downloadError && <p role="alert">{downloadError}</p>}</div>
  );
}

function SettingsModal({ user, onClose, onLogout, onSaved }: { user: ChatUser; onClose: () => void; onLogout: () => void; onSaved: (user: ChatUser) => void }) {
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl || null);
  const [camera, setCamera] = useState(false);
  async function photo(file: File) { try { setAvatarUrl(await profilePhoto(file)); } catch (err) { setError(err instanceof Error ? err.message : 'Photo failed'); } }
  const [displayName, setDisplayName] = useState(user.displayName);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setSuccess("");
    if (newPassword && newPassword !== confirmPassword) return setError("New passwords do not match.");
    setSaving(true);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName, currentPassword, newPassword, avatarUrl }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Profile could not be updated.");
      setSuccess("Profile updated successfully.");
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
      onSaved({ ...user, displayName, avatarUrl });
    } catch (err) { setError(err instanceof Error ? err.message : "Profile could not be updated."); }
    finally { setSaving(false); }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="modal" onSubmit={save}>
        <div className="modal-head"><h2>Profile settings</h2><button type="button" className="modal-close" onClick={onClose}><X size={18} /></button></div>
        <div className="profile-hero"><div className={`avatar large ${user.avatarColor === "coral" ? "coral" : ""}`}>{avatarUrl ? <Image src={avatarUrl} alt="Profile" width={52} height={52} unoptimized /> : initials(user.displayName)}</div><div><strong>{user.displayName}</strong><span>{user.email}</span></div></div>
        <div className="tool-row"><label className="photo-upload">Choose photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { const file=e.target.files?.[0]; if(file) void photo(file); }} /></label><button type="button" onClick={() => setCamera(true)}>Take photo</button><button type="button" onClick={() => setAvatarUrl(null)}>Remove</button></div>
        <div className="section-title">Profile</div>
        <div className="field"><label htmlFor="displayName">Display name</label><input id="displayName" required minLength={2} maxLength={120} value={displayName} onChange={(e) => setDisplayName(e.target.value)} /></div>
        <div className="field"><label>Email address</label><input value={user.email} disabled /></div>
        <div className="section-title">Change password (optional)</div>
        <div className="field"><label htmlFor="currentPassword">Current password</label><input id="currentPassword" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="Required to change password" /></div>
        <div className="field"><label htmlFor="newPassword">New password</label><input id="newPassword" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="At least 8 characters" /></div>
        <div className="field"><label htmlFor="confirmPassword">Confirm new password</label><input id="confirmPassword" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} /></div>
        {error && <div className="error-box">{error}</div>}
        {success && <div className="success-box">{success}</div>}
        <button className="primary-button" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
        <button type="button" className="secondary-button danger" onClick={onLogout}><LogOut size={15} style={{ verticalAlign: "middle", marginRight: 7 }} />Sign out</button>
      </form>
      {camera && <CameraCapture onClose={() => setCamera(false)} onCapture={file => void photo(file)} />}
    </div>
  );
}
