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

// v18: publiczne RPC Solana Devnet zwraca 403 dla originu WebView
// (https://localhost). W natywnej apce wywołania RPC idą przez
// CapacitorHttp z warstwy natywnej Androida — bez originu i CORS.
// W przeglądarce (dev) zostaje zwykły fetch.
if (Capacitor.isNativePlatform()) {
  setRpcTransport(async (url, payload, timeoutMs, headers) => {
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
async function persistNow(): Promise<void> {
  if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
  if (!sqlite) return;
  const bytes = sqlite.export();
  const meta = JSON.stringify({ savedAt: new Date().toISOString(), bytes: bytes.length });
  try {
    await idbPut("kv", "sqlite", bytes);
    await idbPut("kv", "sqlite_meta", meta);
  } catch (e) {
    console.error("embedded persist IDB failed", e);
  }
  try {
    await Preferences.set({ key: DB_PREF_KEY, value: bytesToBase64(bytes) });
    await Preferences.set({ key: DB_META_KEY, value: meta });
  } catch (e) {
    console.error("embedded persist Preferences failed", e);
  }
}

async function loadPersistedDb(): Promise<Uint8Array | undefined> {
  const idbBytes = (await idbGet("kv", "sqlite").catch(() => undefined)) as
    | Uint8Array | undefined;
  const idbMetaRaw = (await idbGet("kv", "sqlite_meta").catch(() => undefined)) as
    | string | undefined;
  let prefBytes: Uint8Array | undefined;
  let prefMetaRaw: string | null = null;
  try {
    const pref = await Preferences.get({ key: DB_PREF_KEY });
    if (pref.value) prefBytes = base64ToBytes(pref.value);
    prefMetaRaw = (await Preferences.get({ key: DB_META_KEY })).value;
  } catch { /* web/dev bez pluginu */ }
  const savedAt = (raw: string | null | undefined) => {
    try { return raw ? Date.parse(JSON.parse(raw).savedAt) || 0 : 0; } catch { return 0; }
  };
  if (idbBytes?.length && prefBytes?.length) {
    return savedAt(prefMetaRaw) > savedAt(idbMetaRaw) ? prefBytes : idbBytes;
  }
  return idbBytes?.length ? idbBytes : prefBytes;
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
  // Poproś o trwały storage (anty-eviction IndexedDB).
  try { void navigator.storage?.persist?.(); } catch { /* ignore */ }
}

async function init(): Promise<void> {
  if (db) return;
  if (!initPromise) {
    initPromise = (async () => {
      const SQL = await initSqlJs({ locateFile: () => wasmUrl });
      const saved = await loadPersistedDb();
      sqlite = saved && saved.length > 0 ? new SQL.Database(saved) : new SQL.Database();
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
            if (trimmed) sqlite.exec(trimmed);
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

const blobs: Ctx["blobs"] = {
  async put(key, bytes, opts) {
    await idbPut("blobs", key, {
      bytes: new Uint8Array(bytes),
      type: opts?.contentType ?? "application/octet-stream",
    });
  },
  async getUrl(key) {
    const row = (await idbGet("blobs", key)) as
      | { bytes: Uint8Array; type: string }
      | undefined;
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
  await persistNow();
  if (!parsed.success) {
    console.error(`response schema mismatch: ${actionName}`, parsed.error.issues);
    throw new Error(`Odpowiedź akcji ${actionName} niezgodna ze schematem.`);
  }
  return { data: parsed.data, invalidated: state.invalidated };
}

export const EMBEDDED_ACTIONS = Object.keys(Actions).length;
