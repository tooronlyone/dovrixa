"use client";

import { useState } from "react";
import { TERMS_EFFECTIVE_DATE, TERMS_VERSION } from "@/lib/legal";

/** Blocks the chat until the current Terms are accepted, then shows any notice sent by Dovrixa. */
export default function AccountNotices({ needsTerms, notice }: { needsTerms: boolean; notice: string | null }) {
  const [termsOpen, setTermsOpen] = useState(needsTerms);
  const [noticeOpen, setNoticeOpen] = useState(Boolean(notice));
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function accept() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/profile/terms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: TERMS_VERSION, marketingOptIn }),
      });
      if (!response.ok) throw new Error((await response.json()).error || "Could not save your answer.");
      setTermsOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your answer. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    window.location.href = "/login";
  }

  async function closeNotice() {
    setNoticeOpen(false);
    await fetch("/api/profile/notice", { method: "POST" }).catch(() => null);
  }

  if (termsOpen) {
    return (
      <div className="account-notice-backdrop">
        <div className="account-notice" role="dialog" aria-modal="true" aria-labelledby="terms-notice-title">
          <h2 id="terms-notice-title">We&rsquo;ve updated our terms</h2>
          <p>
            Our <a href="/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a> and{" "}
            <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a> were updated on {TERMS_EFFECTIVE_DATE}.
            To continue using Dovrixa, please read and accept them.
          </p>
          <label>
            <input type="checkbox" checked={marketingOptIn} onChange={(event) => setMarketingOptIn(event.target.checked)} />
            <span>Optional: send me D-HAG product news by email or WhatsApp.</span>
          </label>
          {error && <p className="account-notice-error" role="alert">{error}</p>}
          <div className="account-notice-actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => void signOut()}>Sign out</button>
            <button type="button" autoFocus disabled={busy} onClick={() => void accept()}>I agree</button>
          </div>
        </div>
      </div>
    );
  }

  if (notice && noticeOpen) {
    return (
      <div className="account-notice-backdrop">
        <div className="account-notice" role="alertdialog" aria-modal="true" aria-labelledby="admin-notice-title" aria-describedby="admin-notice-text">
          <h2 id="admin-notice-title">Notice from Dovrixa</h2>
          <p id="admin-notice-text" className="account-notice-text">{notice}</p>
          <div className="account-notice-actions">
            <button type="button" autoFocus onClick={() => void closeNotice()}>OK, got it</button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
