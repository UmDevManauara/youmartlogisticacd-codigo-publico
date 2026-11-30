const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("emissor", {
  state: () => ipcRenderer.invoke("state"),
  printers: () => ipcRenderer.invoke("printers"),
  selectPrinter: (name) => ipcRenderer.invoke("select-printer", name),
  regenerateCode: () => ipcRenderer.invoke("regenerate-code"),
  onState: (callback) => ipcRenderer.on("state", (_event, value) => callback(value)),
});
