const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage } = require("electron");
const { randomBytes, randomUUID, createHash } = require("crypto");
const { spawn, execFile } = require("child_process");
const { promisify } = require("util");
const fs = require("fs");
const path = require("path");
const QRCode = require("qrcode");
const execFileAsync = promisify(execFile);
const SERVER = "https://youmartlogisticacd.lovable.app";
let win,
  tray,
  timer,
  polling = false,
  state;
const files = () => ({
  config: path.join(app.getPath("userData"), "config.json"),
  history: path.join(app.getPath("userData"), "history.json"),
});
function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2), "utf8");
}
function newIdentity() {
  return {
    id: randomUUID(),
    token: randomBytes(32).toString("base64url"),
    code: String(Math.floor(100000 + Math.random() * 900000)),
    printer: "",
    server: SERVER,
  };
}
function load() {
  const f = files();
  const config = readJson(f.config, null) || newIdentity();
  writeJson(f.config, config);
  state = { config, active: false, connection: "Conectando…", history: readJson(f.history, []) };
}
function publicState() {
  return {
    code: state.config.code,
    printer: state.config.printer,
    active: state.active,
    connection: state.connection,
    history: state.history,
  };
}
function emit() {
  if (win && !win.isDestroyed()) win.webContents.send("state", publicState());
}
async function request(route, body, authenticated = false) {
  const headers = { "content-type": "application/json", "x-youmart-pwa": "1" };
  if (authenticated) {
    headers.authorization = `Bearer ${state.config.token}`;
    headers["x-printer-id"] = state.config.id;
  }
  const response = await fetch(`${state.config.server}/api/pwa/${route}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body || {}),
  });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(value.error || `Servidor respondeu HTTP ${response.status}`);
  return value;
}
async function listPrinters() {
  const script =
    "Get-Printer | Select-Object Name,DriverName,PortName,PrinterStatus | ConvertTo-Json -Compress";
  const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", script], {
    windowsHide: true,
  });
  const value = JSON.parse(stdout.trim() || "[]");
  return Array.isArray(value) ? value : [value];
}
function rawScript() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "raw-print.ps1")
    : path.join(__dirname, "..", "resources", "raw-print.ps1");
}
async function rawPrint(job) {
  const file = path.join(app.getPath("temp"), `youmart-${job.id}.zpl`);
  fs.writeFileSync(file, job.zpl, "ascii");
  try {
    await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        rawScript(),
        "-Printer",
        state.config.printer,
        "-File",
        file,
      ],
      { windowsHide: true, timeout: 30000 },
    );
  } finally {
    fs.rmSync(file, { force: true });
  }
}
async function saveHistory(job, status, error = "") {
  const modern = /\^PW800\b/.test(job.zpl || "") && /\^LL400\b/.test(job.zpl || "");
  let preview = "";
  if (modern) {
    try {
      preview =
        "data:image/svg+xml;charset=utf-8," +
        encodeURIComponent(
          require("./box-label.cjs").renderBoxLabel(job.local_nome, job.codigo).svg,
        );
    } catch {
      /* Printing result must still be retained if a preview cannot be generated. */
    }
  }
  const qr = await QRCode.toDataURL(job.codigo, {
    margin: 1,
    width: 300,
    errorCorrectionLevel: "M",
  });
  state.history.unshift({
    id: job.id,
    at: new Date().toISOString(),
    code: job.codigo,
    store: job.local_nome,
    units: job.unidades,
    size: modern ? "100 × 50 mm" : "60 × 40 mm",
    preview,
    status,
    error,
    qr,
  });
  state.history = state.history.slice(0, 300);
  writeJson(files().history, state.history);
  emit();
}
async function poll() {
  if (polling) return;
  polling = true;
  try {
    const tokenHash = createHash("sha256").update(state.config.token).digest("hex");
    const pair = await request("print-bridge/pair", {
      id: state.config.id,
      name: require("os").hostname(),
      code: state.config.code,
      tokenHash,
    });
    state.active = !!pair.active;
    if (!state.active) {
      state.connection = "Aguardando cadastro na Gestão";
      emit();
      return;
    }
    if (!state.config.printer) {
      const detected = (await listPrinters()).filter((printer) => /ELGIN|L42/i.test(printer.Name));
      if (detected.length === 1) {
        state.config.printer = detected[0].Name;
        writeJson(files().config, state.config);
      } else {
        state.connection = "Escolha uma impressora";
        emit();
        return;
      }
    }
    const { job } = await request("print-bridge/claim", {}, true);
    if (!job) {
      state.connection = "Conectado · aguardando etiquetas";
      emit();
      return;
    }
    state.connection = `Imprimindo ${job.codigo}…`;
    emit();
    try {
      await rawPrint(job);
      await saveHistory(job, "Impresso");
      await request("print-bridge/finish", { jobId: job.id, ok: true }, true);
      state.connection = `Impresso: ${job.codigo}`;
    } catch (error) {
      await saveHistory(job, "Falhou", error.message);
      await request(
        "print-bridge/finish",
        { jobId: job.id, ok: false, error: error.message },
        true,
      ).catch(() => {});
      state.connection = `Falha: ${error.message}`;
    }
    emit();
  } catch (error) {
    state.connection = `Sem conexão: ${error.message}`;
    emit();
  } finally {
    polling = false;
  }
}
function createWindow() {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, "icon.png")
    : path.join(__dirname, "..", "resources", "icon.png");
  win = new BrowserWindow({
    width: 1040,
    height: 720,
    minWidth: 820,
    minHeight: 600,
    title: "Emissor Youmart",
    icon: iconPath,
    backgroundColor: "#eef2f1",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, "index.html"));
  win.on("close", (event) => {
    if (!app.isQuiting) {
      event.preventDefault();
      win.hide();
    }
  });
  timer = setInterval(poll, 3000);
  void poll();
}
ipcMain.handle("state", () => publicState());
ipcMain.handle("printers", listPrinters);
ipcMain.handle("select-printer", (_e, name) => {
  state.config.printer = String(name || "");
  writeJson(files().config, state.config);
  emit();
  void poll();
  return publicState();
});
ipcMain.handle("regenerate-code", () => {
  if (state.active) return publicState();
  state.config.code = String(Math.floor(100000 + Math.random() * 900000));
  writeJson(files().config, state.config);
  emit();
  return publicState();
});
const single = app.requestSingleInstanceLock();
if (!single) app.quit();
else
  app.on("second-instance", () => {
    if (win) {
      win.show();
      win.focus();
    }
  });
app.whenReady().then(() => {
  load();
  app.setLoginItemSettings({ openAtLogin: true, path: process.execPath });
  createWindow();
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, "icon.png")
    : path.join(__dirname, "..", "resources", "icon.png");
  tray = new Tray(nativeImage.createFromPath(iconPath));
  tray.setToolTip("Emissor Youmart");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: "Abrir Emissor",
        click: () => {
          win.show();
          win.focus();
        },
      },
      { type: "separator" },
      {
        label: "Sair",
        click: () => {
          app.isQuiting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on("double-click", () => {
    win.show();
    win.focus();
  });
  app.on("activate", () => {
    if (win) win.show();
  });
});
app.on("before-quit", () => {
  app.isQuiting = true;
  if (timer) clearInterval(timer);
});
app.on("window-all-closed", () => {});
