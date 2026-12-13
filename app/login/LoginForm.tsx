"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, Bot, Building2, Eye, EyeOff, Mail, ShieldCheck, UsersRound } from "lucide-react";
import { savePendingOtpFlow } from "@/lib/otp-flow";

type AuthMode = "login" | "register" | "reset";

export default function LoginForm({
  initialError = "",
  initialNotice = "",
  initialEmail = "",
}: {
  initialError?: string;
  initialNotice?: string;
  initialEmail?: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("login");
  const [displayName, setDisplayName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [identifier, setIdentifier] = useState(initialEmail);
  const [email, setEmail] = useState(initialEmail);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState(initialNotice);
  const [loading, setLoading] = useState(false);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setError("");
    setNotice("");
    if (nextMode === "reset" && identifier.includes("@") && !email) {
      setEmail(identifier.trim());
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");

    if (mode === "register") {
      if (!acceptedTerms) {
        setError("Please read and accept the Dovrixa & D-HAG Terms & Conditions before continuing.");
        return;
      }
      if (displayName.trim().length < 2 || displayName.trim().length > 120) {
        setError("Name must be 2–120 characters.");
        return;
      }
      if (organizationName.trim().length < 2 || organizationName.trim().length > 140) {
        setError("Organization name must be 2–140 characters.");
        return;
      }
      if (!email.trim().includes("@")) {
        setError("Enter a valid email address.");
        return;
      }
      if (password.length < 8 || password.length > 72 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setError("Password must be 8–72 characters and include a letter and number.");
        return;
      }

      setLoading(true);
      try {
        const targetEmail = email.trim().toLowerCase();
        const response = await fetch("/api/auth/otp/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: targetEmail, purpose: "register" }),
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Could not send verification code.");
        }
        savePendingOtpFlow({
          purpose: "register",
          displayName: displayName.trim(),
          organizationName: organizationName.trim(),
          email: targetEmail,
          phone: phone.trim(),
          password,
          acceptedTerms: true,
          marketingOptIn,
          sentAt: Date.now(),
        });
        router.push("/verify-otp");
        return;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not send verification code.");
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === "reset") {
      const targetEmail = email.trim().toLowerCase();
      if (!targetEmail.includes("@")) {
        setError("Enter a valid email address.");
        return;
      }

      setLoading(true);
      try {
        const response = await fetch("/api/auth/otp/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: targetEmail, purpose: "reset_password" }),
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Could not send verification code.");
        }
        savePendingOtpFlow({
          purpose: "reset_password",
          email: targetEmail,
          sentAt: Date.now(),
        });
        router.push("/verify-otp");
        return;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not send verification code.");
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not sign in.");
      }
      router.push("/chat");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-story">
        <div className="login-brand">
          <Image src="/brand/dovrixa-logo-light.svg" alt="Dovrixa" width={145} height={44} unoptimized priority />
        </div>
        <div className="login-copy">
          <span className="eyebrow">Your organization, intelligently connected</span>
          <h1>One workspace.<br />Every team aligned.</h1>
          <p>Bring your people and specialist AIs together in a secure command center built for focused decisions and meaningful progress.</p>
        </div>
        <div className="login-chips">
          <span><ShieldCheck size={13} /> Organization controlled</span>
          <span><Bot size={13} /> Role-based AI</span>
          <span><UsersRound size={13} /> Teams connected</span>
        </div>
      </section>

      <section className="login-panel">
        <form className="login-form" onSubmit={submit}>
          <div className="mobile-logo">
            <Image src="/brand/dovrixa-logo-light.svg" alt="Dovrixa" width={125} height={38} unoptimized priority />
          </div>

          {mode !== "reset" ? (
            <div className="auth-tabs" role="tablist" aria-label="Account access">
              <button type="button" className={mode === "login" ? "active" : ""} onClick={() => switchMode("login")}>
                Sign in
              </button>
              <button type="button" className={mode === "register" ? "active" : ""} onClick={() => switchMode("register")}>
                Create account
              </button>
            </div>
          ) : (
            <button type="button" className="text-link-btn" style={{ display: "inline-flex", alignItems: "center", gap: 5, marginBottom: 12 }} onClick={() => switchMode("login")}>
              <ArrowLeft size={13} /> Back to sign in
            </button>
          )}

          <h2>
            {mode === "register"
              ? "Build your workspace"
              : mode === "reset"
                ? "Forgot password?"
                : "Welcome back"}
          </h2>
          <p className="form-subtitle">
            {mode === "register"
              ? "Enter your details — we'll verify your email on the next step."
              : mode === "reset"
                ? "Enter your account email and we'll send you a 6-digit verification code."
                : "Sign in to open your organization workspace."}
          </p>

          {mode === "register" && (
            <>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="display-name">Your name</label>
                  <input id="display-name" autoComplete="name" required minLength={2} maxLength={120} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Full name" />
                </div>
                <div className="field">
                  <label htmlFor="phone">Phone / WhatsApp</label>
                  <input id="phone" type="tel" autoComplete="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+92 300…" />
                </div>
              </div>
              <div className="field">
                <label htmlFor="organization-name">Organization name</label>
                <div className="input-with-icon">
                  <Building2 size={15} />
                  <input id="organization-name" autoComplete="organization" required minLength={2} maxLength={140} value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} placeholder="Company or team name" />
                </div>
              </div>
              <div className="field">
                <label htmlFor="register-email">Email address</label>
                <div className="input-with-icon">
                  <Mail size={15} />
                  <input id="register-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" />
                </div>
              </div>
            </>
          )}

          {mode === "reset" && (
            <div className="field">
              <label htmlFor="reset-email">Account Email</label>
              <div className="input-with-icon">
                <Mail size={15} />
                <input id="reset-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" />
              </div>
            </div>
          )}

          {mode === "login" && (
            <div className="field">
              <label htmlFor="identifier">Email or phone number</label>
              <input id="identifier" autoComplete="username" required value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="name@company.com or +92…" />
            </div>
          )}

          {mode !== "reset" && (
            <div className="field">
              <div className="field-label-row">
                <label htmlFor="password">Password</label>
                {mode === "login" && (
                  <button type="button" className="text-link-btn" onClick={() => switchMode("reset")}>
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="password-wrap">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "register" ? "Min 8 chars (letter + number)" : "Enter your password"}
                />
                <button type="button" className="icon-button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          )}

          {mode === "register" && (
            <>
            <label className="terms-check-wrap">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                required
              />
              <span>
                I have read and agree to the{" "}
                <Link href="/terms" target="_blank" rel="noopener noreferrer">Terms of Service</Link>
                {" "}and{" "}
                <Link href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</Link>.
              </span>
            </label>
            <label className="terms-check-wrap">
              <input type="checkbox" checked={marketingOptIn} onChange={(e) => setMarketingOptIn(e.target.checked)} />
              <span>Optional: send me D-HAG product news by email or WhatsApp. You can stop this any time.</span>
            </label>
            </>
          )}

          {notice && <div className="success-box">{notice}</div>}
          {error && <div className="error-box">{error}</div>}

          <button className="primary-button" disabled={loading || (mode === "register" && !acceptedTerms)}>
            {loading
              ? mode === "register"
                ? "Sending verification code…"
                : mode === "reset"
                  ? "Sending verification code…"
                  : "Signing in…"
              : mode === "register"
                ? "Continue"
                : mode === "reset"
                  ? "Send verification code"
                  : "Sign in"}
          </button>

          <p className="login-hint">
            {mode === "register" ? (
              "You will verify your email on the next screen."
            ) : (
              <>
                Protected by D-HAG Security ·{" "}
                <Link href="/terms" className="login-terms-inline">
                  Terms &amp; Conditions
                </Link>
              </>
            )}
          </p>
        </form>
      </section>
    </main>
  );
}
