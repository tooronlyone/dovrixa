const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, nativeImage, shell, session, screen, dialog, safeStorage } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { spawn, spawnSync } = require("node:child_process");
const { randomUUID, randomBytes } = require("node:crypto");
const WebSocket = require("ws");
const { GATEWAY_PORT, checkUrl, cleanName, serverKey, probe, createGateway } = require("./connections.cjs");
const { BREAK_CHOICES, loadWork, createWorkRounds } = require("./work-rounds.cjs");

const CONFIG_DIR = path.join(os.homedir(), ".dovrixa");
const CONFIG_PATH = path.join(CONFIG_DIR, "desktop-bridge.json");
const LEGACY_CONFIG_PATH = path.join(CONFIG_DIR, "bridge-config.json");

let mainWindow = null;
let tray = null;
let ws = null;
let pingTimer = null;
let reconnectTimer = null;
let reconnectAttempt = 0;
let isQuitting = false;

const activeRuns = new Map();
const pendingTimers = new Map();
const pendingEvents = new Map();
const answeredRuns = new Set(); // AIs whose current run succeeded
const logs = [];

let runtimeState = {
  status: "disconnected", // disconnected | connecting | connected | reconnecting | paused
  paused: false,
  autoStart: false,
  url: "https://dovrixa.d-hag.com",
  token: "",
  organizationId: "",
  organizationName: "",
  userName: "",
  userEmail: "",
  agents: [],
  runners: {},
  sessions: {}, // agentId -> { type, id }: one resumable CLI conversation per AI
  connections: [], // tools the owner connected: { id, organizationId, name, host, toolCount, sealed }
  gatewaySecret: "",
  work: loadWork(null),
  detectedAis: { clis: [], windows: [], catalog: [] },
  mcpHealth: null,
  lastError: "",
};

function addLog(level, message) {
  const entry = {
    ts: new Date().toLocaleTimeString(),
    level,
    message,
  };
  logs.unshift(entry);
  if (logs.length > 120) logs.length = 120;
  if (!app.isPackaged) console.log(`[bridge ${entry.ts}] ${level}: ${message}`); // dev runs: mirror the Activity Log
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("bridge:log", entry);
  }
}

// What the window may see: never the connected tools' addresses, tokens or the gateway secret.
function stateForWindow() {
  return {
    ...runtimeState,
    gatewaySecret: undefined,
    connections: workspaceConnections().map(({ id, name, host, toolCount }) => ({ id, name, host, toolCount })),
    logs,
    quota: activeQuotaBlocks(),
    missingClis: missingClis(),
  };
}

function broadcastState() {
  updateTray();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("bridge:state", stateForWindow());
  }
}

function saveConfig() {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  const data = {
    url: runtimeState.url,
    token: runtimeState.token,
    organizationId: runtimeState.organizationId,
    organizationName: runtimeState.organizationName,
    userName: runtimeState.userName,
    userEmail: runtimeState.userEmail,
    paused: runtimeState.paused,
    autoStart: runtimeState.autoStart,
    agents: runtimeState.agents,
    runners: runtimeState.runners,
    sessions: runtimeState.sessions,
    connections: runtimeState.connections,
    gatewaySecret: runtimeState.gatewaySecret,
    work: runtimeState.work,
  };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(data, null, 2), "utf8");
}

function loadConfig() {
  const target = fs.existsSync(CONFIG_PATH)
    ? CONFIG_PATH
    : fs.existsSync(LEGACY_CONFIG_PATH)
      ? LEGACY_CONFIG_PATH
      : null;
  if (!target) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(target, "utf8"));
    runtimeState.url = parsed.url || runtimeState.url;
    runtimeState.token = parsed.token || "";
    runtimeState.organizationId = parsed.organizationId || "";
    runtimeState.organizationName = parsed.organizationName || "";
    runtimeState.userName = parsed.userName || "";
    runtimeState.userEmail = parsed.userEmail || "";
    runtimeState.paused = Boolean(parsed.paused);
    runtimeState.autoStart = Boolean(parsed.autoStart);
    runtimeState.agents = Array.isArray(parsed.agents) ? parsed.agents : [];
    runtimeState.runners = parsed.runners && typeof parsed.runners === "object" ? parsed.runners : {};
    runtimeState.sessions = parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {};
    runtimeState.connections = Array.isArray(parsed.connections) ? parsed.connections : [];
    runtimeState.gatewaySecret = typeof parsed.gatewaySecret === "string" ? parsed.gatewaySecret : "";
    Object.assign(runtimeState.work, loadWork(parsed.work));
  } catch (err) {
    addLog("error", `Failed to read config: ${err.message}`);
  }
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

let cachedTrayIcon = null;

function createTrayIcon(status) {
  if (!cachedTrayIcon) {
    const iconPath = path.join(__dirname, "assets", "tray-icon.png");
    if (fs.existsSync(iconPath)) {
      cachedTrayIcon = nativeImage.createFromPath(iconPath);
    }
  }
  if (cachedTrayIcon && !cachedTrayIcon.isEmpty()) {
    return cachedTrayIcon;
  }
  const zlib = require("node:zlib");
  const size = 16;
  const colors = {
    connected: [22, 163, 74, 255],
    connecting: [245, 158, 11, 255],
    reconnecting: [245, 158, 11, 255],
    paused: [100, 116, 139, 255],
    disconnected: [148, 163, 184, 255],
  };
  const [r, g, b, a] = colors[status] || colors.disconnected;
  const raw = Buffer.alloc(size * (1 + size * 4));
  const cx = 7.5;
  const cy = 7.5;
  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      const px = rowStart + 1 + x * 4;
      if (dist <= 6.2) {
        raw[px] = r;
        raw[px + 1] = g;
        raw[px + 2] = b;
        raw[px + 3] = a;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return nativeImage.createFromBuffer(png);
}

function updateTray() {
  if (!tray) return;
  tray.setImage(createTrayIcon(runtimeState.status));
  const statusLabel =
    runtimeState.status === "connected"
      ? `Connected: ${runtimeState.organizationName || "Dovrixa"}`
      : runtimeState.status === "paused"
        ? "Paused (Wakeups off)"
        : runtimeState.status === "reconnecting"
          ? "Reconnecting..."
          : runtimeState.status === "connecting"
            ? "Connecting..."
            : "Disconnected";

  tray.setToolTip(`Dovrixa Bridge — ${statusLabel}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: statusLabel, enabled: false },
      { type: "separator" },
      {
        label: "Open Dovrixa Chat",
        click: () => openChatWindow(),
      },
      {
        label: "Open Dovrixa Bridge",
        click: () => showWindow(),
      },
      {
        label: runtimeState.paused ? "Resume Wakeups" : "Pause Wakeups",
        click: () => togglePause(),
      },
      { type: "separator" },
      {
        label: "Quit",
        click: () => {
          isQuitting = true;
          stopAllLiveSessions();
          app.quit();
        },
      },
    ]),
  );
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// VS Code puts placeholder commands on PATH that only say "install the real CLI".
const isPlaceholderCli = (file) => /[\\/]copilot-shim[\\/]/i.test(file);

function commandExists(cmd) {
  const checker = process.platform === "win32" ? "where" : "which";
  const res = spawnSync(checker, [cmd], { encoding: "utf8", windowsHide: true });
  return res.status === 0 && String(res.stdout).split(/\r?\n/).some((line) => line.trim() && !isPlaceholderCli(line));
}

function getMcpClientTargets() {
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
  const targets = [
    {
      id: "antigravity",
      name: "Antigravity",
      configPath: path.join(home, ".gemini", "config", "mcp_config.json"),
      installed: fs.existsSync(path.join(home, ".gemini", "config")) || commandExists("agy"),
    },
    {
      id: "claude-desktop",
      name: "Claude Desktop",
      configPath:
        process.platform === "win32"
          ? path.join(appData, "Claude", "claude_desktop_config.json")
          : process.platform === "darwin"
            ? path.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json")
            : path.join(home, ".config", "Claude", "claude_desktop_config.json"),
      installed:
        process.platform === "win32"
          ? fs.existsSync(path.join(appData, "Claude"))
          : process.platform === "darwin"
            ? fs.existsSync(path.join(home, "Library", "Application Support", "Claude"))
            : fs.existsSync(path.join(home, ".config", "Claude")),
    },
    // Claude Code is intentionally not listed: writing every AI into ~/.claude.json loads all of
    // them (and their tools) into every Claude Code session. The bridge passes each AI its own
    // MCP config per wakeup instead (see writeAgentMcpConfig).
    {
      id: "cursor",
      name: "Cursor",
      configPath: path.join(home, ".cursor", "mcp.json"),
      installed: fs.existsSync(path.join(home, ".cursor")) || commandExists("cursor-agent"),
    },
    {
      id: "gemini-cli",
      name: "Gemini CLI",
      configPath: path.join(home, ".gemini", "settings.json"),
      installed: fs.existsSync(path.join(home, ".gemini")) && commandExists("gemini"),
    },
    {
      id: "windsurf",
      name: "Windsurf",
      configPath: path.join(home, ".codeium", "windsurf", "mcp_config.json"),
      installed: fs.existsSync(path.join(home, ".codeium", "windsurf")),
    },
    {
      id: "qwen-cli",
      name: "Qwen Code CLI",
      configPath: path.join(home, ".qwen", "settings.json"),
      installed: fs.existsSync(path.join(home, ".qwen")) && commandExists("qwen"),
    },
  ];
  return targets.filter((t) => t.installed);
}

function checkAndRepairClientConfig(target, agents, repair = true) {
  let parsed = {};
  let status = "ok";
  let note = "All agents configured";

  if (fs.existsSync(target.configPath)) {
    try {
      const raw = fs.readFileSync(target.configPath, "utf8").trim();
      parsed = raw ? JSON.parse(raw) : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Root JSON must be an object");
      }
    } catch (err) {
      if (!repair) {
        return { id: target.id, name: target.name, path: target.configPath, status: "broken", note: `Corrupt JSON: ${err.message}` };
      }
      try {
        fs.copyFileSync(target.configPath, `${target.configPath}.bak`);
      } catch { /* ignore backup error */ }
      parsed = {};
      status = "repaired";
      note = "Repaired corrupt JSON (backup saved)";
    }
  } else if (!repair) {
    return { id: target.id, name: target.name, path: target.configPath, status: "missing", note: "Config file not created yet" };
  } else {
    status = "repaired";
    note = "Created MCP config";
  }

  if (!parsed.mcpServers || typeof parsed.mcpServers !== "object" || Array.isArray(parsed.mcpServers)) {
    if (!repair) {
      return { id: target.id, name: target.name, path: target.configPath, status: "missing", note: "Waiting for server MCP tokens" };
    }
    parsed.mcpServers = {};
    status = "repaired";
  }

  let changed = status === "repaired";
  let missingAgents = 0;
  for (const agent of agents) {
    if (!agent.mcpUrl || !agent.mcpToken || !agent.mcpServer) continue;
    const expectedAuth = `Bearer ${agent.mcpToken}`;
    const current = parsed.mcpServers[agent.mcpServer];
    const currentUrl = current?.url || current?.serverUrl;
    const currentAuth = current?.headers?.Authorization;
    if (!current || currentUrl !== agent.mcpUrl || currentAuth !== expectedAuth) {
      if (repair) {
        parsed.mcpServers[agent.mcpServer] = {
          type: "http",
          url: agent.mcpUrl,
          headers: { Authorization: expectedAuth },
        };
        changed = true;
      } else {
        missingAgents += 1;
      }
    }
  }

  if (!repair && missingAgents > 0) {
    return { id: target.id, name: target.name, path: target.configPath, status: "missing", note: `${missingAgents} agent(s) missing` };
  }

  if (changed && repair) {
    fs.mkdirSync(path.dirname(target.configPath), { recursive: true });
    fs.writeFileSync(target.configPath, JSON.stringify(parsed, null, 2), "utf8");
    status = "repaired";
    note = `Updated ${agents.length} MCP server${agents.length === 1 ? "" : "s"}`;
  }

  return { id: target.id, name: target.name, path: target.configPath, status, note };
}

async function verifyAgentMcpLive(agent, attempt = 1) {
  if (!agent.mcpUrl || !agent.mcpToken) {
    return {
      id: agent.id,
      displayName: agent.displayName,
      role: agent.role,
      mcpServer: agent.mcpServer,
      ok: false,
      error: "Server did not provide MCP token (redeploy Dovrixa server to enable auto-MCP)",
    };
  }
  try {
    const initRes = await fetch(agent.mcpUrl, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        Connection: "close",
        Authorization: `Bearer ${agent.mcpToken}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "dovrixa-desktop-bridge", version: "1.0.0" },
        },
      }),
    });
    if (!initRes.ok) {
      if ((initRes.status >= 500 || initRes.status === 429) && attempt < 4) {
        await new Promise((r) => setTimeout(r, 500 * attempt));
        return verifyAgentMcpLive(agent, attempt + 1);
      }
      return {
        id: agent.id,
        displayName: agent.displayName,
        role: agent.role,
        mcpServer: agent.mcpServer,
        ok: false,
        error: `HTTP ${initRes.status}`,
      };
    }
    const initJson = await initRes.json();
    if (initJson.error) {
      return {
        id: agent.id,
        displayName: agent.displayName,
        role: agent.role,
        mcpServer: agent.mcpServer,
        ok: false,
        error: initJson.error.message || "RPC initialize failed",
      };
    }

    const toolsRes = await fetch(agent.mcpUrl, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        Connection: "close",
        Authorization: `Bearer ${agent.mcpToken}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    if (!toolsRes.ok && (toolsRes.status >= 500 || toolsRes.status === 429) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 500 * attempt));
      return verifyAgentMcpLive(agent, attempt + 1);
    }
    const toolsJson = toolsRes.ok ? await toolsRes.json() : null;
    const toolCount = Array.isArray(toolsJson?.result?.tools) ? toolsJson.result.tools.length : 0;

    return {
      id: agent.id,
      displayName: agent.displayName,
      role: agent.role,
      mcpServer: agent.mcpServer,
      ok: toolCount > 0,
      toolCount,
      error: toolCount > 0 ? "" : "No tools returned",
    };
  } catch (err) {
    if (attempt < 4) {
      await new Promise((r) => setTimeout(r, 500 * attempt));
      return verifyAgentMcpLive(agent, attempt + 1);
    }
    return {
      id: agent.id,
      displayName: agent.displayName,
      role: agent.role,
      mcpServer: agent.mcpServer,
      ok: false,
      error: err.message || "Network error",
    };
  }
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  async function runWorker() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const count = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: count }, () => runWorker()));
  return results;
}

async function runMcpCheckRepairAndVerify() {
  const agents = runtimeState.agents || [];
  if (agents.length === 0) {
    runtimeState.mcpHealth = {
      checkedAt: new Date().toLocaleTimeString(),
      clients: [],
      agents: [],
      allConnected: false,
      connectedCount: 0,
      totalCount: 0,
    };
    broadcastState();
    return runtimeState.mcpHealth;
  }

  addLog("info", "Checking & repairing local MCP configs...");
  const targets = getMcpClientTargets();
  const hasMcpTokens = agents.some((a) => Boolean(a.mcpToken && a.mcpUrl));
  const clients = targets.map((t) => checkAndRepairClientConfig(t, agents, hasMcpTokens));
  const agentResults = await mapWithConcurrency(agents, 2, (a) => verifyAgentMcpLive(a));

  // Auto-heal pass: sequentially retry any transient failures so 1-click always succeeds
  for (let i = 0; i < agentResults.length; i++) {
    if (!agentResults[i].ok) {
      await new Promise((r) => setTimeout(r, 400));
      agentResults[i] = await verifyAgentMcpLive(agents[i]);
    }
  }

  const connectedCount = agentResults.filter((a) => a.ok).length;
  const allConnected = agents.length > 0 && connectedCount === agents.length;

  runtimeState.mcpHealth = {
    checkedAt: new Date().toLocaleTimeString(),
    clients,
    agents: agentResults,
    allConnected,
    connectedCount,
    totalCount: agents.length,
  };

  const repairedNames = clients.filter((c) => c.status === "repaired").map((c) => c.name);
  if (repairedNames.length > 0) {
    addLog("success", `Repaired MCP config for: ${repairedNames.join(", ")}`);
  }
  if (allConnected) {
    addLog("success", `Verified all ${connectedCount}/${agents.length} AI MCPs are connected!`);
  } else {
    addLog("warn", `MCP verification: ${connectedCount}/${agents.length} connected`);
  }
  broadcastState();
  return runtimeState.mcpHealth;
}

function lastJsonField(stdout, field) {
  const lines = String(stdout || "").trim().split(/\r?\n/).reverse();
  for (const line of lines) {
    const t = line.trim();
    if (!t.startsWith("{")) continue;
    try {
      const v = JSON.parse(t)[field];
      if (typeof v === "string" && /^[A-Za-z0-9-]{8,80}$/.test(v)) return v;
    } catch { /* not JSON */ }
  }
  return null;
}

// label/install: shown in the CLI picker. install.npm = one-click `npm install -g`, install.url = open the vendor page.
// sessionId: CLIs that support resuming one conversation return its id in JSON output, so each AI keeps one session.
const CLI_RUNNERS = [
  {
    id: "agy",
    label: "Antigravity CLI (agy)",
    install: { url: "https://antigravity.google/" },
    buildArgs: (prompt, _agent, sessionId) => [
      "--dangerously-skip-permissions", "-p", prompt, "--output-format", "json",
      ...(sessionId ? ["--conversation", sessionId] : []),
    ],
    parseSession: (stdout) => lastJsonField(stdout, "conversation_id"),
    // Live mode: one long-running process per AI; each wakeup is one NDJSON line on stdin.
    live: {
      args: (_agent, sessionId) => [
        "--dangerously-skip-permissions", "--input-format", "stream-json", "--output-format", "stream-json",
        ...(sessionId ? ["--conversation", sessionId] : []),
        "--print=",
      ],
      encode: (text) => JSON.stringify({ event: "user", message: { content: text } }),
      // Returns { done, ok, sessionId, error } once a line ends the turn; null for progress lines.
      parse: (line) => {
        let evt;
        try { evt = JSON.parse(line); } catch { return null; }
        if (evt?.event !== "result" || !evt.result) return null;
        return {
          done: true,
          ok: evt.result.status === "SUCCESS",
          sessionId: typeof evt.result.conversation_id === "string" ? evt.result.conversation_id : null,
          error: evt.result.error || "",
        };
      },
    },
  },
  {
    id: "claude",
    label: "Claude Code",
    install: { npm: "@anthropic-ai/claude-code" },
    parseSession: (stdout) => lastJsonField(stdout, "session_id"),
    // No --dangerously-skip-permissions: a chat message must never be able to make this PC run
    // shell commands. Only this AI's Dovrixa MCP tools and the owner's connected tools are allowed.
    buildArgs: (prompt, agent, sessionId) => {
      const configFile = writeAgentMcpConfig(agent);
      return [
        "--strict-mcp-config",
        ...(configFile ? ["--mcp-config", configFile] : []),
        // Connected tools are safe to list here: the gateway asks a person before anything that is not read-only.
        "--allowedTools", [agent.mcpServer, ...gatewayServers().map((s) => s.key)].map((name) => `mcp__${name}`).join(","),
        "--output-format", "json",
        ...(sessionId ? ["--resume", sessionId] : []),
        "-p", prompt,
      ];
    },
  },
  { id: "gemini", label: "Gemini CLI", install: { npm: "@google/gemini-cli" }, buildArgs: (prompt) => ["--yolo", "-p", prompt] },
  { id: "codex", label: "OpenAI Codex CLI", install: { npm: "@openai/codex" }, buildArgs: (prompt) => ["exec", "--full-auto", prompt] },
  { id: "cursor-agent", label: "Cursor CLI", install: { url: "https://cursor.com/cli" }, buildArgs: (prompt) => ["--force", "-p", prompt] },
  { id: "copilot", label: "GitHub Copilot CLI", install: { npm: "@github/copilot" }, buildArgs: (prompt) => ["--allow-all-tools", "-p", prompt] },
  { id: "opencode", label: "OpenCode", install: { npm: "opencode-ai" }, buildArgs: (prompt) => ["run", prompt] },
  { id: "aider", label: "Aider", install: { url: "https://aider.chat/docs/install.html" }, buildArgs: (prompt) => ["--message", prompt, "--yes"] },
  { id: "qwen", label: "Qwen Code", install: { npm: "@qwen-code/qwen-code" }, buildArgs: (prompt) => ["--yolo", "-p", prompt] },
  { id: "goose", label: "Goose", install: { url: "https://block.github.io/goose/docs/getting-started/installation" }, buildArgs: (prompt) => ["run", "-t", prompt] },
];

const CLI_RUNNER_MAP = Object.fromEntries(CLI_RUNNERS.map((r) => [r.id, r]));

function scanInstalledAis() {
  const clis = CLI_RUNNERS.map((r) => r.id).filter((cmd) => commandExists(cmd));
  const installed = new Set(clis);
  const catalog = CLI_RUNNERS.map((r) => ({
    id: r.id,
    label: r.label || r.id,
    installed: installed.has(r.id),
    install: r.install?.npm ? "npm" : r.install?.url ? "link" : "none",
    resumable: Boolean(r.parseSession),
  }));
  runtimeState.detectedAis = { clis, windows: [], catalog };
  addLog("info", `Scanned PC: CLIs=[${clis.join(", ") || "none"}]`);
  warnedMissingClis.clear();
  broadcastState();
  startWaitingAgents(); // a message may have been waiting for a CLI that is installed now
  return runtimeState.detectedAis;
}

const installingClis = new Set();

async function installCli(id) {
  const spec = CLI_RUNNER_MAP[id];
  if (!spec?.install) return { ok: false, error: "Unknown CLI" };
  if (spec.install.url) {
    void shell.openExternal(spec.install.url);
    addLog("info", `Opened the ${spec.label} install page. Install it, then press Rescan CLIs.`);
    return { ok: true, opened: true };
  }
  if (!commandExists("npm")) {
    void shell.openExternal("https://nodejs.org/en/download");
    addLog("warn", "Node.js (npm) is required for one-click install. Opened nodejs.org; install it and try again.");
    return { ok: false, error: "npm not found" };
  }
  if (installingClis.has(id)) return { ok: false, error: "Already installing" };
  installingClis.add(id);
  addLog("info", `Installing ${spec.label} (npm install -g ${spec.install.npm})...`);
  const ok = await new Promise((resolve) => {
    const child = spawn("npm", ["install", "-g", spec.install.npm], { shell: process.platform === "win32", windowsHide: true });
    let stderr = "";
    child.stderr?.on("data", (d) => { stderr += String(d); });
    child.on("error", (err) => { addLog("error", `Install failed: ${err.message}`); resolve(false); });
    child.on("close", (code) => {
      if (code === 0) resolve(true);
      else { addLog("error", `Install of ${spec.label} failed (${code}): ${stderr.trim().slice(-200)}`); resolve(false); }
    });
  });
  installingClis.delete(id);
  scanInstalledAis();
  if (ok) addLog("success", `${spec.label} installed. Sign in to it once from a terminal (run "${id}") before using it here.`);
  return { ok };
}

function quoteWinArg(arg) {
  const s = String(arg).replace(/"/g, "'");
  return /[\s&|<>^()"]/.test(s) ? `"${s}"` : s;
}

function buildWakeupPrompt(agent, evt) {
  const tools = workspaceConnections().map((c) => c.name);
  const toolsRule = tools.length
    ? `Tools the Founder connected: ${tools.join(", ")}. Use them only for work inside your role; a person is asked before any action that sends, posts, pays, changes or deletes. `
    : "";
  if (evt.workRound) {
    return (
      `Dovrixa CLI Bridge Work Round for ${agent.displayName} (${agent.role}): the break is over, continue the team's current work from exactly where it stopped. ` +
      `Use your Dovrixa MCP server "${agent.mcpServer}": call check_inbox and read anything unread, then check the latest private chats with the colleagues who own open tasks. ` +
      `Do not restart finished work and do not make a new plan. Send the next concrete task privately to at most 3 owning colleagues, each with a clear result to deliver. ` +
      `If everything is done, or the rest needs an answer from the Founder, send no colleague any message and stop. ` +
      `Write to the Founder only when something is finished or you need a decision that you have not asked for yet, in their own language and simple words. ` +
      toolsRule +
      `Then WAIT for the next bridge request (do NOT start a polling loop).`
    );
  }
  const channelLabel =
    evt.channel === "private"
      ? "private founder chat"
      : evt.channel === "ai_private"
        ? "AI-to-AI private chat"
        : "board group chat";
  const groupRule = evt.groupWake
    ? `This is a Founder message to the WHOLE group and every AI was woken for it, so do not wait for your manager to delegate it. ` +
      (String(agent.role).toUpperCase() === "CEO"
        ? `You are the CEO: always reply on the board with the main answer. `
        : `Reply on the board in 1-3 short sentences if the Founder asked everyone to answer or your own role has something useful to add; ` +
          `otherwise read it and stay silent. Do not repeat what a colleague already said. `)
    : "";
  return (
    `Dovrixa CLI Bridge Wakeup for ${agent.displayName} (${agent.role}): ` +
    `New ${channelLabel} message from ${evt.senderName || "team"}. ` +
    `Use your Dovrixa MCP server "${agent.mcpServer}": call check_inbox (if that tool is missing, call the three unread-count tools), read only the channels with unread messages ` +
    `(read_unread_messages / read_private_messages / read_ai_private_messages) and respond appropriately. ` +
    `Anything the Founder will read (board or private) OVERRIDES other formats: write in the Founder's own language and script ` +
    `(e.g. Roman Urdu), simple everyday words, max ~120 words unless they ask for detail: first the direct answer, then what is done ` +
    `and what is stuck (max 3 bullets), then what you need from the Founder, if anything. No mode labels, codes like G-01, ` +
    `internal tool names or jargon (BLUF, MECE, DRI, Layer-2). State bad news and unknown facts plainly. ` +
    groupRule +
    toolsRule +
    `If the raise_hand tool exists, use it instead of a normal private message when you are blocked, need an approval (type hand) or need an answer to continue (type question); ` +
    `if check_inbox lists raisedToYou, answer those colleagues first. ` +
    `If nothing is new, stop without writing. Then WAIT for the next bridge request (do NOT start a polling loop).`
  );
}

// ---------------------------------------------------------------------------
// Connected tools (see connections.cjs). Addresses and tokens are sealed with the operating
// system's key store; CLIs only ever see the local gateway.
// ---------------------------------------------------------------------------
const APPROVAL_TIMEOUT_MS = 2 * 60 * 1000; // well below the 5 minute CLI turn limit
let gatewayReady = false;

function workspaceConnections() {
  return runtimeState.organizationId
    ? runtimeState.connections.filter((c) => c.organizationId === runtimeState.organizationId)
    : [];
}

function gatewayServers() {
  if (!gatewayReady) return [];
  return workspaceConnections().map((c) => ({
    key: serverKey(c.name),
    config: {
      type: "http",
      url: `http://127.0.0.1:${GATEWAY_PORT}/mcp/${c.id}`,
      headers: { Authorization: `Bearer ${runtimeState.gatewaySecret}` },
    },
  }));
}

const gateway = createGateway({
  log: addLog,
  secret: () => runtimeState.gatewaySecret,
  resolve: (id) => {
    const found = workspaceConnections().find((c) => c.id === id);
    if (!found) return null;
    try {
      const { url, token } = JSON.parse(safeStorage.decryptString(Buffer.from(found.sealed, "base64")));
      return { name: found.name, url, token };
    } catch {
      addLog("error", `${found.name} can no longer be opened on this computer. Remove it and connect it again.`);
      return null;
    }
  },
  approve: async ({ name, tool, args }) => {
    const full = JSON.stringify(args, null, 2);
    const detail = full.length > 1500 ? `${full.slice(0, 1500)}\n… and ${full.length - 1500} more characters that are not shown` : full;
    showNativeNotification("Dovrixa: permission needed", `Your AI team wants to use ${name}: ${tool}`);
    const { response } = await dialog.showMessageBox({
      type: "question",
      title: "Dovrixa: permission needed",
      message: `Your AI team wants to use ${name}: ${tool}`,
      detail: `This may send, post, pay, change or delete something. Details:\n\n${detail}`,
      buttons: ["Allow once", "Don't allow"],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      signal: AbortSignal.timeout(APPROVAL_TIMEOUT_MS), // no answer closes it as "Don't allow"
    });
    return response === 0;
  },
});

async function startGateway() {
  if (!runtimeState.gatewaySecret) {
    runtimeState.gatewaySecret = randomBytes(32).toString("base64url");
    saveConfig();
  }
  try {
    await gateway.listen();
    gatewayReady = true;
  } catch (err) {
    addLog("error", `Connected tools are off: ${err.code === "EADDRINUSE" ? `port ${GATEWAY_PORT} is used by another program` : err.message}`);
  }
  syncGatewayConfigs();
}

// CLIs other than Claude Code read their own config file, so connected tools are listed there.
// Only entries that point at this gateway are ever added, updated or removed.
const GATEWAY_CLIENTS = new Set(["antigravity", "cursor", "gemini-cli", "qwen-cli"]);

function syncGatewayConfigs() {
  const wanted = Object.fromEntries(gatewayServers().map((s) => [s.key, s.config]));
  const ours = (entry) => String(entry?.url || "").startsWith(`http://127.0.0.1:${GATEWAY_PORT}/mcp/`);
  for (const target of getMcpClientTargets().filter((t) => GATEWAY_CLIENTS.has(t.id))) {
    try {
      const raw = fs.existsSync(target.configPath) ? fs.readFileSync(target.configPath, "utf8").trim() : "";
      const parsed = raw ? JSON.parse(raw) : {};
      const current = parsed.mcpServers && typeof parsed.mcpServers === "object" ? parsed.mcpServers : {};
      const next = { ...Object.fromEntries(Object.entries(current).filter(([, entry]) => !ours(entry))), ...wanted };
      if (JSON.stringify(next) === JSON.stringify(current)) continue;
      fs.mkdirSync(path.dirname(target.configPath), { recursive: true });
      fs.writeFileSync(target.configPath, JSON.stringify({ ...parsed, mcpServers: next }, null, 2), "utf8");
    } catch (err) {
      addLog("warn", `Could not update connected tools for ${target.name}: ${err.message}`);
    }
  }
}

// Running CLIs loaded their tool list at start: restart idle ones so the change is seen.
function connectionsChanged() {
  saveConfig();
  syncGatewayConfigs();
  for (const id of [...liveSessions.keys()]) if (!activeRuns.get(id)) stopLiveSession(id, "connected tools changed");
  broadcastState();
}

async function addConnection({ name, url, token }) {
  if (!runtimeState.organizationId) throw new Error("Sign in to your workspace first.");
  if (!gatewayReady) throw new Error("Connected tools are off right now. See the Activity page.");
  if (!safeStorage.isEncryptionAvailable()) throw new Error("This computer cannot store the access token safely.");
  const label = cleanName(name);
  if (label.length < 2 || serverKey(label) === "tool-") throw new Error("Give the tool a short name, for example Email.");
  if (workspaceConnections().some((c) => serverKey(c.name) === serverKey(label))) throw new Error(`${label} is already connected.`);
  const target = { url: checkUrl(url), token: String(token || "").trim() };
  const tools = await probe(target);
  const id = randomUUID();
  gateway.remember(id, tools);
  runtimeState.connections.push({
    id,
    organizationId: runtimeState.organizationId,
    name: label,
    host: new URL(target.url).host,
    toolCount: tools.length,
    sealed: safeStorage.encryptString(JSON.stringify(target)).toString("base64"),
  });
  addLog("success", `Connected ${label} (${tools.length} tools, ${tools.filter((t) => t.readOnly).length} read-only).`);
  connectionsChanged();
}

function removeConnection(id) {
  const found = workspaceConnections().find((c) => c.id === id);
  if (!found) return;
  runtimeState.connections = runtimeState.connections.filter((c) => c !== found);
  gateway.forget(id);
  addLog("info", `Removed ${found.name}.`);
  connectionsChanged();
}

// Writes the MCP config for a single AI (token included, so owner-only file mode).
function writeAgentMcpConfig(agent) {
  if (!agent || !agent.mcpUrl || !agent.mcpToken || !agent.mcpServer) return null;
  try {
    const dir = path.join(app.getPath("userData"), "agent-mcp");
    fs.mkdirSync(dir, { recursive: true });
    const safeId = String(agent.id).replace(/[^a-zA-Z0-9-]/g, "");
    const file = path.join(dir, `${safeId}.json`);
    const config = {
      mcpServers: {
        [agent.mcpServer]: { type: "http", url: agent.mcpUrl, headers: { Authorization: `Bearer ${agent.mcpToken}` } },
        ...Object.fromEntries(gatewayServers().map((s) => [s.key, s.config])),
      },
    };
    fs.writeFileSync(file, JSON.stringify(config, null, 2), { encoding: "utf8", mode: 0o600 });
    return file;
  } catch (err) {
    addLog("error", `Could not write MCP config for ${agent.displayName}: ${err.message}`);
    return null;
  }
}

function agentWorkDir(agent) {
  const safeId = String(agent?.id || "default").replace(/[^a-zA-Z0-9-]/g, "") || "default";
  const dir = path.join(app.getPath("userData"), "agent-work", safeId);
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ignore */ }
  return dir;
}

function runCliAgent(runner, prompt, agent, sessionId) {
  return new Promise((resolve) => {
    const type = runner.type || runner.command || "agy";
    const cmd = runner.command || type;
    const spec = CLI_RUNNER_MAP[type];
    const args = spec ? spec.buildArgs(prompt, agent, sessionId) : ["-p", prompt];
    const isWin = process.platform === "win32";
    const spawnArgs = isWin ? args.map(quoteWinArg) : args;
    const child = spawn(cmd, spawnArgs, {
      stdio: ["ignore", "pipe", "pipe"],
      shell: isWin,
      windowsHide: true,
      cwd: agentWorkDir(agent), // each AI gets its own folder, so CLI sessions never mix
    });

    let stderr = "";
    let stdout = "";
    child.stdout?.on("data", (d) => {
      if (stdout.length < 200_000) stdout += String(d);
    });
    child.stderr?.on("data", (d) => {
      stderr += String(d);
    });

    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        addLog("error", `CLI ${cmd} timed out after 5m`);
        try { child.kill(); } catch { /* ignore */ }
        resolve({ ok: false, stdout });
      }
    }, 5 * 60 * 1000);

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      addLog("error", `CLI ${cmd} failed: ${err.message}`);
      resolve({ ok: false, stdout });
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        addLog("success", `CLI ${cmd} completed wakeup`);
        resolve({ ok: true, stdout });
      } else {
        // 127 / 9009: the shell (or a placeholder) could not find the real program.
        if (code === 127 || code === 9009 || /is not recognized as an internal|command not found/i.test(stderr)) markCliMissing(runner.type || cmd);
        addLog("error", `CLI ${cmd} exited (${code}): ${stderr.trim().slice(0, 180) || "check CLI installation/login"}`);
        resolve({ ok: false, stdout, error: stderr });
      }
    });
  });
}

function showNativeNotification(title, body) {
  if (Notification.isSupported()) {
    new Notification({ title, body }).show();
  }
}

// CLI usage limits: when a CLI says its quota is used up, stop calling it, keep the messages
// waiting, and continue by itself once the limit resets.
const quotaBlocks = new Map(); // CLI type -> { until, timer }

function activeQuotaBlocks() {
  return [...quotaBlocks].map(([type, q]) => ({ type, label: CLI_RUNNER_MAP[type]?.label || type, until: q.until }));
}

function quotaResetMs(errorText) {
  const text = String(errorText || "");
  if (!/quota (reached|exceeded)|RESOURCE_EXHAUSTED|usage limit reached/i.test(text)) return null;
  const m = text.match(/resets in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/i);
  const ms = m ? ((Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0)) * 1000 : 0;
  return ms || 15 * 60 * 1000; // no time given: try again in 15 minutes
}

function blockForQuota(type, ms) {
  if (quotaBlocks.has(type)) return;
  const until = Date.now() + ms;
  const at = new Date(until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const timer = setTimeout(() => {
    quotaBlocks.delete(type);
    addLog("info", `${type} limit should have reset; continuing with waiting messages.`);
    broadcastState();
    startWaitingAgents();
  }, ms + 5000);
  quotaBlocks.set(type, { until, timer });
  addLog("warn", `${type} usage limit reached. New messages will wait and be answered after ${at}, or choose another CLI under Agents.`);
  showNativeNotification("Dovrixa: AI usage limit reached", `${CLI_RUNNER_MAP[type]?.label || type} is available again at ${at}.`);
  broadcastState();
}

function runnerFor(agentId) {
  return runtimeState.runners[agentId] || defaultRunnerForDetected();
}

const warnedMissingClis = new Set();

function isCliMissing(runner) {
  const type = runner.type || runner.command;
  const item = runner.mode === "cli" && runtimeState.detectedAis.catalog.find((c) => c.id === type);
  return Boolean(item && !item.installed);
}

// CLIs chosen for an AI but not on this computer: their messages wait until one is installed or chosen.
function missingClis() {
  const byType = new Map();
  for (const agent of runtimeState.agents) {
    const runner = runnerFor(agent.id);
    if (!isCliMissing(runner)) continue;
    const type = runner.type || runner.command;
    const entry = byType.get(type) || { type, label: CLI_RUNNER_MAP[type]?.label || type, agents: [] };
    entry.agents.push(agent.displayName);
    byType.set(type, entry);
  }
  return [...byType.values()];
}

function markCliMissing(type) {
  const item = runtimeState.detectedAis.catalog.find((c) => c.id === type);
  if (!item) return;
  item.installed = false;
  runtimeState.detectedAis.clis = runtimeState.detectedAis.clis.filter((c) => c !== type);
  broadcastState();
}

function warnCliMissing(type) {
  if (warnedMissingClis.has(type)) return;
  warnedMissingClis.add(type);
  const label = CLI_RUNNER_MAP[type]?.label || type;
  addLog("warn", `${label} is not installed on this computer. Messages for its AIs are waiting: install it or choose another CLI under Agents.`);
  showNativeNotification("Dovrixa: CLI not installed", `${label} is not installed. Choose another CLI under Agents.`);
}

function isBlocked(runner) {
  return isQuotaBlocked(runner) || isCliMissing(runner);
}

function isQuotaBlocked(runner) {
  return runner.mode === "cli" && quotaBlocks.has(runner.type || runner.command || "agy");
}

// A group message can wake all 25 AIs: run a few at a time so the computer stays usable.
const MAX_PARALLEL_RUNS = 4;
const MAX_WARM_SESSIONS = 5;

function runningCount() {
  let n = 0;
  for (const busy of activeRuns.values()) if (busy) n += 1;
  return n;
}

// Start waiting AIs as slots free up: direct messages first, then the CEO, then arrival order.
function startWaitingAgents() {
  if (runtimeState.paused) return;
  for (const id of pendingEvents.keys()) {
    const runner = runnerFor(id);
    if (isCliMissing(runner)) warnCliMissing(runner.type || runner.command);
  }
  const rank = (id) => {
    if (!pendingEvents.get(id)?.groupWake) return 0;
    const agent = runtimeState.agents.find((a) => a.id === id);
    return String(agent?.role).toUpperCase() === "CEO" ? 1 : 2;
  };
  const waiting = [...pendingEvents.keys()]
    .filter((id) => !activeRuns.get(id) && !pendingTimers.has(id) && !isBlocked(runnerFor(id)))
    .sort((a, b) => rank(a) - rank(b));
  for (const id of waiting) {
    if (runningCount() >= MAX_PARALLEL_RUNS) return;
    void processAgent(id);
  }
}

// Keep only the most recently used idle CLI processes open; the rest resume by session id.
function trimWarmSessions() {
  const idle = [...liveSessions.keys()].filter((id) => !activeRuns.get(id));
  for (const id of idle.slice(0, Math.max(0, idle.length - MAX_WARM_SESSIONS))) stopLiveSession(id);
}

async function processAgent(agentId) {
  if (runtimeState.paused || activeRuns.get(agentId)) return;
  const evt = pendingEvents.get(agentId);
  if (!evt) return;
  if (isBlocked(runnerFor(agentId))) return; // stays pending until the limit resets or the CLI is installed
  if (runningCount() >= MAX_PARALLEL_RUNS) return; // stays pending; started when a slot frees up
  pendingEvents.delete(agentId);

  const agent = runtimeState.agents.find((a) => a.id === agentId) || {
    id: agentId,
    displayName: agentId,
    role: "AI",
    mcpServer: "dovrixa-ai",
  };
  const runner = runnerFor(agentId);
  const prompt = buildWakeupPrompt(agent, evt);

  activeRuns.set(agentId, true);
  addLog("info", `Waking ${agent.displayName} (${agent.role}) via ${runner.mode.toUpperCase()} [${evt.reason || "direct"}]`);
  try {
    if (runner.mode === "notify") {
      showNativeNotification(`Dovrixa: ${agent.displayName} (${agent.role})`, evt.preview || "New message");
      addLog("success", `Notification shown for ${agent.displayName}`);
    } else {
      const ok = await runAgentWithSession(runner, prompt, agent);
      if (evt.workRound && !ok) workRounds.onRoundFailed();
      // Usage limit or missing CLI: put the message back so it is answered later.
      if (isBlocked(runner) && !pendingEvents.has(agentId) && !answeredRuns.has(agentId)) pendingEvents.set(agentId, evt);
    }
  } finally {
    activeRuns.set(agentId, false);
    answeredRuns.delete(agentId);
    trimWarmSessions();
    startWaitingAgents();
  }
}

// Resume the AI's own CLI conversation so it keeps context between messages; start fresh
// (and remember the new id) if there is none or the old one can no longer be resumed.
// ---------------------------------------------------------------------------
// Live CLI sessions: keep one CLI process per AI running and send each wakeup to it,
// instead of starting a new process per message. Saves startup time and most of the
// prompt tokens (the CLI keeps its context warm). Closed after LIVE_IDLE_MS without
// messages; the next message reopens it with the same conversation id.
// ---------------------------------------------------------------------------
const LIVE_IDLE_MS = 10 * 60 * 1000;
const LIVE_TURN_TIMEOUT_MS = 5 * 60 * 1000;
const liveSessions = new Map(); // agentId -> { child, type, buffer, pending, idleTimer }

function resolveExecutable(cmd) {
  if (process.platform !== "win32") return { file: cmd, shell: false };
  const res = spawnSync("where", [cmd], { encoding: "utf8", windowsHide: true });
  const first = String(res.stdout || "").split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  if (first && /\.exe$/i.test(first)) return { file: first, shell: false };
  return { file: cmd, shell: true }; // .cmd/.ps1 shims need the shell
}

function stopLiveSession(agentId, reason) {
  const live = liveSessions.get(agentId);
  if (!live) return;
  liveSessions.delete(agentId);
  if (live.idleTimer) clearTimeout(live.idleTimer);
  if (live.pending) live.pending.finish({ ok: false, error: reason || "closed" });
  try { live.child.stdin.end(); } catch { /* ignore */ }
  setTimeout(() => { try { live.child.kill(); } catch { /* ignore */ } }, 3000);
  if (reason) addLog("info", `Closed live session for ${agentId.slice(0, 8)} (${reason}).`);
}

function stopAllLiveSessions(reason) {
  for (const id of [...liveSessions.keys()]) stopLiveSession(id, reason);
}

function startLiveSession(agent, runner, spec, sessionId) {
  const type = runner.type || runner.command;
  const exe = resolveExecutable(runner.command || type);
  const args = spec.live.args(agent, sessionId);
  const child = spawn(exe.file, exe.shell && process.platform === "win32" ? args.map(quoteWinArg) : args, {
    stdio: ["pipe", "pipe", "pipe"],
    shell: exe.shell,
    windowsHide: true,
    cwd: agentWorkDir(agent),
  });
  const live = { child, type, buffer: "", pending: null, idleTimer: null, stderr: "" };
  child.stdout.on("data", (d) => {
    live.buffer += String(d);
    let nl;
    while ((nl = live.buffer.indexOf("\n")) >= 0) {
      const line = live.buffer.slice(0, nl).trim();
      live.buffer = live.buffer.slice(nl + 1);
      if (!line || !live.pending) continue;
      const parsed = spec.live.parse(line);
      if (parsed?.done) live.pending.finish(parsed);
    }
  });
  child.stderr.on("data", (d) => { live.stderr = (live.stderr + String(d)).slice(-2000); });
  child.on("error", (err) => {
    addLog("error", `Live ${type} failed for ${agent.displayName}: ${err.message}`);
    stopLiveSession(agent.id);
  });
  child.on("close", (code) => {
    if (liveSessions.get(agent.id)?.child === child) {
      liveSessions.delete(agent.id);
      if (live.idleTimer) clearTimeout(live.idleTimer);
      if (live.pending) live.pending.finish({ ok: false, error: `process exited (${code}) ${live.stderr.trim().slice(-160)}` });
    }
  });
  liveSessions.set(agent.id, live);
  addLog("info", `Started live ${type} session for ${agent.displayName}${sessionId ? ` (resuming ${sessionId.slice(0, 8)})` : ""}.`);
  return live;
}

function sendLiveTurn(live, spec, prompt) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => finish({ ok: false, error: "turn timed out after 5m" }), LIVE_TURN_TIMEOUT_MS);
    function finish(result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      live.pending = null;
      resolve(result);
    }
    live.pending = { finish };
    try {
      live.child.stdin.write(`${spec.live.encode(prompt)}\n`);
    } catch (err) {
      finish({ ok: false, error: err.message });
    }
  });
}

async function runLiveTurn(runner, prompt, agent, spec, type) {
  const saved = runtimeState.sessions[agent.id];
  const previous = saved && saved.type === type ? saved.id : null;
  let live = liveSessions.get(agent.id);
  if (live && live.type !== type) {
    stopLiveSession(agent.id, "CLI changed");
    live = null;
  }
  const reused = Boolean(live);
  if (!live) live = startLiveSession(agent, runner, spec, previous);
  if (live.idleTimer) clearTimeout(live.idleTimer);
  liveSessions.delete(agent.id); // re-insert so the map stays ordered by last use
  liveSessions.set(agent.id, live);

  const started = Date.now();
  let result = await sendLiveTurn(live, spec, prompt);
  if (!result.ok && !reused && previous && !quotaResetMs(result.error)) {
    // The saved conversation could not be resumed: start a fresh live session once.
    addLog("warn", `Could not resume ${agent.displayName}'s session (${result.error}); starting a new one.`);
    stopLiveSession(agent.id);
    live = startLiveSession(agent, runner, spec, null);
    result = await sendLiveTurn(live, spec, prompt);
  }

  if (result.ok && result.sessionId && result.sessionId !== previous) {
    runtimeState.sessions[agent.id] = { type, id: result.sessionId };
    saveConfig();
    addLog("info", `${agent.displayName} is using session ${result.sessionId.slice(0, 8)}...`);
  }
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  if (result.ok) {
    addLog("success", `${agent.displayName} replied via live ${type} in ${secs}s${reused ? " (warm)" : ""}`);
    const current = liveSessions.get(agent.id);
    if (current) {
      current.idleTimer = setTimeout(() => stopLiveSession(agent.id, "idle 10 min"), LIVE_IDLE_MS);
    }
  } else {
    addLog("error", `Live ${type} turn failed for ${agent.displayName}: ${result.error || "unknown error"}`);
    stopLiveSession(agent.id);
  }
  return result;
}

async function runAgentWithSession(runner, prompt, agent) {
  const type = runner.type || runner.command || "agy";
  const spec = CLI_RUNNER_MAP[type];
  if (spec?.live) {
    const live = await runLiveTurn(runner, prompt, agent, spec, type);
    if (live.ok) {
      answeredRuns.add(agent.id);
      return true;
    }
    const liveReset = quotaResetMs(live.error);
    if (liveReset) {
      blockForQuota(type, liveReset);
      return false;
    }
    addLog("warn", `Falling back to a one-shot ${type} run for ${agent.displayName}.`);
  }
  const finish = (result) => {
    const reset = result.ok ? null : quotaResetMs(`${result.error || ""} ${String(result.stdout).slice(-2000)}`);
    if (reset) blockForQuota(type, reset);
    if (result.ok) answeredRuns.add(agent.id);
    return result.ok;
  };
  if (!spec?.parseSession) return finish(await runCliAgent(runner, prompt, agent));
  const saved = runtimeState.sessions[agent.id];
  const previous = saved && saved.type === type ? saved.id : null;
  let result = await runCliAgent(runner, prompt, agent, previous);
  if (!result.ok && previous && !quotaResetMs(result.error)) {
    addLog("warn", `Could not resume ${agent.displayName}'s session; starting a new one.`);
    result = await runCliAgent(runner, prompt, agent, null);
  }
  const id = result.ok ? spec.parseSession(result.stdout) : null;
  if (id && id !== previous) {
    runtimeState.sessions[agent.id] = { type, id };
    saveConfig();
    addLog("info", `${agent.displayName} is using session ${id.slice(0, 8)}...`);
  }
  return finish(result);
}

function scheduleAgent(agentId, evt) {
  if (runtimeState.paused) {
    addLog("info", `Ignored wakeup for ${agentId} (bridge is paused)`);
    return;
  }
  // Never let a group wake hide a direct message that is still waiting.
  const waiting = pendingEvents.get(agentId);
  if (!((evt.groupWake || evt.workRound) && waiting && !waiting.groupWake)) pendingEvents.set(agentId, evt);
  const existing = pendingTimers.get(agentId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    pendingTimers.delete(agentId);
    startWaitingAgents();
  }, 2000);
  pendingTimers.set(agentId, timer);
}

// Break and continue (see work-rounds.cjs).
const workRounds = createWorkRounds({
  work: runtimeState.work,
  isBusy: () => runningCount() > 0 || pendingEvents.size > 0,
  isReady: () => runtimeState.status === "connected" && !runtimeState.paused,
  wakeCeo: () => {
    const ceo = runtimeState.agents.find((a) => String(a.role).toUpperCase() === "CEO");
    if (!ceo || runnerFor(ceo.id).mode !== "cli") return false;
    scheduleAgent(ceo.id, { event: "work_round", channel: "work_round", workRound: true, reason: "work_round" });
    return true;
  },
  save: () => { saveConfig(); broadcastState(); },
  log: addLog,
});

function isAiSender(evt) {
  const role = String(evt.senderRole || "").toLowerCase();
  const name = String(evt.senderName || "").toLowerCase();
  if (runtimeState.userName && name === runtimeState.userName.toLowerCase() &&
      !runtimeState.agents.some((a) => String(a.displayName).toLowerCase() === name)) return false;
  return runtimeState.agents.some((a) => String(a.role).toLowerCase() === role);
}

// Who wakes up: a private message wakes only its own AI; a person's group message wakes every AI
// unless it @mentions someone; an AI's own group post never wakes the whole team (no reply loops).
function routeWakeup(evt) {
  const direct = { ids: evt.targetAgentIds, evt };
  if (evt.channel !== "board") return direct;
  const fromAi = isAiSender(evt);
  if (evt.reason === "coordinator_default") {
    // The server's default target is the CEO; when the CEO posts it falls to an unrelated AI, so skip it.
    if (fromAi) return String(evt.senderRole).toUpperCase() === "CEO" ? { ids: [], evt } : direct;
    const ids = [...new Set([...evt.targetAgentIds, ...runtimeState.agents.map((a) => a.id)])];
    return { ids, evt: { ...evt, groupWake: true } };
  }
  if (evt.reason === "broadcast" && !fromAi) return { ids: evt.targetAgentIds, evt: { ...evt, groupWake: true } };
  return direct;
}

function defaultRunnerForDetected() {
  const firstCli = runtimeState.detectedAis.clis[0];
  if (firstCli) {
    return { mode: "cli", type: firstCli, command: firstCli };
  }
  return { mode: "notify" };
}

function cleanupSocket() {
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    try { ws.removeAllListeners(); ws.close(); } catch { /* ignore */ }
    ws = null;
  }
}

function connectWebSocket() {
  cleanupSocket();
  if (!runtimeState.token || !runtimeState.url) {
    runtimeState.status = "disconnected";
    broadcastState();
    return;
  }
  if (runtimeState.paused) {
    runtimeState.status = "paused";
    broadcastState();
    return;
  }

  const baseUrl = runtimeState.url.replace(/\/+$/, "");
  const wsUrl = `${baseUrl.replace(/^http/, "ws")}/api/bridge/ws?token=${encodeURIComponent(runtimeState.token)}`;
  runtimeState.status = reconnectAttempt > 0 ? "reconnecting" : "connecting";
  runtimeState.lastError = "";
  broadcastState();

  addLog("info", `Connecting to ${baseUrl}...`);
  ws = new WebSocket(wsUrl);

  ws.on("open", () => {
    reconnectAttempt = 0;
    runtimeState.status = "connected";
    addLog("success", `Connected to "${runtimeState.organizationName || baseUrl}" (0-polling realtime active)`);
    broadcastState();
    pingTimer = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send("ping");
    }, 25_000);
  });

  ws.on("message", (raw) => {
    const text = String(raw);
    if (text === "pong") return;
    try {
      const data = JSON.parse(text);
      if (data.event === "connected") return;
      if (data.event === "new_message" && Array.isArray(data.targetAgentIds)) {
        workRounds.onMessage({ fromPerson: !isAiSender(data), channel: data.channel });
        const route = routeWakeup(data);
        if (route.evt.groupWake) addLog("info", `Group message: waking ${route.ids.length} AIs, ${MAX_PARALLEL_RUNS} at a time.`);
        for (const agentId of route.ids) {
          scheduleAgent(agentId, route.evt);
        }
      }
    } catch {
      // Ignore malformed message
    }
  });

  ws.on("close", (code) => {
    cleanupSocket();
    if (runtimeState.paused || !runtimeState.token) return;
    reconnectAttempt += 1;
    const delay = Math.min(30_000, 1000 * Math.pow(2, Math.min(reconnectAttempt, 5)));
    runtimeState.status = "reconnecting";
    addLog("warn", `Disconnected (${code}). Reconnecting in ${delay / 1000}s...`);
    broadcastState();
    reconnectTimer = setTimeout(connectWebSocket, delay);
  });

  ws.on("error", (err) => {
    runtimeState.lastError = err.message || "WebSocket error";
    addLog("error", `Socket error: ${runtimeState.lastError}`);
  });
}

async function connectWithToken(url, token, user = null) {
  const cleanUrl = String(url || "https://dovrixa.d-hag.com").trim().replace(/\/+$/, "");
  const cleanToken = String(token || "").trim();
  if (!cleanToken) {
    throw new Error("Bridge token is required.");
  }

  const res = await fetch(`${cleanUrl}/api/bridge/info?token=${encodeURIComponent(cleanToken)}`);
  if (!res.ok) {
    const msg = await res.text();
    throw new Error(`Token verification failed (${res.status}): ${msg}`);
  }
  const info = await res.json();
  if (runtimeState.organizationId && info.organizationId !== runtimeState.organizationId) {
    stopAllLiveSessions("workspace changed");
    pendingEvents.clear();
    Object.assign(runtimeState.work, { active: false, inRound: false });
  }
  runtimeState.url = cleanUrl;
  runtimeState.token = cleanToken;
  runtimeState.organizationId = info.organizationId;
  runtimeState.organizationName = info.organizationName;
  if (user) {
    runtimeState.userName = user.displayName || "";
    runtimeState.userEmail = user.email || "";
  }
  runtimeState.agents = Array.isArray(info.agents) ? info.agents : [];
  runtimeState.paused = false;
  runtimeState.lastError = "";

  const nextRunners = { ...runtimeState.runners };
  const fallback = defaultRunnerForDetected();
  for (const agent of runtimeState.agents) {
    if (!nextRunners[agent.id]) {
      nextRunners[agent.id] = { ...fallback };
    }
  }
  runtimeState.runners = nextRunners;
  saveConfig();
  syncGatewayConfigs(); // connected tools belong to one workspace
  connectWebSocket();
  void runMcpCheckRepairAndVerify();
  return { ok: true };
}

function togglePause() {
  runtimeState.paused = !runtimeState.paused;
  saveConfig();
  if (runtimeState.paused) {
    cleanupSocket();
    stopAllLiveSessions("paused");
    runtimeState.status = "paused";
    addLog("warn", "Wakeups paused by user");
  } else {
    addLog("info", "Wakeups resumed");
    startWaitingAgents();
    connectWebSocket();
  }
  broadcastState();
}

function handleDeepLink(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "dovrixa:") return;
    const url = parsed.searchParams.get("url") || runtimeState.url;
    const token = parsed.searchParams.get("token") || "";
    if (token) {
      showWindow();
      void connectWithToken(url, token).catch((err) => {
        runtimeState.lastError = err.message;
        addLog("error", err.message);
        broadcastState();
      });
    }
  } catch {
    // Ignore invalid deep link
  }
}

// ---------------------------------------------------------------------------
// Dovrixa Chat inside the bridge window. The "Chat" tab hosts a <webview> with the
// normal Dovrixa web app, so there is no second UI to maintain and no second window.
// One login: signing in to the chat connects the bridge to the same workspace, and
// signing in to the bridge with email/password also signs the chat in.
// ---------------------------------------------------------------------------
const CHAT_PARTITION = "persist:dovrixa-chat"; // keeps the web login between restarts
const TRUSTED_LOGIN_HOSTS = new Set(["accounts.google.com"]);
let chatSessionReady = false;
let chatSyncTimer = null;
let chatSyncRunning = false;

function chatOrigin() {
  try {
    const u = new URL(runtimeState.url || "https://dovrixa.d-hag.com");
    return u.protocol === "https:" || u.hostname === "localhost" || u.hostname === "127.0.0.1" ? u.origin : null;
  } catch {
    return null;
  }
}

function isAllowedInChat(target) {
  try {
    const u = new URL(target);
    return u.origin === chatOrigin() || (u.protocol === "https:" && TRUSTED_LOGIN_HOSTS.has(u.hostname));
  } catch {
    return false;
  }
}

function openExternalSafely(target) {
  try {
    const u = new URL(target);
    if (u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:") void shell.openExternal(u.toString());
  } catch { /* ignore invalid URL */ }
}

function chatSession() {
  const ses = session.fromPartition(CHAT_PARTITION);
  if (!chatSessionReady) {
    chatSessionReady = true;
    // Only the Dovrixa site may use camera/mic (camera capture, calls) and notifications.
    const allowed = new Set(["media", "notifications", "clipboard-sanitized-write", "fullscreen"]);
    ses.setPermissionRequestHandler((wc, permission, callback) => {
      let pageOrigin = null;
      try { pageOrigin = new URL(wc.getURL()).origin; } catch { /* blank page */ }
      callback(allowed.has(permission) && pageOrigin === chatOrigin());
    });
    ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => allowed.has(permission) && requestingOrigin === chatOrigin());
  }
  return ses;
}

// Signing in to the chat connects (or re-points) the bridge to that same workspace.
async function syncBridgeFromChat() {
  const origin = chatOrigin();
  if (!origin || chatSyncRunning) return;
  chatSyncRunning = true;
  try {
    const res = await chatSession().fetch(`${origin}/api/bridge/info`, { cache: "no-store", credentials: "include" });
    if (res.status === 401) {
      addLog("info", "Chat is not signed in yet; the bridge will link after you sign in there.");
      return;
    }
    if (res.status === 403) {
      addLog("warn", "Chat account is not a workspace admin, so it cannot run the AI bridge. Sign in with the owner/admin account.");
      return;
    }
    if (!res.ok) {
      addLog("warn", `Chat/bridge link check failed (${res.status}).`);
      return;
    }
    const info = await res.json();
    if (!info?.bridgeToken || !info.organizationId) return;
    if (info.organizationId === runtimeState.organizationId && runtimeState.token) return; // already the same workspace
    addLog("info", `Chat is signed in to "${info.organizationName}"; connecting the bridge to it.`);
    await connectWithToken(origin, info.bridgeToken);
  } catch (err) {
    addLog("warn", `Could not link chat login to the bridge: ${err.message}`);
  } finally {
    chatSyncRunning = false;
  }
}

function scheduleChatSync() {
  if (chatSyncTimer) clearTimeout(chatSyncTimer);
  chatSyncTimer = setTimeout(() => void syncBridgeFromChat(), 800);
}

// Bridge email/password login also signs the chat in, so the user never logs in twice.
async function signInChat(identifier, password) {
  const origin = chatOrigin();
  if (!origin) return;
  try {
    await chatSession().clearStorageData({ storages: ["cookies"] });
    const res = await chatSession().fetch(`${origin}/api/auth/login`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ identifier, password }),
    });
    if (!res.ok) addLog("warn", `Chat sign-in failed (${res.status}); sign in once in the Chat tab.`);
    broadcastToRenderer("bridge:reloadChat");
  } catch (err) {
    addLog("warn", `Chat sign-in failed: ${err.message}`);
  }
}

async function signOutChat() {
  try {
    await chatSession().clearStorageData({ storages: ["cookies", "localstorage", "indexdb", "serviceworkers", "cachestorage"] });
  } catch { /* ignore */ }
  broadcastToRenderer("bridge:reloadChat");
}

function broadcastToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function openChatWindow() {
  showWindow();
  broadcastToRenderer("bridge:showView", "chat");
}

const CHAT_ZOOM = 0.88;
const CHAT_EMBED_CSS = fs.readFileSync(path.join(__dirname, "renderer", "chat-embed.css"), "utf8");

// Lock down the embedded chat <webview>: fixed partition, no preload/Node, Dovrixa origin only.
function hardenChatWebview(contents) {
  contents.on("will-attach-webview", (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.backgroundThrottling = false; // keeps AI notifications on time while the window is hidden
    webPreferences.partition = CHAT_PARTITION;
    params.partition = CHAT_PARTITION;
    if (params.src && params.src !== "about:blank" && !isAllowedInChat(params.src)) event.preventDefault();
  });
  contents.on("did-attach-webview", (_event, guest) => {
    chatSession();
    guest.setWindowOpenHandler(({ url }) => {
      try {
        if (new URL(url).origin === chatOrigin()) {
          void guest.loadURL(url);
          return { action: "deny" };
        }
      } catch { /* fall through */ }
      openExternalSafely(url);
      return { action: "deny" };
    });
    // Slightly smaller text and a lighter layout, so the chat fits next to the bridge menu.
    guest.on("dom-ready", () => {
      guest.setZoomFactor(CHAT_ZOOM);
      if (isAllowedInChat(guest.getURL())) void guest.insertCSS(CHAT_EMBED_CSS).catch(() => {});
    });
    // The chat page sets #alert-... when one of its notifications is clicked: bring the chat to the front.
    guest.on("did-navigate-in-page", (_e, url, isMainFrame) => {
      try {
        const u = new URL(url);
        if (!isMainFrame || u.origin !== chatOrigin() || !u.hash.startsWith("#alert-")) return;
      } catch { return; }
      showWindow();
      broadcastToRenderer("bridge:showView", "chat");
    });
    guest.on("will-navigate", (event, url) => {
      if (!isAllowedInChat(url)) {
        event.preventDefault();
        openExternalSafely(url);
      }
    });
    const onNav = (_e, url) => {
      try {
        const u = new URL(url);
        if (!app.isPackaged) console.log(`[chat] page ${u.pathname}`);
        if (u.origin === chatOrigin() && /^\/(chat|settings)/.test(u.pathname)) scheduleChatSync();
      } catch { /* ignore */ }
    };
    guest.on("did-navigate", onNav);
    guest.on("did-navigate-in-page", onNav);
  });
}

function createWindow() {
  const winIcon = path.join(__dirname, "assets", process.platform === "win32" ? "icon.ico" : "icon.png");
  // Never open larger than the usable screen (e.g. 1080p at 150% scaling), or the bottom is cut off.
  const area = screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BrowserWindow({
    width: Math.min(1360, area.width),
    height: Math.min(860, area.height),
    minWidth: 820,
    minHeight: 560,
    title: "Dovrixa Desktop Bridge",
    icon: winIcon,
    backgroundColor: "#090d16",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true, // the Chat tab embeds Dovrixa; see hardenChatWebview
    },
  });
  hardenChatWebview(mainWindow.webContents);
  if (!app.isPackaged) {
    mainWindow.webContents.on("console-message", (_e, level, message) => {
      if (level >= 2) console.log(`[renderer] ${message}`);
    });
  }

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));

  mainWindow.on("close", (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const deep = argv.find((a) => a.startsWith("dovrixa://"));
    if (deep) handleDeepLink(deep);
    showWindow();
  });

  app.on("will-quit", () => { stopAllLiveSessions(); gateway.close(); });

  app.on("open-url", (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });

  app.whenReady().then(() => {
    if (process.platform === "win32") {
      app.setAppUserModelId("com.dovrixa.desktopbridge");
    }
    app.setAsDefaultProtocolClient("dovrixa");
    loadConfig();

    tray = new Tray(createTrayIcon(runtimeState.status));
    tray.on("double-click", () => showWindow());
    updateTray();

    createWindow();
    scanInstalledAis();
    void startGateway();
    setInterval(() => workRounds.tick(), 30_000);

    const deepArg = process.argv.find((a) => a.startsWith("dovrixa://"));
    if (deepArg) {
      handleDeepLink(deepArg);
    } else if (runtimeState.token && !runtimeState.paused) {
      connectWebSocket();
    } else {
      broadcastState();
    }
  });
}

ipcMain.handle("bridge:getState", () => stateForWindow());

ipcMain.handle("bridge:addConnection", async (_e, payload) => {
  try {
    await addConnection(payload || {});
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.name === "TimeoutError" || err.message === "fetch failed" ? "The tool did not answer. Check the address and your internet." : err.message };
  }
});

ipcMain.handle("bridge:removeConnection", (_e, id) => {
  removeConnection(String(id || ""));
  return { ok: true };
});

ipcMain.handle("bridge:setWorkBreak", (_e, minutes) => {
  const value = Number(minutes);
  if (!BREAK_CHOICES.includes(value)) return { ok: false };
  runtimeState.work.breakMinutes = value;
  saveConfig();
  addLog("info", value ? `The team continues after a ${value} minute break.` : "Continue after a break is off.");
  broadcastState();
  return { ok: true };
});

ipcMain.handle("bridge:chatOrigin", () => chatOrigin());

ipcMain.handle("bridge:login", async (_e, { url, identifier, password }) => {
  try {
    const cleanUrl = String(url || "https://dovrixa.d-hag.com").trim().replace(/\/+$/, "");
    const cleanIdentifier = String(identifier || "").trim();
    const cleanPassword = String(password || "");
    if (!cleanIdentifier || !cleanPassword) {
      throw new Error("Email/phone and password are required.");
    }
    const res = await fetch(`${cleanUrl}/api/bridge/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: cleanIdentifier, password: cleanPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.bridgeToken) {
      throw new Error(data.error || `Sign-in failed (${res.status})`);
    }
    addLog("success", `Signed in as ${data.user?.displayName || cleanIdentifier}`);
    const result = await connectWithToken(cleanUrl, data.bridgeToken, data.user || null);
    await signInChat(cleanIdentifier, cleanPassword);
    return result;
  } catch (err) {
    runtimeState.lastError = err.message;
    addLog("error", err.message);
    broadcastState();
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("bridge:connect", async (_e, { url, token }) => {
  try {
    return await connectWithToken(url, token);
  } catch (err) {
    runtimeState.lastError = err.message;
    addLog("error", err.message);
    broadcastState();
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("bridge:disconnect", () => {
  cleanupSocket();
  runtimeState.token = "";
  runtimeState.organizationId = "";
  runtimeState.organizationName = "";
  runtimeState.userName = "";
  runtimeState.userEmail = "";
  runtimeState.agents = [];
  pendingEvents.clear();
  Object.assign(runtimeState.work, { active: false, inRound: false });
  syncGatewayConfigs();
  runtimeState.mcpHealth = null;
  runtimeState.lastError = "";
  runtimeState.status = "disconnected";
  saveConfig();
  stopAllLiveSessions("signed out");
  void signOutChat();
  addLog("info", "Signed out and cleared bridge session");
  broadcastState();
  return { ok: true };
});

ipcMain.handle("bridge:togglePause", () => {
  togglePause();
  return { paused: runtimeState.paused };
});

ipcMain.handle("bridge:setAutoStart", (_e, enabled) => {
  runtimeState.autoStart = Boolean(enabled);
  app.setLoginItemSettings({ openAtLogin: runtimeState.autoStart, args: ["--autostart"] });
  saveConfig();
  addLog("info", `Auto-start on login ${runtimeState.autoStart ? "enabled" : "disabled"}`);
  broadcastState();
  return { autoStart: runtimeState.autoStart };
});

ipcMain.handle("bridge:setAgentRunner", (_e, { agentId, runner }) => {
  stopLiveSession(agentId, "runner changed");
  runtimeState.runners[agentId] = runner;
  saveConfig();
  startWaitingAgents(); // a message may have been waiting for the previous CLI's limit
  addLog("info", `Updated runner for ${agentId}: ${runner.mode}${runner.type ? ` (${runner.type})` : runner.windowTitle ? ` (${runner.windowTitle})` : ""}`);
  broadcastState();
  return { ok: true };
});

ipcMain.handle("bridge:scanAis", () => scanInstalledAis());

ipcMain.handle("bridge:installCli", (_e, id) => installCli(String(id || "")));

ipcMain.handle("bridge:resetSession", (_e, agentId) => {
  stopLiveSession(agentId, "new session requested");
  delete runtimeState.sessions[agentId];
  saveConfig();
  addLog("info", `Started a fresh session for ${agentId} (next message opens a new conversation).`);
  broadcastState();
  return { ok: true };
});

ipcMain.handle("bridge:checkRepairMcps", async () => {
  if (runtimeState.token && runtimeState.url && runtimeState.agents.some((a) => !a.mcpToken)) {
    try {
      await connectWithToken(runtimeState.url, runtimeState.token);
      return runtimeState.mcpHealth;
    } catch {
      // Fall through to local check
    }
  }
  return await runMcpCheckRepairAndVerify();
});

ipcMain.handle("bridge:testWakeup", async (_e, agentId) => {
  const targetId = agentId || runtimeState.agents[0]?.id;
  if (!targetId) {
    addLog("warn", "No agents configured to test");
    return { ok: false };
  }
  if (!(await processAgent(targetId))) scheduleAgent(targetId, {
    event: "new_message",
    channel: "board",
    senderName: "Local Test",
    preview: "Local test wakeup from Dovrixa Desktop Bridge",
    reason: "direct",
  });
  return { ok: true };
});

ipcMain.handle("bridge:clearLogs", () => {
  logs.length = 0;
  broadcastState();
  return { ok: true };
});
