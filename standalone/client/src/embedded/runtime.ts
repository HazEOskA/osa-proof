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
// skonfigurowanego endpointu inference (secure-store osa-inference).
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
import { getSecret } from "../durable-config";
import { setRpcTransport } from "../../../server/src/devnetRpc";
import { setDockerTransport } from "../../../server/src/dockerSandbox";
import {
  classifyCopy,
  decideRecovery,
  isAlreadyExistsError,
  makePersistMeta,
  pickWriteSlot,
  sha256Hex,
  type ClassifiedCopy,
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
// BRAMKA BAZY (01.01.2027): generacje A/B per magazyn + legacy.
// Zapis idzie do slotu starszego/uszkodzonego/pustego; najnowsza
// zdrowa generacja zostaje nietknięta do zweryfikowanego zapisu
// nowej (read-back hash). Uszkodzony slot przed nadpisaniem trafia
// do kwarantanny; kwarantanna padła = slotu nie ruszamy.
const SLOT_KEYS = {
  idb: {
    a: ["sqlite_a", "sqlite_a_meta"],
    b: ["sqlite_b", "sqlite_b_meta"],
    legacy: ["sqlite", "sqlite_meta"],
  },
  preferences: {
    a: ["osa-proof-sqlite-a-v1", "osa-proof-sqlite-a-meta-v1"],
    b: ["osa-proof-sqlite-b-v1", "osa-proof-sqlite-b-meta-v1"],
    legacy: ["osa-proof-sqlite-v1", "osa-proof-sqlite-meta-v1"],
  },
} as const;
type StoreName = keyof typeof SLOT_KEYS;
type SlotName = "a" | "b";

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

export interface RecoveryState {
  status: "ok" | "recovered" | "stop";
  reason: string;
  chosenSource: string;
  corrupt: { source: string; reason: string; bytes: number; sha256: string }[];
  quarantined: string[];
}
let recoveryState: RecoveryState = {
  status: "ok", reason: "", chosenSource: "", corrupt: [], quarantined: [],
};
export function getRecoveryState(): RecoveryState {
  return recoveryState;
}

let nextGen = 1;
// Cache klasyfikacji slotów (odczyt przy starcie, aktualizacja po zapisie).
const slotCache: Record<StoreName, Record<SlotName, ClassifiedCopy | null>> = {
  idb: { a: null, b: null },
  preferences: { a: null, b: null },
};

async function quarantineCopy(copy: PersistCopy, why: string): Promise<string> {
  const hash = await sha256Hex(copy.bytes);
  // Klucz z treści (bajty + meta), nie z czasu: restart z tą samą
  // uszkodzoną kopią nie dokłada kolejnej pełnej kopii do IDB.
  const identity = await sha256Hex(new TextEncoder().encode(`${hash}\n${copy.metaRaw ?? ""}`));
  const key = `quarantine:${copy.source}:${identity}`;
  if ((await idbGet("kv", key)) !== undefined) {
    if (!recoveryState.quarantined.includes(key)) recoveryState.quarantined.push(key);
    return key;
  }
  const record = JSON.stringify({
    at: new Date().toISOString(), why, source: copy.source, metaRaw: copy.metaRaw ?? null,
    bytes: copy.bytes.length, sha256: hash, b64: bytesToBase64(copy.bytes),
  });
  // Kwarantanna w IDB (duże bajty); Preferences tylko mały ślad meta,
  // bo localStorage/SharedPreferences mają limity — bajty ratuje IDB
  // albo eksport ratunkowy użytkownika.
  await idbPut("kv", key, record);
  recoveryState.quarantined.push(key);
  return key;
}

export interface PersistResult { idb: boolean; preferences: boolean; error: string }
export let lastPersistError = "";
let persistChain: Promise<unknown> = Promise.resolve();

async function persistToStore(
  store: StoreName, bytes: Uint8Array, meta: string, gen: number,
): Promise<void> {
  const slots = (["a", "b"] as SlotName[]).map((slot) => ({
    slot, classified: slotCache[store][slot],
  }));
  const target = pickWriteSlot(slots) as SlotName;
  const existing = slotCache[store][target];
  if (existing && !existing.intact) {
    // Ślad przed nadpisaniem; pad kwarantanny = slotu nie ruszamy.
    await quarantineCopy(existing.copy, `nadpisanie uszkodzonego slotu: ${existing.reason}`);
  }
  const [bytesKey, metaKey] = SLOT_KEYS[store][target];
  if (store === "idb") {
    await idbPutMany("kv", [[bytesKey, bytes], [metaKey, meta]]);
    const back = (await idbGet("kv", bytesKey)) as Uint8Array | undefined;
    if (!back || (await sha256Hex(back)) !== (await sha256Hex(bytes))) {
      throw new Error("read-back IDB: hash niezgodny po zapisie");
    }
  } else {
    await Preferences.set({ key: bytesKey, value: bytesToBase64(bytes) });
    await Preferences.set({ key: metaKey, value: meta });
    const back = await Preferences.get({ key: bytesKey });
    if (!back.value || (await sha256Hex(base64ToBytes(back.value))) !== (await sha256Hex(bytes))) {
      throw new Error("read-back Preferences: hash niezgodny po zapisie");
    }
  }
  slotCache[store][target] = await classifyCopy({
    source: `${store}:${target}`, bytes, metaRaw: meta,
  });
  void gen;
}

function persistNow(): Promise<PersistResult> {
  if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
  const run = async (): Promise<PersistResult> => {
    if (!sqlite) return { idb: false, preferences: false, error: "brak bazy" };
    if (recoveryState.status === "stop") {
      return { idb: false, preferences: false, error: "STOP bramki bazy — zapis zablokowany" };
    }
    const bytes = sqlite.export();
    const gen = nextGen++;
    const meta = await makePersistMeta(bytes, gen);
    const result: PersistResult = { idb: false, preferences: false, error: "" };
    try {
      await persistToStore("idb", bytes, meta, gen);
      result.idb = true;
    } catch (e) {
      result.error = `IDB: ${e instanceof Error ? e.message : String(e)}`;
      console.error("embedded persist IDB failed", e);
    }
    try {
      await persistToStore("preferences", bytes, meta, gen);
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

interface LoadedCopies {
  copies: PersistCopy[];
  metaPresent: boolean;
  readErrors: string[];
}

async function loadAllCopies(): Promise<LoadedCopies> {
  const copies: PersistCopy[] = [];
  const readErrors: string[] = [];
  let metaPresent = false;
  for (const slot of ["a", "b", "legacy"] as const) {
    const [bytesKey, metaKey] = SLOT_KEYS.idb[slot];
    try {
      const bytes = (await idbGet("kv", bytesKey)) as Uint8Array | undefined;
      const metaRaw = (await idbGet("kv", metaKey)) as string | undefined;
      if (metaRaw) metaPresent = true;
      if (bytes?.length) copies.push({ source: `idb:${slot}`, bytes, metaRaw });
    } catch (e) {
      readErrors.push(`IDB ${slot}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  for (const slot of ["a", "b", "legacy"] as const) {
    const [bytesKey, metaKey] = SLOT_KEYS.preferences[slot];
    try {
      const pref = await Preferences.get({ key: bytesKey });
      const metaRaw = (await Preferences.get({ key: metaKey })).value;
      if (metaRaw) metaPresent = true;
      if (pref.value) {
        try {
          copies.push({ source: `preferences:${slot}`, bytes: base64ToBytes(pref.value), metaRaw });
        } catch {
          // Uszkodzony base64 to ślad danych, nie pustka: kopia zerowa
          // z meta wymusi STOP zamiast świeżej bazy.
          copies.push({ source: `preferences:${slot}`, bytes: new Uint8Array(0), metaRaw });
        }
      }
    } catch (e) {
      // Brak pluginu na web/desktop to nie błąd danych: Preferences
      // web-implementacja działa wszędzie, więc wyjątek = prawdziwy błąd.
      readErrors.push(`Preferences ${slot}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { copies, metaPresent, readErrors };
}

/** Eksport ratunkowy: wszystkie kopie (zdrowe i uszkodzone) z hashami
 *  jako JSON do pobrania. Nic nie mutuje. */
export async function exportRescueBundle(): Promise<string> {
  const { copies, metaPresent, readErrors } = await loadAllCopies();
  const entries = [];
  for (const copy of copies) {
    const classified = await classifyCopy(copy);
    entries.push({
      source: copy.source,
      intact: classified.intact,
      reason: classified.reason,
      metaRaw: copy.metaRaw ?? null,
      bytes: copy.bytes.length,
      sha256: copy.bytes.length ? await sha256Hex(copy.bytes) : "",
      b64: bytesToBase64(copy.bytes),
    });
  }
  return JSON.stringify({
    kind: "osa-proof-rescue-bundle-v1",
    exportedAt: new Date().toISOString(),
    recovery: recoveryState,
    metaPresent,
    readErrors,
    copies: entries,
  }, null, 2);
}

/** Świeży start WYŁĄCZNIE za bramką: dokładna fraza + kwarantanna
 *  wszystkich kopii przed usunięciem slotów. Pad kwarantanny = abort. */
export async function resetDatabaseAfterGate(confirmPhrase: string): Promise<void> {
  if (confirmPhrase !== "USUWAM BAZĘ") {
    throw new Error("Bramka świeżego startu: wymagana dokładna fraza potwierdzenia.");
  }
  const { copies } = await loadAllCopies();
  for (const copy of copies) {
    if (copy.bytes.length) await quarantineCopy(copy, "świeży start za bramką użytkownika");
  }
  for (const slot of ["a", "b", "legacy"] as const) {
    const [bytesKey, metaKey] = SLOT_KEYS.idb[slot];
    await idbDelete("kv", bytesKey);
    await idbDelete("kv", metaKey);
    const [pBytes, pMeta] = SLOT_KEYS.preferences[slot];
    await Preferences.remove({ key: pBytes }).catch(() => undefined);
    await Preferences.remove({ key: pMeta }).catch(() => undefined);
  }
  recoveryState = { status: "ok", reason: "", chosenSource: "", corrupt: [], quarantined: recoveryState.quarantined };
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
      // BRAMKA BAZY: decyzja z klasyfikacji WSZYSTKICH kopii.
      // Fresh tylko przy udowodnionym braku danych; uszkodzone kopie
      // nie znikają z listy (błąd v50), wątpliwość = STOP bez zapisu.
      const loaded = await loadAllCopies();
      const decision = await decideRecovery(loaded.copies, {
        metaPresent: loaded.metaPresent,
        readErrors: loaded.readErrors,
      });
      nextGen = decision.action === "stop" ? nextGen : decision.nextGen;
      // Cache slotów do wyboru celu zapisu (generacje A/B).
      for (const copy of loaded.copies) {
        const [store, slot] = copy.source.split(":") as [StoreName, string];
        if ((slot === "a" || slot === "b") && slotCache[store]) {
          slotCache[store][slot] = await classifyCopy(copy);
        }
      }
      const corruptInfo = async (list: ClassifiedCopy[]) => Promise.all(
        list.map(async (c) => ({
          source: c.copy.source, reason: c.reason,
          bytes: c.copy.bytes.length,
          sha256: c.copy.bytes.length ? await sha256Hex(c.copy.bytes) : "",
        })),
      );
      if (decision.action === "stop") {
        recoveryState = {
          status: "stop", reason: decision.reason, chosenSource: "",
          corrupt: await corruptInfo(decision.corrupt), quarantined: [],
        };
        throw new Error(decision.reason);
      }
      let chosenBytes: Uint8Array | null = null;
      let corrupt: ClassifiedCopy[] = [];
      if (decision.action === "use") {
        corrupt = decision.corrupt;
        // Integrity per kopia od najnowszej; zdrowa meta nie znaczy
        // zdrowy SQLite. Wszystkie intact padają = STOP, nie fresh.
        const intactSorted = (await Promise.all(loaded.copies.map(classifyCopy)))
          .filter((c) => c.intact)
          .sort((a, b) => b.rank - a.rank);
        let lastError: unknown = null;
        for (const candidate of intactSorted) {
          try {
            const trial = new SQL.Database(candidate.copy.bytes);
            const check = trial.exec("PRAGMA integrity_check");
            const verdict = String(check[0]?.values?.[0]?.[0] ?? "");
            if (verdict !== "ok") throw new Error(`integrity_check: ${verdict}`);
            sqlite = trial;
            chosenBytes = candidate.copy.bytes;
            recoveryState.chosenSource = candidate.copy.source;
            break;
          } catch (e) {
            lastError = e;
            corrupt = [...corrupt, { ...candidate, intact: false, reason: `integrity: ${e instanceof Error ? e.message : String(e)}` }];
            console.error(`embedded: kopia ${candidate.copy.source} odrzucona`, e);
          }
        }
        if (!sqlite) {
          const reason =
            "STOP bramki bazy: żadna kopia nie przeszła integrity_check " +
            `(${lastError instanceof Error ? lastError.message : String(lastError)}). ` +
            "Nic nie nadpisano — bajty zostają do eksportu ratunkowego.";
          recoveryState = {
            status: "stop", reason, chosenSource: "",
            corrupt: await corruptInfo(corrupt), quarantined: [],
          };
          throw new Error(reason);
        }
      } else {
        sqlite = new SQL.Database();
        recoveryState.chosenSource = "fresh (udowodniony brak danych)";
      }
      // Kwarantanna uszkodzonych kopii PRZED jakimkolwiek zapisem,
      // który mógłby je nadpisać. Pad kwarantanny nie blokuje startu
      // ze zdrowej kopii, ale zapis do tego slotu będzie zablokowany
      // przez ponowną próbę kwarantanny w persistToStore.
      for (const c of corrupt) {
        if (c.copy.bytes.length) {
          await quarantineCopy(c.copy, `start: ${c.reason}`).catch((e) =>
            console.error("kwarantanna przy starcie padła", e));
        }
      }
      recoveryState.corrupt = await corruptInfo(corrupt);
      recoveryState.status = corrupt.length ? "recovered" : "ok";
      if (corrupt.length) {
        recoveryState.reason =
          `Odzyskano ze zdrowej kopii ${recoveryState.chosenSource}; ` +
          `uszkodzone kopie w kwarantannie: ${corrupt.map((c) => c.copy.source).join(", ")}.`;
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
      const pending = files.filter((f) => !applied.has(f.name));
      // Snapshot przed migracją istniejącej bazy (aktualizacja apki):
      // pad migracji = STOP, bajty na dysku nietknięte (zapis dopiero
      // po sukcesie wszystkich migracji), snapshot w kwarantannie.
      if (pending.length && chosenBytes) {
        await quarantineCopy(
          { source: recoveryState.chosenSource, bytes: chosenBytes, metaRaw: null },
          `snapshot przed migracją (${pending.map((f) => f.name).join(",")})`,
        ).catch((e) => console.error("snapshot przed migracją padł", e));
      }
      for (const file of pending) {
        sqlite.exec("BEGIN");
        try {
          for (const stmt of file.sql.split("--> statement-breakpoint")) {
            const trimmed = stmt.trim();
            if (!trimmed) continue;
            try {
              sqlite.exec(trimmed);
            } catch (e) {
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
          const reason =
            `STOP bramki bazy: migracja ${file.name} padła ` +
            `(${e instanceof Error ? e.message : String(e)}). ` +
            "Dane na dysku nietknięte, snapshot przed migracją w kwarantannie.";
          recoveryState = { ...recoveryState, status: "stop", reason };
          sqlite = null;
          throw new Error(reason);
        }
      }
      db = drizzle(sqlite, { schema });
      // Zapis po starcie tylko gdy coś się zmieniło: fresh, migracje
      // albo odzysk po korupcji. Czysty restart nie nadpisuje kopii.
      if (decision.action === "fresh" || pending.length || corrupt.length) {
        persist();
      }
    })();
    // Błąd STOP nie może zostać w cache jako wieczna odmowa po
    // naprawie/eksporcie: kolejny dispatch próbuje od nowa.
    initPromise.catch(() => { initPromise = null; });
  }
  await initPromise;
}

/** Startowa kontrola bramki dla UI (overlay STOP). Nie rzuca. */
export async function ensureRecoveryCheck(): Promise<RecoveryState> {
  try {
    await init();
  } catch {
    /* stan w recoveryState */
  }
  return recoveryState;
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
    const raw = getSecret("osa-inference"); // P0-02: cache pamięci z secure-store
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

