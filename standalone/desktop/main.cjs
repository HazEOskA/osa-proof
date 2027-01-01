// OSA Proof Desktop 0.1.1 (na bazie APK v51) — powłoka Electron.
// Ten sam klient (dist-client) i ten sam embedded runtime co APK;
// desktop dokłada tylko okno, protokół app://, bezpieczeństwo i
// natywny fetch (odpowiednik CapacitorHttp z Androida: Solana RPC
// i Docker API bez CORS originu WebView).
// Zero nowych funkcji produktowych, zero forka ekranów.
const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, safeStorage, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { readSecureFile: readSecureFileAt, writeSecureFile: writeSecureFileAt } = require("./secure-store-file.cjs");
const { APK_BASE_VERSION } = require("./version.cjs");

const APP_ORIGIN = "app://osa";
const DIST_DIR = path.join(__dirname, "..", "dist-client");
const IS_DEV = process.env.OSA_DESKTOP_DEV === "1";

// Stabilny origin app://osa: IndexedDB/localStorage (baza embedded)
// przeżywają restarty i aktualizacje. file:// odpada (fetch WASM
// sql.js), localhost odpada (port = origin = baza znika przy zmianie).
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

// CSP: klient gada z endpointami użytkownika (MCP, inference, worker,
// RPC), więc connect-src musi zostać szeroki; reszta zamknięta.
// 'wasm-unsafe-eval' jest wymagane przez sql.js.
const CSP = [
  "default-src 'self' app:",
  "script-src 'self' app: 'wasm-unsafe-eval'",
  "style-src 'self' app: 'unsafe-inline'",
  "img-src 'self' app: data: blob: https:",
  "media-src 'self' app: data: blob: https:",
  "font-src 'self' app: data:",
  "connect-src 'self' app: https: http: ws: wss:",
  "worker-src 'self' app: blob:",
  "frame-src https: blob: data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function registerAppProtocol() {
  protocol.handle("app", async (request) => {
    const url = new URL(request.url);
    if (url.host !== "osa") return new Response("Not found", { status: 404 });
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/" || pathname === "") pathname = "/index.html";
    const filePath = path.normalize(path.join(DIST_DIR, pathname));
    // Path traversal guard: tylko wnętrze dist-client.
    if (!filePath.startsWith(DIST_DIR + path.sep) && filePath !== DIST_DIR) {
      return new Response("Forbidden", { status: 403 });
    }
    try {
      const data = await fs.promises.readFile(filePath);
      return new Response(data, {
        headers: {
          "Content-Type": MIME[path.extname(filePath).toLowerCase()] ?? "application/octet-stream",
          "Content-Security-Policy": CSP,
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      // SPA fallback tylko dla ścieżek bez rozszerzenia.
      if (!path.extname(pathname)) {
        try {
          const index = await fs.promises.readFile(path.join(DIST_DIR, "index.html"));
          return new Response(index, {
            headers: { "Content-Type": MIME[".html"], "Content-Security-Policy": CSP },
          });
        } catch { /* niżej 404 */ }
      }
      return new Response("Not found", { status: 404 });
    }
  });
}

// --- Natywny fetch (odpowiednik CapacitorHttp) -----------------------
// Renderer woła przez preload: window.osaDesktop.fetch(...).
// Tylko http/https, timeout, limit rozmiaru odpowiedzi, bez ciasteczek
// sesji apki (useSessionCookies: false — to transport API, nie przeglądarka).
const FETCH_MAX_BYTES = 16 * 1024 * 1024;
ipcMain.handle("osa:fetch", async (_event, req) => {
  const { method = "GET", url, headers = {}, body = null, timeoutMs = 30000 } = req ?? {};
  let parsed;
  try { parsed = new URL(String(url)); } catch { throw new Error("Nieprawidłowy adres URL"); }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Transport desktop: niedozwolony protokół ${parsed.protocol}`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(Math.max(timeoutMs, 1000), 120000));
  try {
    const res = await net.fetch(parsed.toString(), {
      method: String(method).toUpperCase(),
      headers,
      body: body ?? undefined,
      signal: controller.signal,
      useSessionCookies: false,
      redirect: "follow",
    });
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > FETCH_MAX_BYTES) throw new Error("Odpowiedź za duża dla transportu desktop");
    const outHeaders = {};
    res.headers.forEach((value, key) => { outHeaders[key.toLowerCase()] = value; });
    return { status: res.status, headers: outHeaders, bodyText: buf.toString("utf8") };
  } finally {
    clearTimeout(timer);
  }
});

// --- P0-02: bezpieczny magazyn sekretów (safeStorage) -----------------
// Szyfrogramy w userData/secure-store.json; klucz trzyma system
// (DPAPI/Keychain/Secret Service). Linux basic_text = obfuskacja, nie
// szyfrowanie — traktujemy jako niedostępny (fail-closed, zero
// plaintextu). Renderer dostaje tylko get/set/remove po kluczu.
function secureStorePath() {
  return path.join(app.getPath("userData"), "secure-store.json");
}
function secureBackend() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    if (process.platform === "linux" && typeof safeStorage.getSelectedStorageBackend === "function") {
      const backend = safeStorage.getSelectedStorageBackend();
      if (backend === "basic_text" || backend === "unknown") return null;
      return backend;
    }
    return process.platform === "win32" ? "dpapi" : process.platform === "darwin" ? "keychain" : "secret-service";
  } catch { return null; }
}
// P0 (odbiór PR #103): uszkodzony secure-store.json NIGDY nie jest
// pustym magazynem — kwarantanna bajtów + STOP/fail-closed PL, zapis
// zablokowany do jawnej decyzji. Świeży magazyn tylko przy ENOENT.
// Implementacja i testy: desktop/secure-store-file.cjs.
function readSecureFile() {
  return readSecureFileAt(secureStorePath());
}
function writeSecureFile(data) {
  writeSecureFileAt(secureStorePath(), data);
}
const SECURE_KEY_RE = /^[a-z0-9._-]{1,80}$/i;
ipcMain.handle("osa:secure-available", async () => {
  const backend = secureBackend();
  return { available: backend !== null, backend: backend ?? "unavailable" };
});
ipcMain.handle("osa:secure-get", async (_event, key) => {
  if (!SECURE_KEY_RE.test(String(key))) throw new Error("Nieprawidłowy klucz sekretu");
  if (!secureBackend()) throw new Error("Bezpieczny magazyn sekretów niedostępny na tej platformie (fail-closed).");
  const data = readSecureFile();
  const cipher = data[String(key)];
  if (typeof cipher !== "string") return { value: null };
  return { value: safeStorage.decryptString(Buffer.from(cipher, "base64")) };
});
ipcMain.handle("osa:secure-set", async (_event, key, value) => {
  if (!SECURE_KEY_RE.test(String(key))) throw new Error("Nieprawidłowy klucz sekretu");
  if (!secureBackend()) throw new Error("Bezpieczny magazyn sekretów niedostępny na tej platformie (fail-closed, sekret nie zapisany).");
  const data = readSecureFile();
  data[String(key)] = safeStorage.encryptString(String(value)).toString("base64");
  writeSecureFile(data);
  return { ok: true };
});
ipcMain.handle("osa:secure-remove", async (_event, key) => {
  if (!SECURE_KEY_RE.test(String(key))) throw new Error("Nieprawidłowy klucz sekretu");
  const data = readSecureFile();
  delete data[String(key)];
  writeSecureFile(data);
  return { ok: true };
});

// --- Pamięć okna ------------------------------------------------------
function windowStatePath() {
  return path.join(app.getPath("userData"), "window-state.json");
}
function loadWindowState() {
  try {
    const s = JSON.parse(fs.readFileSync(windowStatePath(), "utf8"));
    if (Number.isFinite(s.width) && Number.isFinite(s.height)) return s;
  } catch { /* świeży start */ }
  return { width: 1440, height: 900 };
}
function saveWindowState(win) {
  try {
    const b = win.getBounds();
    fs.writeFileSync(windowStatePath(), JSON.stringify({ ...b, maximized: win.isMaximized() }));
  } catch { /* brak zapisu stanu nie blokuje apki */ }
}

let mainWindow = null;
let quitFlushDone = false;

function pairHashFromArgv(argv) {
  const link = argv.find((a) => typeof a === "string" && a.startsWith("osaproof://pair"));
  return link ? `#pair=${encodeURIComponent(link)}` : "";
}

function createWindow(initialHash = "") {
  const state = loadWindowState();
  const win = new BrowserWindow({
    width: Math.max(state.width, 1024),
    height: Math.max(state.height, 640),
    x: Number.isFinite(state.x) ? state.x : undefined,
    y: Number.isFinite(state.y) ? state.y : undefined,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: "#190f0e",
    title: "OSA Proof",
    autoHideMenuBar: process.platform !== "darwin",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  mainWindow = win;
  if (state.maximized) win.maximize();

  // Linki zewnętrzne: tylko https (i mailto) przez systemową przeglądarkę.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("mailto:")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${APP_ORIGIN}/`)) {
      event.preventDefault();
      if (url.startsWith("https://")) void shell.openExternal(url);
    }
  });

  let saveTimer = null;
  const queueSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveWindowState(win), 400);
  };
  win.on("resize", queueSave);
  win.on("move", queueSave);
  win.on("close", () => saveWindowState(win));
  win.on("closed", () => { if (mainWindow === win) mainWindow = null; });

  void win.loadURL(`${APP_ORIGIN}/${initialHash}`);
  if (IS_DEV) win.webContents.openDevTools({ mode: "detach" });
  // Smoke CI/lokalny: OSA_DESKTOP_SMOKE=/ścieżka.png — po załadowaniu
  // screenshot 1440×900 + dowód renderu w logu, potem czyste wyjście.
  if (process.env.OSA_DESKTOP_SMOKE) {
    win.webContents.once("did-finish-load", () => {
      setTimeout(async () => {
        try {
          const probe = await win.webContents.executeJavaScript(
            "({ title: document.title, text: document.body.innerText.slice(0, 300), " +
            "dock: Boolean(document.querySelector('.osa-dock')), " +
            "rail: getComputedStyle(document.querySelector('.osa-dock')).width, " +
            "desktop: document.documentElement.classList.contains('osa-desktop') })",
          );
          console.log("OSA_DESKTOP_SMOKE_PROBE", JSON.stringify(probe));
          const image = await win.webContents.capturePage();
          fs.writeFileSync(process.env.OSA_DESKTOP_SMOKE, image.toPNG());
          console.log("OSA_DESKTOP_SMOKE_OK", process.env.OSA_DESKTOP_SMOKE);
        } catch (e) {
          console.error("OSA_DESKTOP_SMOKE_FAIL", e);
          process.exitCode = 1;
        } finally {
          quitFlushDone = true;
          app.quit();
        }
      }, 4000);
    });
  }
  return win;
}

function buildMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    {
      label: "Plik",
      submenu: [isMac ? { role: "close" } : { role: "quit", label: "Zamknij OSA Proof" }],
    },
    { label: "Edycja", submenu: [
      { role: "undo", label: "Cofnij" }, { role: "redo", label: "Ponów" },
      { type: "separator" },
      { role: "cut", label: "Wytnij" }, { role: "copy", label: "Kopiuj" },
      { role: "paste", label: "Wklej" }, { role: "selectAll", label: "Zaznacz wszystko" },
    ] },
    { label: "Widok", submenu: [
      { role: "reload", label: "Odśwież" },
      { role: "togglefullscreen", label: "Pełny ekran" },
      { type: "separator" },
      { role: "resetZoom", label: "Zoom 100%" },
      { role: "zoomIn", label: "Powiększ" },
      { role: "zoomOut", label: "Pomniejsz" },
    ] },
    { label: "Okno", submenu: [
      { role: "minimize", label: "Minimalizuj" },
      ...(isMac ? [{ role: "zoom", label: "Zoom" }, { role: "front", label: "Na wierzch" }] : [{ role: "close", label: "Zamknij" }]),
    ] },
    { label: "Pomoc", submenu: [
      {
        label: "O OSA Proof Desktop",
        click: () => {
          void dialog.showMessageBox({
            type: "info",
            title: "OSA Proof Desktop",
            message: `OSA Proof Desktop ${app.getVersion()} (baza APK ${APK_BASE_VERSION})`,
            detail:
              "Ten sam kod co APK: agent pyta przed działaniem (Gate 0) i pieczętuje każdy krok receiptem. " +
              "Baza żyje lokalnie na tym komputerze. CLAIM ≠ PROOF.",
          });
        },
      },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Single instance + deep link osaproof://pair (jak skan QR na telefonie).
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const hash = pairHashFromArgv(argv);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      if (hash) void mainWindow.loadURL(`${APP_ORIGIN}/${hash}`);
    }
  });
  app.on("open-url", (event, url) => {
    event.preventDefault();
    if (url.startsWith("osaproof://pair") && mainWindow) {
      void mainWindow.loadURL(`${APP_ORIGIN}/#pair=${encodeURIComponent(url)}`);
    }
  });

  app.whenReady().then(() => {
    registerAppProtocol();
    buildMenu();
    try { app.setAsDefaultProtocolClient("osaproof"); } catch { /* dev bez instalacji */ }

    // Uprawnienia: tylko powiadomienia, mikrofon/kamera (głos/QR) i
    // schowek zapisu — i tylko dla własnego originu. Reszta deny.
    const ALLOWED = new Set(["notifications", "media", "clipboard-sanitized-write"]);
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      const fromApp = webContents.getURL().startsWith(`${APP_ORIGIN}/`);
      callback(fromApp && ALLOWED.has(permission));
    });
    session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
      return Boolean(webContents?.getURL().startsWith(`${APP_ORIGIN}/`) && ALLOWED.has(permission));
    });

    createWindow(pairHashFromArgv(process.argv));
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  // Flush bazy embedded przed wyjściem: renderer dostaje sygnał i ma
  // ~1,2 s na domknięcie zapisu IDB (debounce persystencji to 150 ms).
  app.on("before-quit", (event) => {
    if (quitFlushDone || !mainWindow || mainWindow.isDestroyed()) return;
    event.preventDefault();
    quitFlushDone = true;
    try { mainWindow.webContents.send("osa:flush-request"); } catch { /* okno już znika */ }
    setTimeout(() => app.quit(), 1200);
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
