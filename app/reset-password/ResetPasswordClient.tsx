"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import {
  clearVerifiedResetState,
  readVerifiedResetState,
  type VerifiedResetState,
} from "@/lib/otp-flow";

export default function ResetPasswordClient() {
  const router = useRouter();
  const [resetState, setResetState] = useState<VerifiedResetState | null>(null);
  const [checkedStorage, setCheckedStorage] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [logoutAllDevices, setLogoutAllDevices] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      const saved = readVerifiedResetState();
      setResetState(saved);
      setCheckedStorage(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!resetState || submitting) return;

    setError("");

    if (
      newPassword.length < 8 ||
      newPassword.length > 72 ||
      !/[A-Za-z]/.test(newPassword) ||
      !/\d/.test(newPassword)
    ) {
      setError("New password must be 8–72 characters and include a letter and number.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Passwords do not match. Please enter the same password twice.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword,
          confirmPassword,
          logoutAllDevices,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not update password.");
      }

      clearVerifiedResetState();
      const targetEmail = typeof data.email === "string" ? data.email : resetState.email;
      const loggedOutParam = logoutAllDevices ? "&loggedOutAll=1" : "";
      router.push(`/login?reset=1&email=${encodeURIComponent(targetEmail)}${loggedOutParam}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setSubmitting(false);
    }
  }

  if (!checkedStorage) {
    return (
      <main className="verify-otp-page">
        <div className="verify-otp-card verify-otp-loading">
          <Loader2 size={26} className="spin" />
          <p>Loading password reset…</p>
        </div>
      </main>
    );
  }

  if (!resetState) {
    return (
      <main className="verify-otp-page">
        <div className="verify-otp-glow" aria-hidden="true" />
        <div className="verify-otp-card">
          <div className="verify-otp-icon is-reset">
            <LockKeyhole size={26} />
          </div>
          <h1>Verification required</h1>
          <p className="verify-otp-subtitle">
            Please verify your email with a 6-digit OTP first before setting a new password.
          </p>
          <Link
            href="/login"
            className="verify-otp-submit"
            style={{ textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
          >
            <ArrowLeft size={16} /> Return to Sign In
          </Link>
        </div>
      </main>
    );
  }

  const passwordsMatch = newPassword.length > 0 && confirmPassword.length > 0 && newPassword === confirmPassword;

  return (
    <main className="verify-otp-page">
      <div className="verify-otp-glow" aria-hidden="true" />

      <div className="verify-otp-shell">
        <div className="verify-otp-topbar">
          <Image src="/brand/dovrixa-logo-light.svg" alt="Dovrixa" width={130} height={38} unoptimized priority />
          <Link
            href="/login"
            className="verify-otp-back"
            style={{ textDecoration: "none" }}
            onClick={() => clearVerifiedResetState()}
          >
            <ArrowLeft size={14} /> Cancel
          </Link>
        </div>

        <form className="verify-otp-card" onSubmit={handleSubmit}>
          <div className="verify-otp-icon is-reset">
            <LockKeyhole size={26} />
          </div>

          <h1>Set new password</h1>
          <p className="verify-otp-subtitle">
            Your email is verified. Choose a strong new password for your account.
          </p>

          <div className="verify-otp-email-pill" title={resetState.email}>
            <CheckCircle2 size={14} />
            <span>{resetState.email}</span>
          </div>

          <div className="verify-otp-section">
            <label className="verify-otp-label" htmlFor="reset-new-password">
              Enter New Password
            </label>
            <div className="password-wrap verify-otp-password">
              <input
                id="reset-new-password"
                type={showNew ? "text" : "password"}
                autoComplete="new-password"
                required
                value={newPassword}
                onChange={(e) => {
                  setError("");
                  setNewPassword(e.target.value);
                }}
                placeholder="Min 8 chars (letter + number)"
              />
              <button
                type="button"
                className="icon-button"
                aria-label={showNew ? "Hide password" : "Show password"}
                onClick={() => setShowNew(!showNew)}
              >
                {showNew ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <div className="verify-otp-section">
            <label className="verify-otp-label" htmlFor="reset-confirm-password">
              Confirm New Password
            </label>
            <div className="password-wrap verify-otp-password">
              <input
                id="reset-confirm-password"
                type={showConfirm ? "text" : "password"}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => {
                  setError("");
                  setConfirmPassword(e.target.value);
                }}
                placeholder="Re-enter your new password"
              />
              <button
                type="button"
                className="icon-button"
                aria-label={showConfirm ? "Hide password" : "Show password"}
                onClick={() => setShowConfirm(!showConfirm)}
              >
                {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <label className="reset-logout-check">
            <input
              type="checkbox"
              checked={logoutAllDevices}
              onChange={(e) => setLogoutAllDevices(e.target.checked)}
            />
            <div className="reset-logout-check-copy">
              <strong>
                <LogOut size={13} /> Log out from all devices
              </strong>
              <span>Sign out this account from all active browsers and devices.</span>
            </div>
          </label>

          {error && <div className="error-box">{error}</div>}

          <button
            type="submit"
            className="verify-otp-submit"
            disabled={submitting || !passwordsMatch || newPassword.length < 8}
          >
            {submitting ? (
              <>
                <Loader2 size={16} className="spin" />
                Updating password…
              </>
            ) : (
              "Update Password"
            )}
          </button>

          <div className="verify-otp-footer">
            <ShieldCheck size={13} />
            <span>Protected by D-HAG Security</span>
          </div>
        </form>
      </div>
    </main>
  );
}
