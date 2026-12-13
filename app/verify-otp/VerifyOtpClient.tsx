"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  MailCheck,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  clearPendingOtpFlow,
  readPendingOtpFlow,
  savePendingOtpFlow,
  saveVerifiedResetState,
  type PendingOtpFlow,
} from "@/lib/otp-flow";

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SEC = 60;

export default function VerifyOtpClient() {
  const router = useRouter();
  const [flow, setFlow] = useState<PendingOtpFlow | null>(null);
  const [checkedStorage, setCheckedStorage] = useState(false);

  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""));
  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [shake, setShake] = useState(false);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    const initTimer = setTimeout(() => {
      const saved = readPendingOtpFlow();
      if (!saved) {
        setCheckedStorage(true);
        return;
      }
      setFlow(saved);
      const elapsedSec = Math.floor((Date.now() - saved.sentAt) / 1000);
      setCooldown(Math.max(0, RESEND_COOLDOWN_SEC - elapsedSec));
      setCheckedStorage(true);
      setTimeout(() => {
        inputRefs.current[0]?.focus();
      }, 40);
    }, 0);
    return () => clearTimeout(initTimer);
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  function triggerShake() {
    setShake(false);
    requestAnimationFrame(() => setShake(true));
    setTimeout(() => setShake(false), 450);
  }

  function handleDigitChange(index: number, rawValue: string) {
    const cleaned = rawValue.replace(/\D/g, "");
    setError("");

    if (!cleaned) {
      const next = [...digits];
      next[index] = "";
      setDigits(next);
      return;
    }

    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, OTP_LENGTH).split("");
      const next = [...digits];
      for (let i = 0; i < OTP_LENGTH; i++) {
        next[i] = chars[i] ?? next[i] ?? "";
      }
      setDigits(next);
      const focusIdx = Math.min(chars.length, OTP_LENGTH - 1);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);
    if (index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace") {
      if (digits[index]) {
        const next = [...digits];
        next[index] = "";
        setDigits(next);
      } else if (index > 0) {
        const next = [...digits];
        next[index - 1] = "";
        setDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === "ArrowLeft" && index > 0) {
      inputRefs.current[index - 1]?.focus();
      e.preventDefault();
    } else if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
      e.preventDefault();
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, OTP_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    setError("");
    const next = Array(OTP_LENGTH).fill("");
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    const focusIdx = Math.min(pasted.length, OTP_LENGTH - 1);
    inputRefs.current[focusIdx]?.focus();
  }

  async function handleResend() {
    if (!flow || resending || cooldown > 0) return;
    setError("");
    setNotice("");
    setResending(true);

    try {
      const response = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: flow.email, purpose: flow.purpose }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not resend verification code.");
      }
      const updated = { ...flow, sentAt: Date.now() };
      savePendingOtpFlow(updated);
      setFlow(updated);
      setCooldown(RESEND_COOLDOWN_SEC);
      setDigits(Array(OTP_LENGTH).fill(""));
      setNotice("A fresh 6-digit code has been sent to your email.");
      inputRefs.current[0]?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resend verification code.");
      triggerShake();
    } finally {
      setResending(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!flow || submitting) return;

    const otp = digits.join("");
    setError("");
    setNotice("");

    if (!/^\d{6}$/.test(otp)) {
      setError("Please enter the complete 6-digit verification code.");
      triggerShake();
      return;
    }

    setSubmitting(true);
    try {
      if (flow.purpose === "register") {
        const response = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: flow.displayName,
            organizationName: flow.organizationName,
            email: flow.email,
            phone: flow.phone,
            password: flow.password,
            acceptedTerms: flow.acceptedTerms,
            marketingOptIn: flow.marketingOptIn === true,
            otp,
          }),
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Verification failed. Please check your code.");
        }
        clearPendingOtpFlow();
        router.push("/chat");
        router.refresh();
        return;
      }

      const response = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: flow.email,
          otp,
          purpose: "reset_password",
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Verification failed. Please check your code.");
      }
      clearPendingOtpFlow();
      saveVerifiedResetState({ email: flow.email, verifiedAt: Date.now() });
      router.push("/reset-password");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  }

  function handleBackToLogin() {
    clearPendingOtpFlow();
    router.push("/login");
  }

  const otpComplete = digits.every((d) => /^\d$/.test(d));
  const isReset = flow?.purpose === "reset_password";

  if (!checkedStorage) {
    return (
      <main className="verify-otp-page">
        <div className="verify-otp-card verify-otp-loading">
          <Loader2 size={26} className="spin" />
          <p>Preparing verification…</p>
        </div>
      </main>
    );
  }

  if (!flow) {
    return (
      <main className="verify-otp-page">
        <div className="verify-otp-glow" aria-hidden="true" />
        <div className="verify-otp-card">
          <div className="verify-otp-icon">
            <MailCheck size={28} />
          </div>
          <h1>Verification session expired</h1>
          <p className="verify-otp-subtitle">
            Please start registration or password reset from the sign-in page to receive a new verification code.
          </p>
          <Link href="/login" className="verify-otp-submit" style={{ textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
            <ArrowLeft size={16} /> Return to Sign In
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="verify-otp-page">
      <div className="verify-otp-glow" aria-hidden="true" />

      <div className="verify-otp-shell">
        <div className="verify-otp-topbar">
          <Image src="/brand/dovrixa-logo-light.svg" alt="Dovrixa" width={130} height={38} unoptimized priority />
          <button type="button" className="verify-otp-back" onClick={handleBackToLogin}>
            <ArrowLeft size={14} /> Change email
          </button>
        </div>

        <form className="verify-otp-card" onSubmit={handleVerify}>
          <div className={`verify-otp-icon ${isReset ? "is-reset" : ""}`}>
            {isReset ? <KeyRound size={26} /> : <MailCheck size={26} />}
          </div>

          <h1>{isReset ? "Verify your identity" : "Check your email"}</h1>
          <p className="verify-otp-subtitle">
            {isReset
              ? "Enter the 6-digit security code we sent to continue resetting your password."
              : "We sent a 6-digit verification code to confirm your workspace email."}
          </p>

          <div className="verify-otp-email-pill" title={flow.email}>
            <CheckCircle2 size={14} />
            <span>{flow.email}</span>
          </div>

          <div className="verify-otp-section">
            <label className="verify-otp-label" htmlFor="otp-digit-0">
              Enter 6-digit code
            </label>
            <div className={`otp-digit-grid ${shake ? "is-shake" : ""}`}>
              {digits.map((digit, index) => (
                <input
                  key={index}
                  id={`otp-digit-${index}`}
                  ref={(el) => {
                    inputRefs.current[index] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete={index === 0 ? "one-time-code" : "off"}
                  maxLength={index === 0 ? OTP_LENGTH : 1}
                  value={digit}
                  onChange={(e) => handleDigitChange(index, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(index, e)}
                  onPaste={handlePaste}
                  aria-label={`Verification digit ${index + 1}`}
                  className={`otp-digit-input ${digit ? "is-filled" : ""} ${error ? "is-error" : ""}`}
                />
              ))}
            </div>
          </div>

          {notice && <div className="success-box">{notice}</div>}
          {error && <div className="error-box">{error}</div>}

          <button
            type="submit"
            className="verify-otp-submit"
            disabled={submitting || !otpComplete}
          >
            {submitting ? (
              <>
                <Loader2 size={16} className="spin" />
                {isReset ? "Verifying code…" : "Verifying & creating workspace…"}
              </>
            ) : isReset ? (
              "Verify Code & Continue"
            ) : (
              "Verify & Launch Workspace"
            )}
          </button>

          <div className="verify-otp-resend">
            <span>Didn&apos;t receive the code?</span>
            {cooldown > 0 ? (
              <span className="verify-otp-timer">
                Resend in <strong>00:{String(cooldown).padStart(2, "0")}</strong>
              </span>
            ) : (
              <button type="button" className="verify-otp-resend-btn" disabled={resending} onClick={handleResend}>
                <RefreshCw size={13} className={resending ? "spin" : ""} />
                {resending ? "Sending…" : "Resend code"}
              </button>
            )}
          </div>

          <div className="verify-otp-footer">
            <ShieldCheck size={13} />
            <span>Code expires in 10 minutes · Protected by D-HAG Security</span>
          </div>
        </form>
      </div>
    </main>
  );
}
