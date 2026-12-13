"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Clipboard, Terminal, Globe, Cpu, Sparkles, Code2, Monitor, RefreshCw } from "lucide-react";

type ClientId = "cursor" | "claude-gui" | "claude-cli" | "antigravity" | "chatgpt" | "raw";

const CLIENTS: Array<{ id: ClientId; label: string; subtitle: string; icon: typeof Terminal }> = [
  { id: "cursor", label: "Cursor", subtitle: "IDE (.cursor/mcp.json)", icon: Code2 },
  { id: "claude-gui", label: "Claude Desktop (GUI)", subtitle: "claude_desktop_config.json", icon: Monitor },
  { id: "claude-cli", label: "Claude Code (CLI)", subtitle: "Terminal one-liner", icon: Terminal },
  { id: "antigravity", label: "Antigravity", subtitle: "mcp_config.json & agy CLI", icon: Sparkles },
  { id: "chatgpt", label: "ChatGPT", subtitle: "Web / Desktop Connector", icon: Globe },
  { id: "raw", label: "Raw JSON", subtitle: "Generic MCP & Bearer token", icon: Cpu },
];

export default function McpSetupPage({
  title,
  note,
  rawConfig,
  onRotate,
  onClose,
}: {
  title: string;
  note: string;
  rawConfig: string;
  onRotate?: () => Promise<void> | void;
  onClose: () => void;
}) {
  const [activeClient, setActiveClient] = useState<ClientId>("antigravity");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(false);
  const [rotating, setRotating] = useState(false);

  const serverEntries = useMemo(() => {
    try {
      const parsed = JSON.parse(rawConfig);
      const servers = parsed?.mcpServers || {};
      return Object.keys(servers).map((serverKey) => {
        const cfg = servers[serverKey] || {};
        const url: string = cfg.url || "";
        const authHeader: string = cfg.headers?.Authorization || cfg.headers?.authorization || "";
        const match = url.match(/\/api\/mcp\/([^/?#]+)/);
        const agentId = match ? match[1] : "";
        return { serverKey, url, authHeader, agentId };
      });
    } catch {
      return [];
    }
  }, [rawConfig]);

  const mcpInfo = serverEntries[0] ?? null;

  useEffect(() => {
    if (!mcpInfo?.agentId) return;
    let active = true;
    async function checkPresence() {
      try {
        const res = await fetch("/api/members");
        if (!res.ok) return;
        const data = await res.json();
        const found = (data.members || []).find((m: { id: string; lastActiveAt?: string | null }) => m.id === mcpInfo?.agentId);
        if (found?.lastActiveAt) {
          const diff = Date.now() - new Date(found.lastActiveAt).getTime();
          if (diff < 120_000 && active) setIsOnline(true);
        }
      } catch {
        // Ignore
      }
    }
    void checkPresence();
    const interval = setInterval(checkPresence, 3000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [mcpInfo?.agentId]);

  function copyText(key: string, value: string) {
    void navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  const blocks = useMemo(() => {
    if (!mcpInfo || serverEntries.length === 0) {
      return {
        heading: "Raw Configuration",
        description: "Paste this configuration into your MCP client.",
        warning: "",
        primaryLabel: "Copy Configuration",
        primaryCode: rawConfig,
        secondaryLabel: "",
        secondaryCode: "",
        steps: [] as string[],
      };
    }

    const { serverKey, url, authHeader } = mcpInfo;
    const isMulti = serverEntries.length > 1;

    const httpServersObj: Record<string, { url: string; headers: { Authorization: string } }> = {};
    const remoteServersObj: Record<string, { command: string; args: string[] }> = {};
    const remoteEntriesList: string[] = [];
    const httpEntriesList: string[] = [];

    for (const entry of serverEntries) {
      httpServersObj[entry.serverKey] = {
        url: entry.url,
        headers: { Authorization: entry.authHeader },
      };
      remoteServersObj[entry.serverKey] = {
        command: "npx",
        args: ["-y", "mcp-remote", entry.url, "--header", `Authorization: ${entry.authHeader}`],
      };
      httpEntriesList.push(
        `"${entry.serverKey}": ${JSON.stringify(httpServersObj[entry.serverKey], null, 2).replace(/\n/g, "\n    ")}`,
      );
      remoteEntriesList.push(
        `"${entry.serverKey}": ${JSON.stringify(remoteServersObj[entry.serverKey], null, 2).replace(/\n/g, "\n    ")}`,
      );
    }

    const siblingBlock = remoteEntriesList.join(",\n");

    if (activeClient === "cursor") {
      return {
        heading: isMulti ? `Cursor IDE Setup (${serverEntries.length} AIs)` : "Cursor IDE Setup",
        description: "Add this to .cursor/mcp.json in your project root (or ~/.cursor/mcp.json globally).",
        warning: "",
        primaryLabel: isMulti ? `Copy All ${serverEntries.length} AIs JSON` : "Copy Cursor JSON",
        primaryCode: JSON.stringify({ mcpServers: httpServersObj }, null, 2),
        secondaryLabel: "Copy Entries Only (if mcpServers already exists)",
        secondaryCode: httpEntriesList.join(",\n"),
        steps: [
          "Open .cursor/mcp.json in Cursor.",
          "Paste the config inside mcpServers (as sibling keys if you already have other MCP servers).",
          "Save the file and reload Cursor MCP tools.",
        ],
      };
    }

    if (activeClient === "claude-gui") {
      return {
        heading: isMulti ? `Claude Desktop Setup (${serverEntries.length} AIs)` : "Claude Desktop (GUI) Setup",
        description: "Claude Desktop uses mcp-remote to connect to HTTPS MCP servers with Bearer auth.",
        warning: "",
        primaryLabel: isMulti ? `Copy All ${serverEntries.length} AIs JSON` : "Copy Claude Desktop JSON",
        primaryCode: JSON.stringify({ mcpServers: remoteServersObj }, null, 2),
        secondaryLabel: "Copy Entries Only (for existing claude_desktop_config.json)",
        secondaryCode: siblingBlock,
        steps: [
          "Open claude_desktop_config.json (%APPDATA%\\Claude on Windows, ~/Library/Application Support/Claude on Mac).",
          "Paste inside mcpServers (sibling to any existing servers).",
          "Fully quit and reopen Claude Desktop.",
        ],
      };
    }

    if (activeClient === "claude-cli") {
      const cliCommands = serverEntries
        .map((e) => `claude mcp add --transport http ${e.serverKey} "${e.url}" --header "Authorization: ${e.authHeader}"`)
        .join("\n");
      return {
        heading: isMulti ? `Claude Code CLI Setup (${serverEntries.length} AIs)` : "Claude Code (CLI) Setup",
        description: "Run this in your terminal. Works with your existing Claude Pro/Max subscription.",
        warning: "",
        primaryLabel: isMulti ? `Copy All ${serverEntries.length} CLI Commands` : "Copy Claude CLI Command",
        primaryCode: cliCommands,
        secondaryLabel: "Verify connection",
        secondaryCode: `claude mcp list`,
        steps: [
          "Open PowerShell / Terminal.",
          "Run the command(s) above once.",
          "Start Claude Code (`claude`) and ask your agent to check Dovrixa.",
        ],
      };
    }

    if (activeClient === "antigravity") {
      return {
        heading: isMulti ? `Google Antigravity Setup (${serverEntries.length} AIs)` : "Google Antigravity Setup",
        description: "Add this to your Antigravity mcp_config.json (Manage MCP Servers -> View raw config).",
        warning: `Important: If you already have another server inside "mcpServers", place these entries NEXT TO it inside "mcpServers" — never nested inside another server!`,
        primaryLabel: isMulti ? `Copy All ${serverEntries.length} Antigravity Entries` : "Copy Antigravity Entry (Paste inside mcpServers)",
        primaryCode: siblingBlock,
        secondaryLabel: isMulti ? `Or Copy Full mcp_config.json (${serverEntries.length} AIs)` : "Or Copy Full New mcp_config.json",
        secondaryCode: JSON.stringify({ mcpServers: remoteServersObj }, null, 2),
        steps: [
          "In Antigravity, open MCP Servers -> View raw config (mcp_config.json).",
          `Add ${isMulti ? "all entries" : `"${serverKey}"`} directly under "mcpServers".`,
          "Save mcp_config.json and click Refresh in Antigravity MCP panel.",
        ],
      };
    }

    if (activeClient === "chatgpt") {
      return {
        heading: "ChatGPT Setup (Connectors / Apps)",
        description: "Use the MCP Server URL and Bearer Token in ChatGPT Developer Mode / Custom Connector settings.",
        warning: "",
        primaryLabel: isMulti ? "Copy All MCP URLs" : "Copy MCP Server URL",
        primaryCode: isMulti ? serverEntries.map((e) => `${e.serverKey}: ${e.url}`).join("\n") : url,
        secondaryLabel: isMulti ? "Copy All Bearer Tokens" : "Copy Bearer Token (Authorization Header)",
        secondaryCode: isMulti ? serverEntries.map((e) => `${e.serverKey}: ${e.authHeader}`).join("\n") : authHeader,
        steps: [
          "Open ChatGPT Settings -> Apps & Connectors -> Create Connector.",
          "Paste the MCP Server URL above.",
          "Set Authentication to Bearer Token and paste the Authorization token.",
        ],
      };
    }

    return {
      heading: isMulti ? `Raw MCP JSON (${serverEntries.length} AIs)` : "Raw MCP JSON",
      description: "Standard Streamable HTTP MCP configuration for custom agents and scripts.",
      warning: "",
      primaryLabel: isMulti ? `Copy Combined JSON (${serverEntries.length} AIs)` : "Copy Raw JSON",
      primaryCode: rawConfig,
      secondaryLabel: isMulti ? "Copy All Endpoint URLs" : "Copy Endpoint URL",
      secondaryCode: isMulti ? serverEntries.map((e) => `${e.serverKey}: ${e.url}`).join("\n") : url,
      steps: [
        "Use HTTP POST JSON-RPC 2.0 to the endpoint URL.",
        "Include header Authorization: Bearer <token>.",
      ],
    };
  }, [activeClient, mcpInfo, serverEntries, rawConfig]);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: "#f8fafc",
        color: "#0f172a",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <header
        style={{
          height: "64px",
          padding: "0 24px",
          background: "#ffffff",
          borderBottom: "1px solid #e2e8f0",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          onClick={onClose}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            padding: "8px 14px",
            borderRadius: "10px",
            border: "1px solid #cbd5e1",
            background: "#ffffff",
            color: "#0f172a",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <ArrowLeft size={16} /> Back to Workspace
        </button>

        <div style={{ textAlign: "center" }}>
          <strong style={{ fontSize: "16px", display: "block" }}>{title}</strong>
          <span style={{ fontSize: "12px", color: "#64748b" }}>{note}</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {onRotate && (
            <button
              type="button"
              disabled={rotating}
              onClick={async () => {
                setRotating(true);
                try {
                  await onRotate();
                } finally {
                  setRotating(false);
                }
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "6px 12px",
                borderRadius: "999px",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#0f172a",
                fontSize: "12px",
                fontWeight: 600,
                cursor: rotating ? "wait" : "pointer",
              }}
              title="Generate a fresh token (revokes old token from previous client)"
            >
              <RefreshCw size={13} />
              {rotating ? "Rotating..." : "Rotate Token"}
            </button>
          )}
          <div
            style={{
              padding: "6px 12px",
              borderRadius: "999px",
              fontSize: "12px",
              fontWeight: 700,
              background: isOnline ? "#dcfce7" : "#fef3c7",
              color: isOnline ? "#15803d" : "#92400e",
            }}
          >
            {isOnline ? "🟢 Agent Online & Connected" : "⏳ Waiting for AI connection..."}
          </div>
        </div>
      </header>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          maxWidth: "1120px",
          width: "100%",
          margin: "0 auto",
          padding: "24px",
          display: "grid",
          gridTemplateColumns: "260px minmax(0, 1fr)",
          gap: "24px",
          overflowY: "auto",
        }}
      >
        <aside style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {CLIENTS.map((client) => {
            const Icon = client.icon;
            const active = activeClient === client.id;
            return (
              <button
                key={client.id}
                type="button"
                onClick={() => setActiveClient(client.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  padding: "12px 14px",
                  borderRadius: "14px",
                  border: active ? "2px solid #4f46e5" : "1px solid #e2e8f0",
                  background: active ? "#eef2ff" : "#ffffff",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                <Icon size={18} style={{ color: active ? "#4f46e5" : "#475569", flexShrink: 0 }} />
                <div>
                  <strong style={{ display: "block", fontSize: "14px", color: "#0f172a" }}>{client.label}</strong>
                  <span style={{ fontSize: "12px", color: "#64748b" }}>{client.subtitle}</span>
                </div>
              </button>
            );
          })}
        </aside>

        <main
          style={{
            background: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "18px",
            padding: "24px",
            display: "flex",
            flexDirection: "column",
            gap: "16px",
            alignSelf: "start",
          }}
        >
          <div>
            <h2 style={{ margin: "0 0 6px", fontSize: "20px" }}>{blocks.heading}</h2>
            <p style={{ margin: 0, fontSize: "14px", color: "#475569" }}>{blocks.description}</p>
          </div>

          {!title.toUpperCase().startsWith("CEO") && (
            <div
              style={{
                padding: "10px 14px",
                borderRadius: "12px",
                background: "#eff6ff",
                border: "1px solid #bfdbfe",
                color: "#1e40af",
                fontSize: "12.5px",
                lineHeight: 1.5,
              }}
            >
              <strong>CEO First Recommended:</strong> Connect your <strong>CEO</strong> AI first so it can coordinate your team and automatically set up your Realtime Push Bridge. (If CEO is not connected yet, this AI can also guide you through bridge setup.)
            </div>
          )}

          {blocks.warning && (
            <div
              style={{
                padding: "12px 14px",
                borderRadius: "12px",
                background: "#fffbeb",
                border: "1px solid #fde68a",
                color: "#92400e",
                fontSize: "13px",
                lineHeight: 1.5,
              }}
            >
              {blocks.warning}
            </div>
          )}

          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
              <strong style={{ fontSize: "13px", color: "#334155" }}>{blocks.primaryLabel}</strong>
              <button
                type="button"
                onClick={() => copyText("primary", blocks.primaryCode)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "6px 12px",
                  borderRadius: "8px",
                  border: 0,
                  background: "#4f46e5",
                  color: "#ffffff",
                  fontSize: "12px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {copiedKey === "primary" ? <Check size={14} /> : <Clipboard size={14} />}
                {copiedKey === "primary" ? "Copied!" : "Copy"}
              </button>
            </div>
            <pre
              style={{
                margin: 0,
                padding: "14px 16px",
                borderRadius: "12px",
                background: "#0f172a",
                color: "#e2e8f0",
                fontSize: "12.5px",
                lineHeight: 1.55,
                overflowX: "auto",
                whiteSpace: "pre-wrap",
                wordBreak: "break-all",
              }}
            >
              {blocks.primaryCode}
            </pre>
          </div>

          {blocks.secondaryCode && (
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                <strong style={{ fontSize: "13px", color: "#334155" }}>{blocks.secondaryLabel}</strong>
                <button
                  type="button"
                  onClick={() => copyText("secondary", blocks.secondaryCode)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "6px 12px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: "#0f172a",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {copiedKey === "secondary" ? <Check size={14} /> : <Clipboard size={14} />}
                  {copiedKey === "secondary" ? "Copied!" : "Copy"}
                </button>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: "14px 16px",
                  borderRadius: "12px",
                  background: "#0f172a",
                  color: "#e2e8f0",
                  fontSize: "12.5px",
                  lineHeight: 1.55,
                  overflowX: "auto",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-all",
                }}
              >
                {blocks.secondaryCode}
              </pre>
            </div>
          )}

          {blocks.steps.length > 0 && (
            <div style={{ paddingTop: "8px", borderTop: "1px solid #e2e8f0" }}>
              <strong style={{ display: "block", fontSize: "13px", marginBottom: "8px", color: "#334155" }}>
                Quick Steps
              </strong>
              <ol style={{ margin: 0, paddingLeft: "18px", fontSize: "13px", color: "#475569", lineHeight: 1.65 }}>
                {blocks.steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
