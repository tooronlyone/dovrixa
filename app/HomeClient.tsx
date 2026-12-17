"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2, Play, Send } from "lucide-react";
import styles from "./home.module.css";

const VIDEO_ID = "LuFY06CBrXQ";

/** Shows a thumbnail first; the YouTube player only loads after a click. */
export function DemoVideo() {
  const [playing, setPlaying] = useState(false);
  return (
    <div className={styles.video}>
      {playing ? (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0`}
          title="Dovrixa setup in 5 minutes"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <button type="button" className={styles.videoButton} onClick={() => setPlaying(true)} aria-label="Play the Dovrixa demo video">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg`} alt="" loading="lazy" decoding="async" />
          <span className={styles.playIcon}><Play size={30} fill="currentColor" /></span>
        </button>
      )}
    </div>
  );
}

type Status = { kind: "idle" } | { kind: "sending" } | { kind: "sent" } | { kind: "error"; message: string };

export function ContactForm() {
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!String(form.get("phone") || "").trim() && !String(form.get("email") || "").trim()) {
      setStatus({ kind: "error", message: "Please give your WhatsApp/phone number or your email." });
      return;
    }
    setStatus({ kind: "sending" });
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(form)),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not send. Please try again.");
      setStatus({ kind: "sent" });
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof Error ? error.message : "Could not send. Please try again." });
    }
  }

  if (status.kind === "sent") {
    return (
      <div className={styles.formOk} role="status">
        <CheckCircle2 size={20} /> Thank you! We got your message and will contact you soon.
      </div>
    );
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <label className={styles.label}>
        Your name
        <input className={styles.input} name="name" required minLength={2} maxLength={80} autoComplete="name" />
      </label>
      <label className={styles.label}>
        WhatsApp / phone number
        <input className={styles.input} name="phone" type="tel" maxLength={30} autoComplete="tel" placeholder="+92 3xx xxxxxxx" />
      </label>
      <label className={styles.label}>
        Email
        <input className={styles.input} name="email" type="email" maxLength={120} autoComplete="email" placeholder="you@example.com" />
      </label>
      <p className={styles.formHint}>Give us your phone number, your email, or both.</p>
      <label className={styles.label}>
        What do you need help with?
        <textarea className={styles.input} name="message" required minLength={5} maxLength={2000} placeholder="e.g. I need help installing the Bridge app or connecting ChatGPT" />
      </label>
      <div className={styles.honeypot} aria-hidden="true">
        <label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      {status.kind === "error" && <p className={styles.formError} role="alert">{status.message}</p>}
      <button type="submit" className={styles.btnPrimary} disabled={status.kind === "sending"}>
        <Send size={17} /> {status.kind === "sending" ? "Sending…" : "Send — we'll call you back"}
      </button>
    </form>
  );
}
