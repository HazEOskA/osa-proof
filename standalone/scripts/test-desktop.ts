// OSA Desktop 0.1.0 — test powłoki Win/Linux/macOS (baza APK v50).
// Statyczny dowód: config 3 OS, flagi bezpieczeństwa Electrona,
// warstwa UI tylko >=1024px+mysz, transport/flush, bundle assetów.
// Runtime dowód osobno: OSA_DESKTOP_SMOKE (screenshot+probe) i CI matrix.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
let pass = 0;
let fail = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    pass++;
    console.log(`PASS ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const main = read("desktop/main.cjs");
const preload = read("desktop/preload.cjs");
const builder = read("desktop/electron-builder.yml");
const css = read("client/src/desktop.css");
const runtime = read("client/src/embedded/runtime.ts");
const pkg = JSON.parse(read("package.json")) as Record<string, any>;

await check("1 pakiety 3 OS: Win NSIS+portable, Mac dmg+zip arm64+x64, Linux AppImage+deb", () => {
  for (const needle of ["nsis", "portable", "dmg", "zip", "arm64", "x64", "AppImage", "deb"]) {
    assert(builder.includes(needle), `builder brak ${needle}`);
  }
  assert(builder.includes("appId: dev.osatechgpt.osaproof"), "appId jak Capacitor");
  assert(builder.includes("identity: null"), "mac unsigned jawnie");
  assert(builder.includes("deleteAppDataOnUninstall: false"), "baza przeżywa reinstall");
});

await check("2 bezpieczeństwo: contextIsolation, sandbox, nodeIntegration OFF, CSP, nawigacja", () => {
  assert(main.includes("contextIsolation: true"), "contextIsolation");
  assert(main.includes("nodeIntegration: false"), "nodeIntegration OFF");
  assert(main.includes("sandbox: true"), "sandbox");
  assert(!main.includes("nodeIntegration: true"), "nigdzie nodeIntegration true");
  assert(main.includes("wasm-unsafe-eval"), "CSP pozwala sql.js WASM");
  assert(main.includes("object-src 'none'"), "CSP object-src none");
  assert(main.includes("setWindowOpenHandler"), "window.open pod kontrolą");
  assert(main.includes("will-navigate"), "nawigacja poza app:// blokowana");
  assert(main.includes("requestSingleInstanceLock"), "single instance");
  assert(preload.includes("contextBridge.exposeInMainWorld"), "preload tylko contextBridge");
  assert(!preload.includes("require(\"fs\")") && !preload.includes("child_process"), "preload bez Node API");
});

await check("3 protokół app:// stabilny origin + guard traversal + MIME wasm", () => {
  assert(main.includes("registerSchemesAsPrivileged"), "scheme privileged");
  assert(main.includes("supportFetchAPI: true"), "fetch WASM działa");
  assert(main.includes('".wasm": "application/wasm"'), "MIME wasm");
  assert(main.includes("Path traversal guard"), "guard ścieżek");
});

await check("4 transport desktop = CapacitorHttp odpowiednik (anchor/Docker bez CORS)", () => {
  assert(main.includes('ipcMain.handle("osa:fetch"'), "IPC fetch w main");
  assert(main.includes("useSessionCookies: false"), "bez ciasteczek sesji");
  assert(runtime.includes("window.osaDesktop"), "runtime wykrywa desktop");
  assert(runtime.includes("setRpcTransport") && runtime.includes("setDockerTransport"), "oba transporty");
  assert(main.includes("osa:flush-request") && runtime.includes("onFlushRequest"), "flush przed wyjściem");
});

await check("5 UI desktop tylko >=1024px + mysz, mobile bez regresji", () => {
  assert(css.includes("@media (min-width: 1024px) and (hover: hover) and (pointer: fine)"), "breakpoint+mysz");
  // Żadna reguła poza media query: plik zaczyna się komentarzem, potem @media.
  const firstRule = css.indexOf("@media");
  const before = css.slice(0, firstRule).replace(/\/\*[\s\S]*?\*\//g, "").trim();
  assert(before === "", `reguły poza media query: ${before.slice(0, 60)}`);
  for (const needle of [".osa-dock", "--osa-rail: 84px", ".osa-home-cards", "repeat(4", ".osa-chat-root", "860px", ".osa-settings", ".osa-modules-grid"]) {
    assert(css.includes(needle), `desktop.css brak ${needle}`);
  }
  assert(read("client/src/main.tsx").includes('import "./desktop.css"'), "desktop.css importowany");
  assert(read("client/src/theme.css").includes("--bg: #190f0e"), "motyw brązowy 1:1");
});

await check("6 okno PC: start 1440×900, min 1024×640, pamięć rozmiaru, menu", () => {
  assert(main.includes("width: 1440") && main.includes("height: 900"), "start 1440×900");
  assert(main.includes("minWidth: 1024") && main.includes("minHeight: 640"), "min 1024×640");
  assert(main.includes("window-state.json"), "pamięć okna");
  assert(main.includes("buildMenu"), "menu natywne");
  assert(main.includes("osaproof://pair"), "deep link parowania");
});

await check("7 bundle assetów: manifest hashy zgodny, restore --check przechodzi", async () => {
  const bundle = JSON.parse(read("desktop/assets-bundle.json")) as {
    files: { path: string; sha256: string; b64: string }[];
  };
  assert(bundle.files.length >= 30, `assetów ${bundle.files.length}`);
  for (const f of bundle.files) {
    const hash = createHash("sha256").update(Buffer.from(f.b64, "base64")).digest("hex");
    assert(hash === f.sha256, `hash ${f.path}`);
  }
  assert(bundle.files.some((f) => f.path === "desktop/build/icon.png"), "ikona w bundle");
  assert(bundle.files.some((f) => f.path.includes("card-guardian.webp")), "maskotka w bundle");
  assert(existsSync(join(ROOT, "desktop/scripts/restore-assets.mjs")), "skrypt restore");
});

await check("8 package.json: main, skrypty desktop, wersje przypięte", () => {
  assert(pkg.main === "desktop/main.cjs", "main desktop");
  assert(pkg.version === "0.1.0", "wersja desktop 0.1.0");
  for (const s of ["desktop:dev", "desktop:dist:linux", "desktop:dist:win", "desktop:dist:mac", "desktop:assets"]) {
    assert(pkg.scripts?.[s], `skrypt ${s}`);
  }
  assert(/^\d+\.\d+\.\d+$/.test(pkg.devDependencies.electron), "electron exact pin");
  assert(/^\d+\.\d+\.\d+$/.test(pkg.devDependencies["electron-builder"]), "builder exact pin");
});

await check("9 workflow CI matrix 3 OS buduje artefakty", () => {
  // Workflow aktywny w .github/workflows/ albo gotowy do skopiowania
  // w desktop/ci/ (GitHub App agenta nie ma uprawnienia workflows —
  // plik aktywuje Osa jednym kopiowaniem, patrz desktop/README.md).
  const wf = existsSync(join(ROOT, "..", ".github/workflows/desktop.yml"))
    ? read("../.github/workflows/desktop.yml")
    : read("desktop/ci/desktop.yml");
  for (const needle of ["windows-latest", "macos-latest", "ubuntu-latest", "restore-assets", "electron-builder", "upload-artifact", "CSC_IDENTITY_AUTO_DISCOVERY"]) {
    assert(wf.includes(needle), `workflow brak ${needle}`);
  }
});

console.log(`\ntest-desktop: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
