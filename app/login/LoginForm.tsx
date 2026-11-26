"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Bot, Eye, EyeOff, ShieldCheck, UsersRound } from "lucide-react";

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not sign in.");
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
        <div className="login-brand"><Image src="/brand/orvexa-logo.png" alt="Orvexa" width={214} height={80} priority /></div>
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
          <div className="mobile-logo"><Image src="/brand/orvexa-logo.png" alt="Orvexa" width={180} height={67} priority /></div>
          <h2>Welcome back</h2>
          <p className="form-subtitle">Sign in to open your organization workspace.</p>
          <div className="field">
            <label htmlFor="email">Email address</label>
            <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <div className="password-wrap">
              <input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password" />
              <button type="button" className="icon-button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          {error && <div className="error-box">{error}</div>}
          <button className="primary-button" disabled={loading}>{loading ? "Signing in…" : "Sign in"}</button>
          <p className="login-hint">Secure access to your organization.</p>
        </form>
      </section>
    </main>
  );
}
