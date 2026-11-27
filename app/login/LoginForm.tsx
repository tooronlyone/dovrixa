"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Bot, Building2, Chrome, Eye, EyeOff, ShieldCheck, UsersRound } from "lucide-react";

export default function LoginForm({ initialError = "" }: { initialError?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [displayName, setDisplayName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(initialError);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const response = await fetch(mode === "register" ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "register"
          ? { displayName, organizationName, email, phone, password }
          : { identifier, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || (mode === "register" ? "Could not create account." : "Could not sign in."));
      router.push("/chat");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : mode === "register" ? "Could not create account." : "Could not sign in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-story">
        <div className="login-brand"><Image src="/brand/orvexa-logo.png" alt="Orvexa" width={214} height={80} style={{ width: "auto", height: "auto" }} priority /></div>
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
          <div className="mobile-logo"><Image src="/brand/orvexa-logo.png" alt="Orvexa" width={180} height={67} style={{ width: "auto", height: "auto" }} priority /></div>
          <div className="auth-tabs" role="tablist" aria-label="Account access">
            <button type="button" className={mode === "login" ? "active" : ""} onClick={() => { setMode("login"); setError(""); }}>Sign in</button>
            <button type="button" className={mode === "register" ? "active" : ""} onClick={() => { setMode("register"); setError(""); }}>Create account</button>
          </div>
          <h2>{mode === "register" ? "Build your workspace" : "Welcome back"}</h2>
          <p className="form-subtitle">{mode === "register" ? "Create your account and organization in one step." : "Sign in to open your organization workspace."}</p>
          {mode === "register" && <>
            <div className="field-row">
              <div className="field">
                <label htmlFor="display-name">Your name</label>
                <input id="display-name" autoComplete="name" required minLength={2} maxLength={120} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Full name" />
              </div>
              <div className="field">
                <label htmlFor="phone">Phone number</label>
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
              <input id="register-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
            </div>
          </>}
          {mode === "login" && <div className="field">
            <label htmlFor="identifier">Email or phone number</label>
            <input id="identifier" autoComplete="username" required value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="name@company.com or +92…" />
          </div>}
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
          <button className="primary-button" disabled={loading}>{loading ? (mode === "register" ? "Creating workspace…" : "Signing in…") : (mode === "register" ? "Create my workspace" : "Sign in")}</button>
          <div className="auth-divider"><span>or</span></div>
          <a className="google-button" href="/api/auth/google"><Chrome size={18} /> Continue with Google</a>
          <p className="login-hint">{mode === "register" ? "You will be the owner of your private organization workspace." : "Secure access to your organization."}</p>
        </form>
      </section>
    </main>
  );
}
