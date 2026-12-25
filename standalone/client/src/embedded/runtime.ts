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
  persistTimer = setTimeout(() => {
    if (!sqlite) return;
    const bytes = sqlite.export();
    void idbPut("kv", "sqlite", bytes).catch((e) =>
      console.error("embedded persist failed", e),
    );
  }, 150);
}

async function init(): Promise<void> {
  if (db) return;
  if (!initPromise) {
    initPromise = (async () => {
      const SQL = await initSqlJs({ locateFile: () => wasmUrl });
      const saved = (await idbGet("kv", "sqlite").catch(() => undefined)) as
        | Uint8Array
        | undefined;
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
      throw new Error(
        "GATED: wbudowany model niedostępny w APK offline — podepnij agenta fleet (openai/webhook) w ustawieniach albo skonfiguruj endpoint inference.",
      );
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
  persist();
  if (!parsed.success) {
    console.error(`response schema mismatch: ${actionName}`, parsed.error.issues);
    throw new Error(`Odpowiedź akcji ${actionName} niezgodna ze schematem.`);
  }
  return { data: parsed.data, invalidated: state.invalidated };
}

export const EMBEDDED_ACTIONS = Object.keys(Actions).length;
