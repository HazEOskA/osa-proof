// OSA Proof — backend wbudowany w APK (v4, 1:1 na klik).
//
// Te same 69 akcji z eksportu przestrzeni (server/src/actions.ts) biegną
// lokalnie w WebView aplikacji: SQLite (sql.js/WASM) + Drizzle, migracje
// z drizzle/*.sql, baza i bloby trwałe w IndexedDB urządzenia. Zero
// adresu backendu, zero tokenu, zero Termuxa — instalujesz i działa.
// Właściciel wchodzi od razu lokalnie (viewer.isOwner=true); social login
// zostaje opcjonalny dla trybu zdalnego (backend na S22, role owner/member).
//
// Uczciwie GATED w trybie wbudowanym: privileged Termux SSH (brak proxy
// Tailscale/ssh w WebView), wbudowany model i generowanie grafik bez
// skonfigurowanego endpointu inference (localStorage osa-inference).
// Akcje sieciowe (MCP, anchor Solana, GitHub API, agenty fleet) działają
// przez fetch urządzenia, gdy jest sieć; offline zwracają prawdziwy błąd.
import initSqlJs, { type Database } from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { drizzle } from "drizzle-orm/sql-js";
import type { Ctx } from "../../../shim/space-sdk/index";
import { Actions } from "../../../server/src/actions";
import * as schema from "../../../server/src/schema";
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { Preferences } from "@capacitor/preferences";
import { setRpcTransport } from "../../../server/src/devnetRpc";
import { setDockerTransport } from "../../../server/src/dockerSandbox";
import {
  isAlreadyExistsError,
  makePersistMeta,
  orderPersistCandidates,
  type PersistCopy,
} from "./persistCore";

// v18: publiczne RPC Solana Devnet zwraca 403 dla originu WebView
// (https://localhost). W natywnej apce wywołania RPC idą przez
// CapacitorHttp z warstwy natywnej Androida — bez originu i CORS.
// W przeglądarce (dev) zostaje zwykły fetch.
// v48: most natywny (native-bridge.js w APK) definiuje
// Capacitor.nativePromise dopiero przy wstrzyknięciu przez
// BridgeActivity. Brak pliku w APK (błąd pakowania do v47) dawał
// gołe "o.nativePromise is not a function" i saldo UNKNOWN bez
// przyczyny. Czekamy chwilę na most, a jak go nie ma — uczciwy
// błąd z przyczyną, fail-closed (nigdy udawany anchor).
async function ensureNativeBridge(): Promise<void> {
  const cap = () =>
    (globalThis as { Capacitor?: { nativePromise?: unknown } }).Capacitor;
  for (let i = 0; i < 40; i++) {
    if (typeof cap()?.nativePromise === "function") return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(
    "Most natywny Capacitora niedostępny (brak nativePromise — " +
      "native-bridge.js nie wstrzyknięty). Saldo UNKNOWN, anchor " +
      "zablokowany fail-closed; zaktualizuj APK do v48+.",
  );
}

// Desktop (Electron): natywny fetch z main process = odpowiednik
// CapacitorHttp z APK. Solana RPC zwraca 403 dla obcego originu,
// Docker API blokuje CORS — bez tego transportu anchor/Docker na
// desktopie byłyby gorsze niż w APK. Ten sam kontrakt co natywny.
const osaDesktop = typeof window !== "undefined" ? window.osaDesktop : undefined;
if (!Capacitor.isNativePlatform() && osaDesktop?.fetch) {
  const desktopFetch = osaDesktop.fetch;
  setRpcTransport(async (url, payload, timeoutMs, headers) => {
    const res = await desktopFetch({
      method: "POST", url,
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(payload),
      timeoutMs,
    });
    let body: unknown = {};
    try { body = JSON.parse(res.bodyText); } catch { body = {}; }
    return { status: res.status, body };
  });
  setDockerTransport(async (method, url, headers, body, timeoutMs) => {
    const res = await desktopFetch({
      method, url,
      headers: { "Content-Type": "application/json", ...headers },
      body: body == null ? null : typeof body === "string" ? body : JSON.stringify(body),
      timeoutMs,
    });
    let parsed: unknown = res.bodyText;
    try { parsed = JSON.parse(res.bodyText); } catch { /* tekst zostaje */ }
    return { status: res.status, body: parsed, location: res.headers?.location };
  });
}

if (Capacitor.isNativePlatform()) {
  setRpcTransport(async (url, payload, timeoutMs, headers) => {
    await ensureNativeBridge();
    const res = await CapacitorHttp.post({
      url,
      headers: { "Content-Type": "application/json", ...headers },
      data: payload,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    const body =
      typeof res.data === "string"
        ? (() => {
            try {
              return JSON.parse(res.data) as unknown;
            } catch {
              return {};
            }
          })()
        : res.data;
    return { status: res.status, body };
  });
  // v33: Docker Sandbox API też natywnie (bez CORS WebView);
  // Location potrzebny do pollingu operacji 202.
  setDockerTransport(async (method, url, headers, body, timeoutMs) => {
    await ensureNativeBridge();
    const res = await CapacitorHttp.request({
      method, url,
      headers: { "Content-Type": "application/json", ...headers },
      data: body,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    const parsed =
      typeof res.data === "string"
        ? (() => {
            try { return JSON.parse(res.data) as unknown; } catch { return res.data; }
          })()
        : res.data;
    const location = res.headers?.location ?? res.headers?.Location;
    return { status: res.status, body: parsed, location };
  });
}

const migrationFiles = import.meta.glob("../../../drizzle/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

// --- IndexedDB: baza SQLite + bloby, trwałe na urządzeniu
const IDB_NAME = "osa-proof-embedded";
function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("kv");
      req.result.createObjectStore("blobs");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet(store: string, key: string): Promise<unknown> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(store: string, key: string, value: unknown): Promise<void> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
// v50: bytes+meta w JEDNEJ transakcji IDB — kill w środku zapisu nie
// zostawia pary z różnych generacji.
async function idbPutMany(store: string, entries: [string, unknown][]): Promise<void> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    for (const [key, value] of entries) tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("IDB tx abort"));
  });
}
async function idbDelete(store: string, key: string): Promise<void> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

let sqlite: Database | null = null;
let db: ReturnType<typeof drizzle<typeof schema>> | null = null;
let initPromise: Promise<void> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function persist(): void {
  if (!sqlite) return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => { void persistNow(); }, 150);
}

// v17 trwałość: zapis bazy do IndexedDB da się wymusić i doczekać.
// Wcześniej debounce 150 ms bez flush: ubity proces po parowaniu QR
// gubił konfigurację MCP zapisaną w bazie embedded.
const DB_PREF_KEY = "osa-proof-sqlite-v1";
const DB_META_KEY = "osa-proof-sqlite-meta-v1";

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// v31 trwałość krytyczna: baza NIE żyje tylko w IndexedDB WebView
// (czyszczenie storage / eviction = dane znikają). Lustro bajtów
// SQLite w natywnych Capacitor Preferences (SharedPreferences poza
// WebView) + meta z czasem; przy starcie wygrywa nowsza kopia.
// v50: kolejka (mutex) zapisów — akcja + pause/pagehide nie przeplatają
// się; meta z SHA-256+długością; IDB bytes+meta atomowo w jednej tx;
// błąd obu zapisów propagowany (CLAIM zapisano ≠ PROOF), błąd jednego
// lustra raportowany w lastPersistError, drugie lustro ratuje dane.
export interface PersistResult { idb: boolean; preferences: boolean; error: string }
export let lastPersistError = "";
let persistChain: Promise<unknown> = Promise.resolve();

function persistNow(): Promise<PersistResult> {
  if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
  const run = async (): Promise<PersistResult> => {
    if (!sqlite) return { idb: false, preferences: false, error: "brak bazy" };
    const bytes = sqlite.export();
    const meta = await makePersistMeta(bytes);
    const result: PersistResult = { idb: false, preferences: false, error: "" };
    try {
      await idbPutMany("kv", [["sqlite", bytes], ["sqlite_meta", meta]]);
      result.idb = true;
    } catch (e) {
      result.error = `IDB: ${e instanceof Error ? e.message : String(e)}`;
      console.error("embedded persist IDB failed", e);
    }
    try {
      // Preferences nie ma transakcji: bytes najpierw, meta na końcu;
      // rozjazd generacji wykrywa walidacja SHA przy starcie.
      await Preferences.set({ key: DB_PREF_KEY, value: bytesToBase64(bytes) });
      await Preferences.set({ key: DB_META_KEY, value: meta });
      result.preferences = true;
    } catch (e) {
      result.error = `${result.error} Preferences: ${e instanceof Error ? e.message : String(e)}`.trim();
      console.error("embedded persist Preferences failed", e);
    }
    lastPersistError = result.idb && result.preferences ? "" : result.error;
    return result;
  };
  const queued = persistChain.then(run, run);
  persistChain = queued.catch(() => undefined);
  return queued;
}

async function loadPersistCandidates(): Promise<PersistCopy[]> {
  const copies: PersistCopy[] = [];
  const idbBytes = (await idbGet("kv", "sqlite").catch(() => undefined)) as
    | Uint8Array | undefined;
  const idbMetaRaw = (await idbGet("kv", "sqlite_meta").catch(() => undefined)) as
    | string | undefined;
  if (idbBytes?.length) copies.push({ source: "idb", bytes: idbBytes, metaRaw: idbMetaRaw });
  try {
    const pref = await Preferences.get({ key: DB_PREF_KEY });
    const prefMetaRaw = (await Preferences.get({ key: DB_META_KEY })).value;
    if (pref.value) {
      copies.push({ source: "preferences", bytes: base64ToBytes(pref.value), metaRaw: prefMetaRaw });
    }
  } catch { /* web/dev bez pluginu */ }
  return orderPersistCandidates(copies);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void persistNow();
  });
  window.addEventListener("pagehide", () => { void persistNow(); });
  window.addEventListener("beforeunload", () => { void persistNow(); });
  // Natywny flush przy pauzie/wyjściu z apki (Android ubija proces).
  void CapacitorApp.addListener("pause", () => { void persistNow(); }).catch(() => {});
  void CapacitorApp.addListener("appStateChange", ({ isActive }) => {
    if (!isActive) void persistNow();
  }).catch(() => {});
  // Desktop: main process daje ~1,2 s na flush przed wyjściem.
  try { window.osaDesktop?.onFlushRequest(() => { void persistNow(); }); } catch { /* nie desktop */ }
  // Poproś o trwały storage (anty-eviction IndexedDB).
  try { void navigator.storage?.persist?.(); } catch { /* ignore */ }
}

async function init(): Promise<void> {
  if (db) return;
  if (!initPromise) {
    initPromise = (async () => {
      const SQL = await initSqlJs({ locateFile: () => wasmUrl });
      // v50: próbujemy kompletne kopie od najnowszej; uszkodzona
      // (integrity_check != ok) ustępuje starszej zdrowej. Gdy kopie
      // istniały, a żadna nie wstaje — STOP z błędem, nie nadpisujemy
      // ich pustą bazą.
      const candidates = await loadPersistCandidates();
      sqlite = null;
      let lastError: unknown = null;
      for (const candidate of candidates) {
        try {
          const trial = new SQL.Database(candidate.bytes);
          const check = trial.exec("PRAGMA integrity_check");
          const verdict = String(check[0]?.values?.[0]?.[0] ?? "");
          if (verdict !== "ok") throw new Error(`integrity_check: ${verdict}`);
          sqlite = trial;
          break;
        } catch (e) {
          lastError = e;
          console.error(`embedded: kopia ${candidate.source} odrzucona`, e);
        }
      }
      if (!sqlite) {
        if (candidates.length > 0) {
          throw new Error(
            "Baza embedded uszkodzona we wszystkich kopiach (IDB+Preferences) — " +
              `nie nadpisuję pustą. Ostatni błąd: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
          );
        }
        sqlite = new SQL.Database();
      }
      sqlite.exec("PRAGMA foreign_keys=ON;");
      sqlite.exec(
        "CREATE TABLE IF NOT EXISTS __osa_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)",
      );
      const applied = new Set<string>();
      const res = sqlite.exec("SELECT name FROM __osa_migrations");
      for (const row of res[0]?.values ?? []) applied.add(String(row[0]));
      const files = Object.entries(migrationFiles)
        .map(([path, sql]) => ({ name: path.split("/").pop() ?? path, sql }))
        .sort((a, b) => a.name.localeCompare(b.name));
      for (const file of files) {
        if (applied.has(file.name)) continue;
        sqlite.exec("BEGIN");
        try {
          for (const stmt of file.sql.split("--> statement-breakpoint")) {
            const trimmed = stmt.trim();
            if (!trimmed) continue;
            try {
              sqlite.exec(trimmed);
            } catch (e) {
              // v50 bootstrap: baza sprzed __osa_migrations / częściowy
              // import — istniejące obiekty pomijamy, reszta błędów STOP.
              if (!isAlreadyExistsError(e)) throw e;
            }
          }
          sqlite.run("INSERT INTO __osa_migrations (name, applied_at) VALUES (?, ?)", [
            file.name,
            Date.now(),
          ]);
          sqlite.exec("COMMIT");
        } catch (e) {
          sqlite.exec("ROLLBACK");
          throw e;
        }
      }
      db = drizzle(sqlite, { schema });
      persist();
    })();
  }
  await initPromise;
}

// v50: małe bloby (maskotka/upload ≤256 KB) mają lustro w Preferences,
// więc czyszczenie WebView nie zostawia wiszących referencji w bazie.
// Duże zostają tylko w IDB (limit SharedPreferences) — uczciwie.
const BLOB_MIRROR_MAX = 256 * 1024;
const blobPrefKey = (key: string) => `osa-blob-v1:${encodeURIComponent(key)}`;
const blobs: Ctx["blobs"] = {
  async put(key, bytes, opts) {
    const type = opts?.contentType ?? "application/octet-stream";
    const data = new Uint8Array(bytes);
    await idbPut("blobs", key, { bytes: data, type });
    if (data.length <= BLOB_MIRROR_MAX) {
      try {
        await Preferences.set({
          key: blobPrefKey(key),
          value: JSON.stringify({ type, b64: bytesToBase64(data) }),
        });
      } catch { /* lustro best-effort, IDB jest źródłem */ }
    }
  },
  async getUrl(key) {
    let row = (await idbGet("blobs", key)) as
      | { bytes: Uint8Array; type: string }
      | undefined;
    if (!row) {
      // Odtworzenie z lustra Preferences po czyszczeniu WebView.
      try {
        const pref = await Preferences.get({ key: blobPrefKey(key) });
        if (pref.value) {
          const parsed = JSON.parse(pref.value) as { type: string; b64: string };
          row = { bytes: base64ToBytes(parsed.b64), type: parsed.type };
          await idbPut("blobs", key, row).catch(() => undefined);
        }
      } catch { /* brak lustra */ }
    }
    if (!row) throw new Error(`Brak bloba ${key}.`);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < row.bytes.length; i += chunk) {
      bin += String.fromCharCode(...row.bytes.subarray(i, i + chunk));
    }
    return `data:${row.type};base64,${btoa(bin)}`;
  },
  async delete(key) {
    await idbDelete("blobs", key);
    await Preferences.remove({ key: blobPrefKey(key) }).catch(() => undefined);
  },
};

function inferenceConfig(): { base: string; model: string; key?: string } | null {
  try {
    const raw = localStorage.getItem("osa-inference");
    if (!raw) return null;
    const cfg = JSON.parse(raw);
    if (cfg?.base && cfg?.model) return cfg;
  } catch { /* ignore */ }
  return null;
}

const inference: Ctx["inference"] = {
  async complete(prompt, opts) {
    const cfg = inferenceConfig();
    if (!cfg) {
      // OFFLINE/LOCAL: bez API agent odpowiada lokalnie i uczciwie.
      const text =
        "[OFFLINE/LOCAL] Brak skonfigurowanego API/modelu — odpowiadam lokalnie z apki, bez sieci. " +
        "Dane, receipti, Pomysły i Aktualności działają z embedded SQLite; pełny model wróci po wpisaniu API (konfiguracja przetrwa restart i aktualizację).";
      if (!opts?.schema) return text;
      try {
        return opts.schema.parse({ thought: "OFFLINE/LOCAL fallback", reply: text });
      } catch {
        return opts.schema.parse(text);
      }
    }
    const schemaHint = opts?.schema
      ? "\n\nOdpowiedz wyłącznie poprawnym JSON-em zgodnym z wymaganym schematem, bez markdown."
      : "";
    const res = await fetch(`${cfg.base.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(cfg.key ? { authorization: `Bearer ${cfg.key}` } : {}),
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          ...(opts?.system ? [{ role: "system", content: opts.system }] : []),
          { role: "user", content: prompt + schemaHint },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Inference HTTP ${res.status}.`);
    const data: any = await res.json();
    const text: string = data?.choices?.[0]?.message?.content ?? "";
    if (!opts?.schema) return text;
    const jsonText = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    return opts.schema.parse(JSON.parse(jsonText));
  },
};

const tool: Ctx["tool"] = {
  async generate_media() {
    throw new Error(
      "GATED: generowanie grafik niedostępne w APK offline — wgraj własne zdjęcie maskotki.",
    );
  },
};

function makeCtx(state: { invalidated: boolean }): Ctx {
  return {
    db: () => db,
    // Tryb wbudowany = urządzenie właściciela: pełny dostęp od razu,
    // bez logowania i tokenu. Role owner/member obowiązują w trybie
    // zdalnym (backend S22 + social login).
    viewer: { isOwner: true, id: "owner" },
    invalidateQueries() {
      state.invalidated = true;
    },
    async executePrivileged(contract) {
      const name = (contract as any).__osaPrivilegedName as string | undefined;
      const gated =
        "GATED: panel Termux SSH wymaga backendu z proxy Tailscale (tryb zdalny S22); w APK wbudowanym niedostępny.";
      if (name === "termuxProbe") {
        return contract.response.parse({
          ok: false,
          banner: null,
          error: gated,
          durationMs: 0,
        });
      }
      if (name === "termuxCommand") {
        return contract.response.parse({
          ok: false,
          exitCode: null,
          stdout: "",
          stderr: "",
          error: gated,
          durationMs: 0,
        });
      }
      throw new Error(`GATED: privileged ${name ?? "?"} niedostępny w APK wbudowanym.`);
    },
    inference,
    tool,
    blobs,
  };
}

export async function dispatchEmbedded(
  actionName: string,
  args: unknown,
): Promise<{ data: unknown; invalidated: boolean }> {
  await init();
  const action = (Actions as Record<string, any>)[actionName];
  if (!action) throw new Error(`Nieznana akcja: ${actionName}`);
  const state = { invalidated: false };
  const parsedArgs = action.request.parse(args ?? {});
  const result = await action.handler(makeCtx(state), parsedArgs);
  const parsed = action.response.safeParse(result);
  const persisted = await persistNow();
  if (!persisted.idb && !persisted.preferences) {
    throw new Error(
      `Zapis bazy nie powiódł się w żadnym lustrze (IDB+Preferences): ${persisted.error}. ` +
        "Zmiana jest w pamięci — nie ubijaj apki, zwolnij miejsce i ponów akcję.",
    );
  }
  if (!parsed.success) {
    console.error(`response schema mismatch: ${actionName}`, parsed.error.issues);
    throw new Error(`Odpowiedź akcji ${actionName} niezgodna ze schematem.`);
  }
  return { data: parsed.data, invalidated: state.invalidated };
}

