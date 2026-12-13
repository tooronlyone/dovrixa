const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");
const brandStatus = document.getElementById("brandStatus");
const quotaBanner = document.getElementById("quotaBanner");
const quotaText = document.getElementById("quotaText");
const autoStartToggle = document.getElementById("autoStartToggle");
const pauseBtn = document.getElementById("pauseBtn");
const serverUrlInput = document.getElementById("serverUrl");
const bridgeTokenInput = document.getElementById("bridgeToken");
const loginIdentifierInput = document.getElementById("loginIdentifier");
const loginPasswordInput = document.getElementById("loginPassword");
const loginBtn = document.getElementById("loginBtn");
const connectBtn = document.getElementById("connectBtn");
const disconnectBtn = document.getElementById("disconnectBtn");
const errorText = document.getElementById("errorText");
const loginErrorText = document.getElementById("loginErrorText");
const connectedBanner = document.getElementById("connectedBanner");
const connectedAvatar = document.getElementById("connectedAvatar");
const connectedOrg = document.getElementById("connectedOrg");
const connectedMeta = document.getElementById("connectedMeta");
const authFormWrap = document.getElementById("authFormWrap");
const tabLogin = document.getElementById("tabLogin");
const tabToken = document.getElementById("tabToken");
const loginPanel = document.getElementById("loginPanel");
const tokenPanel = document.getElementById("tokenPanel");
const detectedList = document.getElementById("detectedList");
const agentsList = document.getElementById("agentsList");
const agentCount = document.getElementById("agentCount");
const quickMcpStat = document.getElementById("quickMcpStat");
const navAgentBadge = document.getElementById("navAgentBadge");
const navMcpBadge = document.getElementById("navMcpBadge");
const navLogBadge = document.getElementById("navLogBadge");
const logList = document.getElementById("logList");
const mcpSummary = document.getElementById("mcpSummary");
const mcpDetails = document.getElementById("mcpDetails");
const checkMcpBtn = document.getElementById("checkMcpBtn");

const ALL_CLI_CHOICES = [
  "agy",
  "claude",
  "gemini",
  "codex",
  "cursor-agent",
  "copilot",
  "opencode",
  "aider",
  "qwen",
  "goose",
];

let currentState = null;
let hasAutoRoutedInitial = false;

function switchView(viewName) {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });
  document.querySelectorAll(".view").forEach((sec) => {
    sec.classList.toggle("active", sec.id === `view-${viewName}`);
  });
}

document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.view));
});

function setAuthTab(tab) {
  const isLogin = tab === "login";
  tabLogin.classList.toggle("active", isLogin);
  tabToken.classList.toggle("active", !isLogin);
  loginPanel.hidden = !isLogin;
  tokenPanel.hidden = isLogin;
}

tabLogin.addEventListener("click", () => setAuthTab("login"));
tabToken.addEventListener("click", () => setAuthTab("token"));

function catalogOf(detected) {
  const catalog = detected?.catalog;
  if (Array.isArray(catalog) && catalog.length > 0) return catalog;
  const found = new Set(detected?.clis || []);
  return ALL_CLI_CHOICES.map((id) => ({ id, label: id, installed: found.has(id), install: "none", resumable: false }));
}

function installButton(item) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn btn-primary btn-sm";
  btn.textContent = item.install === "link" ? "Get installer" : "Install";
  btn.title = item.install === "link" ? "Opens the official install page" : "One-click install with npm";
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = item.install === "link" ? "Opening..." : "Installing...";
    try {
      await window.dovrixaBridge.installCli(item.id);
    } finally {
      btn.disabled = false;
      btn.textContent = item.install === "link" ? "Get installer" : "Install";
    }
  });
  return btn;
}

// Every supported CLI is listed: installed ones are marked "Installed", the rest "Need to install" with a one-click install.
function renderDetected(detected) {
  detectedList.innerHTML = "";
  const catalog = [...catalogOf(detected)].sort((a, b) => Number(b.installed) - Number(a.installed));
  for (const item of catalog) {
    const row = document.createElement("div");
    row.className = "cli-row";
    const name = document.createElement("span");
    name.className = "cli-name";
    name.textContent = item.label;
    const status = document.createElement("span");
    status.className = item.installed ? "pill cli" : "pill need";
    status.textContent = item.installed ? "Installed" : "Need to install";
    row.append(name, status);
    if (!item.installed && item.install !== "none") row.append(installButton(item));
    detectedList.appendChild(row);
  }
}

function renderAgents(state) {
  const agents = state.agents || [];
  agentCount.textContent = String(agents.length);
  navAgentBadge.textContent = String(agents.length);
  agentsList.innerHTML = "";

  if (agents.length === 0) {
    agentsList.innerHTML = `
      <div class="empty-state">
        <div class="empty-title">No workspace connected</div>
        <div class="empty-sub">Open the <strong>Account</strong> tab in the sidebar to sign in.</div>
      </div>
    `;
    return;
  }

  const catalog = catalogOf(state.detectedAis);
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const cliChoices = [...catalog].sort((a, b) => Number(b.installed) - Number(a.installed)).map((c) => c.id);

  for (const agent of agents) {
    const runner = state.runners?.[agent.id] || { mode: "notify" };
    const row = document.createElement("div");
    row.className = "agent-row";

    const initials = String(agent.displayName || "AI")
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || "")
      .join("");

    const info = document.createElement("div");
    info.className = "agent-identity";
    const avatar = document.createElement("div");
    avatar.className = "agent-avatar";
    avatar.textContent = initials || "AI";
    const textWrap = document.createElement("div");
    textWrap.style.minWidth = "0";
    const nameEl = document.createElement("div");
    nameEl.className = "agent-name";
    nameEl.textContent = `${agent.displayName} (${agent.role})`;
    const metaEl = document.createElement("div");
    metaEl.className = "agent-meta";
    const session = state.sessions?.[agent.id];
    metaEl.textContent = session ? `${agent.mcpServer} · session ${String(session.id).slice(0, 8)}` : `${agent.mcpServer} · new session`;
    textWrap.append(nameEl, metaEl);
    info.append(avatar, textWrap);

    const modeSelect = document.createElement("select");
    modeSelect.innerHTML = `
      <option value="cli">CLI (Background)</option>
      <option value="notify">Notification Only</option>
    `;
    modeSelect.value = runner.mode === "cli" ? "cli" : "notify";

    const targetSelect = document.createElement("select");
    function populateTargetOptions(mode) {
      targetSelect.innerHTML = "";
      if (mode === "cli") {
        for (const c of cliChoices) {
          const opt = document.createElement("option");
          opt.value = c;
          const item = byId.get(c);
          opt.textContent = `${item?.label || c} — ${item?.installed ? "Installed" : "Need to install"}`;
          targetSelect.appendChild(opt);
        }
        targetSelect.value = runner.type || cliChoices[0];
        targetSelect.disabled = false;
      } else {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "OS Toast Only";
        targetSelect.appendChild(opt);
        targetSelect.disabled = true;
      }
    }
    populateTargetOptions(modeSelect.value);

    const saveRunner = () => {
      const mode = modeSelect.value;
      const payload =
        mode === "cli"
          ? { mode: "cli", type: targetSelect.value, command: targetSelect.value }
          : { mode: "notify" };
      void window.dovrixaBridge.setAgentRunner(agent.id, payload);
    };

    modeSelect.addEventListener("change", () => {
      populateTargetOptions(modeSelect.value);
      saveRunner();
    });
    targetSelect.addEventListener("change", saveRunner);

    const testBtn = document.createElement("button");
    testBtn.className = "btn btn-secondary btn-sm";
    testBtn.textContent = "Test";
    testBtn.addEventListener("click", () => void window.dovrixaBridge.testWakeup(agent.id));

    const actions = document.createElement("div");
    actions.className = "agent-actions";
    const selected = byId.get(runner.type);
    if (runner.mode === "cli" && selected && !selected.installed && selected.install !== "none") {
      actions.append(installButton(selected));
    }
    const resetBtn = document.createElement("button");
    resetBtn.className = "btn btn-secondary btn-sm";
    resetBtn.textContent = "New session";
    resetBtn.title = "Forget this AI's CLI conversation; the next message starts a fresh one";
    resetBtn.disabled = !session;
    resetBtn.addEventListener("click", () => void window.dovrixaBridge.resetSession(agent.id));
    actions.append(testBtn, resetBtn);

    row.append(info, modeSelect, targetSelect, actions);
    agentsList.appendChild(row);
  }
}

function renderLogs(entries) {
  const list = entries || [];
  navLogBadge.textContent = String(list.length);
  logList.innerHTML = "";
  if (list.length === 0) {
    logList.innerHTML = '<div class="muted" style="padding: 12px;">No activity yet.</div>';
    return;
  }
  for (const entry of list) {
    const div = document.createElement("div");
    div.className = `log-item ${entry.level || "info"}`;
    div.textContent = `[${entry.ts}] ${entry.message}`;
    logList.appendChild(div);
  }
}

function renderMcpHealth(health) {
  mcpDetails.innerHTML = "";
  if (!health) {
    mcpSummary.textContent = "Connect workspace to verify MCP configs and live connections.";
    mcpSummary.className = "summary-banner muted";
    quickMcpStat.textContent = "—";
    navMcpBadge.textContent = "-";
    return;
  }
  if (!health.totalCount) {
    mcpSummary.textContent = "No active AI agents in workspace.";
    mcpSummary.className = "summary-banner muted";
    quickMcpStat.textContent = "0/0";
    navMcpBadge.textContent = "0";
    return;
  }

  quickMcpStat.textContent = `${health.connectedCount}/${health.totalCount}`;
  navMcpBadge.textContent = `${health.connectedCount}/${health.totalCount}`;

  if (health.allConnected) {
    mcpSummary.textContent = `All ${health.connectedCount}/${health.totalCount} AI MCPs verified & connected (${health.checkedAt})`;
    mcpSummary.className = "summary-banner badge-ok";
  } else {
    mcpSummary.textContent = `${health.connectedCount}/${health.totalCount} AI MCPs connected (${health.checkedAt})`;
    mcpSummary.className = "summary-banner badge-warn";
  }

  for (const client of health.clients || []) {
    const row = document.createElement("div");
    row.className = "mcp-row";
    const cls = client.status === "ok" || client.status === "repaired" ? "badge-ok" : "badge-warn";
    row.innerHTML = `<span>Config: <strong>${client.name}</strong></span><span class="${cls}">${client.status.toUpperCase()} — ${client.note}</span>`;
    mcpDetails.appendChild(row);
  }

  for (const ag of health.agents || []) {
    const row = document.createElement("div");
    row.className = "mcp-row";
    const cls = ag.ok ? "badge-ok" : "badge-err";
    const right = ag.ok ? `CONNECTED (${ag.toolCount} tools)` : `FAILED — ${ag.error}`;
    row.innerHTML = `<span>Agent: <strong>${ag.displayName}</strong></span><span class="${cls}">${right}</span>`;
    mcpDetails.appendChild(row);
  }
}

// Tell the user why AIs are silent when a CLI in use has hit its usage limit.
function renderQuota(state) {
  const used = new Set(Object.values(state.runners || {}).filter((r) => r.mode === "cli").map((r) => r.type));
  const block = (state.quota || []).find((q) => used.has(q.type));
  const missing = (state.missingClis || [])[0];
  quotaBanner.hidden = !block && !missing;
  if (missing) {
    const names = missing.agents.length > 3 ? `${missing.agents.length} AIs` : missing.agents.join(", ");
    quotaText.textContent = `${missing.label} is not installed on this computer, so ${names} cannot reply. New messages are saved.`;
    return;
  }
  if (!block) return;
  const at = new Date(block.until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  quotaText.textContent = `${block.label} has reached its usage limit. New messages are saved and will be answered after ${at}.`;
}

const workBreak = document.getElementById("workBreak");
const workStatus = document.getElementById("workStatus");
const connectionList = document.getElementById("connectionList");
const connectionForm = document.getElementById("connectionForm");
const connectionBtn = document.getElementById("connectionBtn");
const connectionError = document.getElementById("connectionError");

function renderWork(state) {
  const work = state.work;
  if (work) {
    workBreak.value = String(work.breakMinutes);
    const usedToday = work.day === new Date().toDateString() ? work.used : 0;
    workStatus.textContent = !work.breakMinutes
      ? "The team works on your message and then stops."
      : work.active && usedToday >= work.maxPerDay
        ? "The team has finished its rounds for today and continues tomorrow."
        : work.active
          ? `The team has open work. After the break it continues from where it stopped (${usedToday} of ${work.maxPerDay} rounds used today).`
          : `No open work. Write to your team and it keeps going after each break, up to ${work.maxPerDay} rounds a day.`;
  }
  connectionList.replaceChildren();
  for (const item of state.connections || []) {
    const row = document.createElement("div");
    row.className = "mcp-row";
    const label = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = item.name;
    label.append(name, ` ${item.host} · ${item.toolCount} tools`);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn btn-secondary btn-sm";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => void window.dovrixaBridge.removeConnection(item.id));
    row.append(label, remove);
    connectionList.append(row);
  }
}

workBreak.addEventListener("change", () => void window.dovrixaBridge.setWorkBreak(Number(workBreak.value)));
connectionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const field = (id) => document.getElementById(id).value;
  connectionError.textContent = "";
  connectionBtn.disabled = true;
  connectionBtn.textContent = "Connecting...";
  const result = await window.dovrixaBridge.addConnection({
    name: field("connectionName"),
    url: field("connectionUrl"),
    token: field("connectionToken"),
  });
  connectionBtn.disabled = false;
  connectionBtn.textContent = "Connect tool";
  if (result.ok) connectionForm.reset();
  else connectionError.textContent = result.error;
});

function renderState(state) {
  currentState = state;
  statusDot.className = `logo-dot ${state.status}`;
  statusText.textContent =
    state.status === "connected"
      ? "Connected"
      : state.status === "paused"
        ? "Paused"
        : state.status === "reconnecting"
          ? "Reconnecting..."
          : state.status === "connecting"
            ? "Connecting..."
            : "Disconnected";

  brandStatus.title = state.token
    ? `${statusText.textContent}: ${state.organizationName || state.url}`
    : "Not signed in";
  renderQuota(state);

  autoStartToggle.checked = Boolean(state.autoStart);
  pauseBtn.textContent = state.paused ? "Resume" : "Pause";
  pauseBtn.title = state.paused ? "AIs are not being woken. Click to resume." : "Stop waking AIs for new messages";
  if (!serverUrlInput.value && state.url) serverUrlInput.value = state.url;
  if (!bridgeTokenInput.value && state.token) bridgeTokenInput.value = state.token;

  const hasSession = Boolean(state.token);
  connectedBanner.hidden = !hasSession;
  authFormWrap.hidden = hasSession;
  if (hasSession) {
    const org = state.organizationName || "Dovrixa Workspace";
    connectedOrg.textContent = org;
    connectedAvatar.textContent = org[0]?.toUpperCase() || "D";
    const userPart = state.userEmail ? `${state.userName || "User"} (${state.userEmail})` : "Bridge Token Session";
    connectedMeta.textContent = `${userPart} • ${state.url}`;
  }

  if (!hasAutoRoutedInitial) {
    hasAutoRoutedInitial = true;
    switchView("chat");
  }

  if (state.lastError) {
    errorText.textContent = state.lastError;
    loginErrorText.textContent = state.lastError;
  }

  renderDetected(state.detectedAis);
  renderMcpHealth(state.mcpHealth);
  renderWork(state);
  void ensureChatLoaded(); // follows the server URL if it changes
  renderAgents(state);
  renderLogs(state.logs);
}

loginPanel.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginErrorText.textContent = "";
  errorText.textContent = "";
  loginBtn.disabled = true;
  loginBtn.textContent = "Signing in...";
  const res = await window.dovrixaBridge.login({
    url: serverUrlInput.value || "https://dovrixa.d-hag.com",
    identifier: loginIdentifierInput.value,
    password: loginPasswordInput.value,
  });
  loginBtn.disabled = false;
  loginBtn.textContent = "Sign In & Connect";
  if (!res.ok && res.error) {
    loginErrorText.textContent = res.error;
  } else {
    loginPasswordInput.value = "";
    switchView("agents");
  }
});

tokenPanel.addEventListener("submit", async (e) => {
  e.preventDefault();
  errorText.textContent = "";
  loginErrorText.textContent = "";
  connectBtn.disabled = true;
  connectBtn.textContent = "Connecting...";
  const res = await window.dovrixaBridge.connect({
    url: serverUrlInput.value || "https://dovrixa.d-hag.com",
    token: bridgeTokenInput.value,
  });
  connectBtn.disabled = false;
  connectBtn.textContent = "Connect with Token";
  if (!res.ok && res.error) {
    errorText.textContent = res.error;
  } else {
    switchView("agents");
  }
});

document.getElementById("quotaBtn").addEventListener("click", () => switchView("agents"));
disconnectBtn.addEventListener("click", () => void window.dovrixaBridge.disconnect());
pauseBtn.addEventListener("click", () => void window.dovrixaBridge.togglePause());
// ---- Embedded Dovrixa chat ----
const chatView = document.getElementById("chatView");
let chatLoadedOrigin = null;
let chatAttached = false; // the <webview> ignores navigation requested before it is ready

async function ensureChatLoaded(force = false) {
  if (!chatView || !chatAttached) return;
  const origin = await window.dovrixaBridge.chatOrigin();
  if (!origin) return;
  if (force || chatLoadedOrigin !== origin) {
    chatLoadedOrigin = origin;
    void chatView.loadURL(`${origin}/chat`).catch(() => { chatLoadedOrigin = null; });
  }
}

chatView?.addEventListener("dom-ready", () => {
  if (chatAttached) return;
  chatAttached = true;
  void ensureChatLoaded(true);
});

window.dovrixaBridge.onShowView((view) => switchView(view));
window.dovrixaBridge.onReloadChat(() => void ensureChatLoaded(true));
void ensureChatLoaded();
autoStartToggle.addEventListener("change", () => void window.dovrixaBridge.setAutoStart(autoStartToggle.checked));
document.getElementById("rescanBtn").addEventListener("click", () => void window.dovrixaBridge.scanAis());
checkMcpBtn.addEventListener("click", async () => {
  checkMcpBtn.disabled = true;
  checkMcpBtn.textContent = "Checking...";
  await window.dovrixaBridge.checkRepairMcps();
  checkMcpBtn.disabled = false;
  checkMcpBtn.textContent = "Verify & Repair All";
});
document.getElementById("clearLogsBtn").addEventListener("click", () => void window.dovrixaBridge.clearLogs());

window.dovrixaBridge.onState(renderState);
window.dovrixaBridge.onLog(() => {
  if (currentState) {
    void window.dovrixaBridge.getState().then(renderState);
  }
});

void window.dovrixaBridge.getState().then(renderState);
