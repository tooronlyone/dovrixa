"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, ShieldAlert, ShieldCheck } from "lucide-react";

export default function MasterAdminLoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Master authentication failed.");
      }

      router.push("/admin");
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Invalid master credentials.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="master-login-root">
      <div className="master-login-card">
        <div className="master-login-header">
          <div className="master-brand-row">
            <Image src="/brand/dovrixa-logo-light.svg" alt="Dovrixa" width={130} height={38} unoptimized priority />
            <span className="master-shield-badge">MASTER PORTAL</span>
          </div>
          <h1>Company Management</h1>
          <p>Restricted access for platform management and executive oversight.</p>
        </div>

        <form onSubmit={handleLogin} className="master-login-form">
          <div className="field-group">
            <label>Admin ID (admin) or Owner Email</label>
            <div className="input-wrap">
              <KeyRound size={17} className="input-icon" />
              <input
                type="text"
                required
                autoComplete="username"
                placeholder="admin or your owner email"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
              />
            </div>
          </div>

          <div className="field-group">
            <label>Master Password / Access Key</label>
            <div className="input-wrap">
              <Lock size={17} className="input-icon" />
              <input
                type="password"
                required
                autoComplete="current-password"
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          </div>

          {error && (
            <div className="master-login-error">
              <ShieldAlert size={16} />
              <span>{error}</span>
            </div>
          )}

          <button type="submit" className="master-login-submit" disabled={loading}>
            {loading ? "Authenticating…" : "Unlock Administration Portal"}
          </button>
        </form>

        <div className="master-login-footer">
          <ShieldCheck size={16} />
          <span>This portal is completely isolated from client workspaces. Client users and customers cannot log in here.</span>
        </div>
      </div>
    </div>
  );
}
