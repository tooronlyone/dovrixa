const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("dovrixaBridge", {
  getState: () => ipcRenderer.invoke("bridge:getState"),
  chatOrigin: () => ipcRenderer.invoke("bridge:chatOrigin"),
  onShowView: (cb) => {
    const handler = (_e, view) => cb(view);
    ipcRenderer.on("bridge:showView", handler);
    return () => ipcRenderer.removeListener("bridge:showView", handler);
  },
  onReloadChat: (cb) => {
    const handler = () => cb();
    ipcRenderer.on("bridge:reloadChat", handler);
    return () => ipcRenderer.removeListener("bridge:reloadChat", handler);
  },
  login: (payload) => ipcRenderer.invoke("bridge:login", payload),
  connect: (payload) => ipcRenderer.invoke("bridge:connect", payload),
  disconnect: () => ipcRenderer.invoke("bridge:disconnect"),
  togglePause: () => ipcRenderer.invoke("bridge:togglePause"),
  setAutoStart: (enabled) => ipcRenderer.invoke("bridge:setAutoStart", enabled),
  setAgentRunner: (agentId, runner) => ipcRenderer.invoke("bridge:setAgentRunner", { agentId, runner }),
  scanAis: () => ipcRenderer.invoke("bridge:scanAis"),
  installCli: (id) => ipcRenderer.invoke("bridge:installCli", id),
  resetSession: (agentId) => ipcRenderer.invoke("bridge:resetSession", agentId),
  checkRepairMcps: () => ipcRenderer.invoke("bridge:checkRepairMcps"),
  addConnection: (payload) => ipcRenderer.invoke("bridge:addConnection", payload),
  removeConnection: (id) => ipcRenderer.invoke("bridge:removeConnection", id),
  setWorkBreak: (minutes) => ipcRenderer.invoke("bridge:setWorkBreak", minutes),
  testWakeup: (agentId) => ipcRenderer.invoke("bridge:testWakeup", agentId),
  clearLogs: () => ipcRenderer.invoke("bridge:clearLogs"),
  onState: (cb) => {
    const handler = (_e, state) => cb(state);
    ipcRenderer.on("bridge:state", handler);
    return () => ipcRenderer.removeListener("bridge:state", handler);
  },
  onLog: (cb) => {
    const handler = (_e, entry) => cb(entry);
    ipcRenderer.on("bridge:log", handler);
    return () => ipcRenderer.removeListener("bridge:log", handler);
  },
});
