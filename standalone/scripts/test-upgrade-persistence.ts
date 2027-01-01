// Test trwałości upgrade v16->v17: baza z migracjami sprzed 0011 i danymi
// (receipt, konfiguracja MCP w settings) po zastosowaniu 0011 zachowuje
// dane; konfiguracja MCP czytelna akcją; fw_* puste i działające.
// Plus statyczne dowody naprawy trwałości konfiguracji (durable-config,
// token workera poza sessionStorage, flush zapisu bazy).
// Uruchom: bun scripts/test-upgrade-persistence.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const root = join(import.meta.dir, "..");
const SQL = await initSqlJs();
const sqlite = new SQL.Database();
const files = readdirSync(join(root, "drizzle")).filter((f) => f.endsWith(".sql")).sort();
function apply(f: string) {
  for (const stmt of readFileSync(join(root, "drizzle", f), "utf8").split("--> statement-breakpoint"))
    if (stmt.trim()) sqlite.exec(stmt.trim());
}
for (const f of files.filter((f) => f < "0011")) apply(f);

const db = drizzle(sqlite, { schema });
const ctx: any = {
  db: () => db, viewer: { isOwner: true, id: "owner" }, invalidateQueries() {},
  executePrivileged: async () => { throw new Error("GATED"); },
  inference: { complete: async () => { throw new Error("GATED"); } },
  tool: { generate_media: async () => { throw new Error("GATED"); } },
  blobs: { put: async () => {}, getUrl: async () => "", delete: async () => {} },
};
async function call(a: string, args: any = {}) {
  const d = (Actions as any)[a];
  const r = await d.handler(ctx, d.request.parse(args));
  const p = d.response.safeParse(r);
  if (!p.success) throw new Error(a + " schema");
  return p.data;
}
function assert(c: any, m: string) { if (!c) throw new Error(m); }

// Dane "z v16": receipt + konfiguracja MCP z parowania QR w settings.
await call("createReceipt", { title: "v16 receipt", intent: "upgrade test", payloadText: "{}", gateApproved: true, agentName: "OSA" });
sqlite.exec("INSERT INTO settings (key, value) VALUES ('mcp_url', 'https://example.ts.net:10000/mcp'), ('mcp_token', 'test-token-v16') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
const before = sqlite.exec("SELECT COUNT(*) FROM receipts")[0].values[0][0];
assert(before === 1, "seed receipt");

// Upgrade: migracja 0011 (framework) na istniejącej bazie.
for (const f of files.filter((f) => f >= "0011")) apply(f);
apply("0011_framework.sql"); // idempotentnie jeszcze raz

const after = sqlite.exec("SELECT COUNT(*) FROM receipts")[0].values[0][0];
assert(after === 1, `receipts po upgrade=${after}`);
const mcpUrl = sqlite.exec("SELECT value FROM settings WHERE key='mcp_url'")[0].values[0][0];
const mcpToken = sqlite.exec("SELECT value FROM settings WHERE key='mcp_token'")[0].values[0][0];
assert(mcpUrl === "https://example.ts.net:10000/mcp" && mcpToken === "test-token-v16", "konfiguracja MCP przeżyła upgrade");
const fwTables = sqlite.exec("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'fw_%'")[0].values.length;
assert(fwTables === 10, `fw tables=${fwTables}`);
const layers = await call("fwGetLayers");
assert(layers.layers.length === 6, "framework działa po upgrade");
const state = await call("getState");
assert(state.receipts.length === 1, "getState po upgrade");
console.log("PASS upgrade v16->v17: receipt + konfiguracja MCP zachowane, 10 tabel fw_* dodanych");

// Statyczne dowody naprawy trwałości konfiguracji.
const durable = readFileSync(join(root, "client/src/durable-config.ts"), "utf8");
assert(durable.includes("@capacitor/preferences") && durable.includes("hydrateDurableConfig"), "durable-config Preferences");
assert(durable.includes("osa-codespace-worker-token") && durable.includes("__REDACTED__"), "klucze + redakcja sekretów");
const worker = readFileSync(join(root, "client/src/codespace/worker.ts"), "utf8");
assert(!worker.includes("sessionStorage.setItem(TOKEN_KEY"), "token workera nie zapisuje się już do sessionStorage");
assert(worker.includes("durableSet(TOKEN_KEY"), "token workera w trwałym magazynie");
const runtime = readFileSync(join(root, "client/src/embedded/runtime.ts"), "utf8");
assert(runtime.includes("await persistNow()") && runtime.includes("pagehide"), "flush zapisu bazy");
const main = readFileSync(join(root, "client/src/main.tsx"), "utf8");
assert(main.includes("hydrateDurableConfig"), "hydrate przy starcie");
console.log("PASS trwałość konfiguracji: Preferences + migracja, token workera trwały, flush bazy");
console.log("\nupgrade-persistence test: ALL PASS");
