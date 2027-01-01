// BRAMKA BAZY (01.01.2027, Osa) — wydanie na 4 systemy:
// Android + Windows + Linux + macOS, ten sam kod persystencji.
// Błąd odzyskiwania NIGDY nie nadpisuje istniejących danych.
// Scenariusze: restart/kill, aktualizacja, korupcja primary,
// korupcja obu kopii, pad migracji, import bez bramki, quota/zapis
// do slotu A/B. Dowód: hashe bajtów przed/po, dane identyczne.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import {
  classifyCopy,
  decideRecovery,
  makePersistMeta,
  pickWriteSlot,
  sha256Hex,
  type PersistCopy,
} from "../client/src/embedded/persistCore";

const ROOT = join(import.meta.dir, "..");
let pass = 0;
let fail = 0;
async function check(name: string, fn: () => Promise<void>) {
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

const SQL = await initSqlJs();
const migrationFiles = readdirSync(join(ROOT, "drizzle"))
  .filter((f) => f.endsWith(".sql"))
  .sort();
function applyMigrations(sqlite: any, files: string[]) {
  sqlite.exec(
    "CREATE TABLE IF NOT EXISTS __osa_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)",
  );
  for (const f of files) {
    const sql = readFileSync(join(ROOT, "drizzle", f), "utf8");
    sqlite.exec("BEGIN");
    try {
      for (const stmt of sql.split("--> statement-breakpoint")) {
        if (stmt.trim()) sqlite.exec(stmt.trim());
      }
      sqlite.run("INSERT OR IGNORE INTO __osa_migrations (name, applied_at) VALUES (?, ?)", [f, Date.now()]);
      sqlite.exec("COMMIT");
    } catch (e) {
      sqlite.exec("ROLLBACK");
      throw e;
    }
  }
}
function ctxFor(sqlite: any) {
  const db = drizzle(sqlite, { schema });
  return {
    db: () => db,
    viewer: { isOwner: true, id: "owner" },
    invalidateQueries() {},
    executePrivileged: async () => { throw new Error("GATED"); },
    inference: { complete: async () => { throw new Error("GATED"); } },
    tool: { generate_media: async () => { throw new Error("GATED"); } },
    blobs: { put: async () => {}, getUrl: async () => "", delete: async () => {} },
  } as any;
}
async function call(sqlite: any, action: string, args: any = {}) {
  const d = (Actions as any)[action];
  const r = await d.handler(ctxFor(sqlite), d.request.parse(args));
  const p = d.response.safeParse(r);
  if (!p.success) throw new Error(`${action} schema`);
  return p.data;
}
function seedSettings(sqlite: any) {
  sqlite.exec(
    "INSERT INTO settings (key, value) VALUES " +
      "('mcp_url', 'https://example.ts.net:10000/mcp')," +
      "('dock_items', '[\"chat\",\"spaces\",\"ideas\",\"feed\",\"tasks\",\"agent\"]')," +
      "('dock_labels', 'off') " +
      "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  );
}
function readSeed(sqlite: any) {
  const get = (k: string) =>
    sqlite.exec("SELECT value FROM settings WHERE key=?", [k])[0]?.values[0]?.[0];
  return {
    receipts: sqlite.exec("SELECT COUNT(*) FROM receipts")[0].values[0][0],
    mcpUrl: get("mcp_url"),
    dock: get("dock_items"),
  };
}
async function copyOf(source: string, bytes: Uint8Array, gen: number): Promise<PersistCopy> {
  return { source, bytes, metaRaw: await makePersistMeta(bytes, gen) };
}
function corrupt(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes);
  for (let i = 100; i < Math.min(out.length, 400); i++) out[i] ^= 0xff;
  return out;
}

// Seed: baza „v50" (migracje do 0010) + receipt + ustawienia.
const seedDb = new SQL.Database();
applyMigrations(seedDb, migrationFiles.filter((f) => f < "0011"));
await call(seedDb, "createReceipt", {
  title: "bramka bazy seed", intent: "dane użytkownika", payloadText: "{}",
  gateApproved: true, agentName: "OSA",
});
seedSettings(seedDb);
const seedBytes = seedDb.export();
const seedHash = await sha256Hex(seedBytes);
console.log(`seed: ${seedBytes.length} B sha256=${seedHash.slice(0, 16)}…`);

await check("a restart/kill: eksport bajtów → nowy proces → dane identyczne", async () => {
  const restarted = new SQL.Database(seedBytes);
  const data = readSeed(restarted);
  assert(data.receipts === 1 && data.mcpUrl === "https://example.ts.net:10000/mcp", JSON.stringify(data));
  assert(String(data.dock).includes("chat"), "dock zachowany");
  const state = await call(restarted, "getState");
  assert(state.receipts.length === 1, "receipt czytelny akcją po restarcie");
});

await check("b aktualizacja: migracje 0011+ na seedzie → dane identyczne, funkcje działają", async () => {
  const upgraded = new SQL.Database(seedBytes);
  applyMigrations(upgraded, migrationFiles.filter((f) => f >= "0011"));
  const data = readSeed(upgraded);
  assert(data.receipts === 1 && data.mcpUrl === "https://example.ts.net:10000/mcp", JSON.stringify(data));
  const state = await call(upgraded, "getState");
  assert(state.receipts.length === 1, "receipt po aktualizacji");
  // Desktop 0.1 → kolejna: ten sam mechanizm, generacja rośnie, slot A/B.
  const gen1 = await copyOf("idb:a", upgraded.export(), 7);
  const decision = await decideRecovery([gen1], { metaPresent: true, readErrors: [] });
  assert(decision.action === "use" && decision.nextGen === 8, "generacja rośnie po aktualizacji");
});

await check("c korupcja primary (nowsza): zdrowa starsza wygrywa, uszkodzona do kwarantanny", async () => {
  const healthy = await copyOf("idb:a", seedBytes, 3);
  const badBytes = corrupt(seedBytes);
  const bad = await copyOf("idb:b", seedBytes, 4);
  bad.bytes = badBytes; // meta z dobrych bajtów, bajty zepsute = korupcja
  const badHashBefore = await sha256Hex(bad.bytes);
  const decision = await decideRecovery([healthy, bad], { metaPresent: true, readErrors: [] });
  assert(decision.action === "use", `decyzja=${decision.action}`);
  if (decision.action === "use") {
    assert(decision.chosen.copy.source === "idb:a", "wybrana zdrowa starsza");
    assert(decision.corrupt.length === 1 && decision.corrupt[0].copy.source === "idb:b", "uszkodzona oznaczona");
  }
  assert((await sha256Hex(bad.bytes)) === badHashBefore, "bajty uszkodzonej kopii nietknięte");
  console.log(`  korupcja primary: hash przed=po ${badHashBefore.slice(0, 16)}…`);
});

await check("d korupcja obu kopii: STOP, zero świeżej bazy, bajty zachowane (hash przed=po)", async () => {
  const a = await copyOf("idb:a", seedBytes, 3);
  a.bytes = corrupt(seedBytes);
  const b = await copyOf("preferences:b", seedBytes, 4);
  b.bytes = corrupt(seedBytes);
  const hashesBefore = [await sha256Hex(a.bytes), await sha256Hex(b.bytes)];
  const decision = await decideRecovery([a, b], { metaPresent: true, readErrors: [] });
  assert(decision.action === "stop", `decyzja=${decision.action} (fresh = nadpisanie danych!)`);
  const hashesAfter = [await sha256Hex(a.bytes), await sha256Hex(b.bytes)];
  assert(JSON.stringify(hashesBefore) === JSON.stringify(hashesAfter), "hash przed=po");
  console.log(`  obie kopie: STOP, hashe ${hashesBefore.map((h) => h.slice(0, 12)).join("/")} bez zmian`);
});

await check("d2 meta bez bajtów / błąd odczytu / zły base64: STOP, nie fresh", async () => {
  const metaOnly = await decideRecovery([], { metaPresent: true, readErrors: [] });
  assert(metaOnly.action === "stop", "meta bez bajtów = STOP");
  const readErr = await decideRecovery([], { metaPresent: false, readErrors: ["IDB a: quota"] });
  assert(readErr.action === "stop", "błąd odczytu = STOP");
  const emptyCopy = await decideRecovery(
    [{ source: "preferences:a", bytes: new Uint8Array(0), metaRaw: await makePersistMeta(seedBytes, 2) }],
    { metaPresent: true, readErrors: [] },
  );
  assert(emptyCopy.action === "stop", "pusta kopia z meta = STOP");
  const trulyFresh = await decideRecovery([], { metaPresent: false, readErrors: [] });
  assert(trulyFresh.action === "fresh", "udowodniony brak danych = fresh dozwolony");
});

await check("e pad migracji: rollback, dane i bajty na dysku nietknięte", async () => {
  const db = new SQL.Database(seedBytes);
  const before = readSeed(db);
  let threw = false;
  try {
    db.exec("BEGIN");
    db.exec("CREATE TABLE gate_probe (id INTEGER)");
    db.exec("INSERT INTO nieistniejaca_tabela VALUES (1)");
    db.exec("COMMIT");
  } catch {
    threw = true;
    db.exec("ROLLBACK");
  }
  assert(threw, "migracja miała paść");
  const after = readSeed(db);
  assert(JSON.stringify(before) === JSON.stringify(after), "dane po rollback identyczne");
  const probe = db.exec("SELECT name FROM sqlite_master WHERE name='gate_probe'");
  assert(!probe[0]?.values.length, "częściowa migracja wycofana");
  // Bajty źródła (dysk) nigdy nie były celem zapisu przy padzie.
  assert((await sha256Hex(seedBytes)) === seedHash, "hash bajtów źródła bez zmian");
});

await check("f import starego eksportu bez bramki nie kasuje nowszych danych", async () => {
  const db = new SQL.Database();
  applyMigrations(db, migrationFiles);
  await call(db, "createReceipt", {
    title: "nowszy lokalny", intent: "nie kasuj", payloadText: "{}",
    gateApproved: true, agentName: "OSA",
  });
  seedSettings(db);
  const exported = await call(db, "exportState");
  const json = typeof exported === "string" ? exported : exported.json ?? JSON.stringify(exported);
  await call(db, "createReceipt", {
    title: "jeszcze nowszy", intent: "po eksporcie", payloadText: "{}",
    gateApproved: true, agentName: "OSA",
  });
  const noGate = await call(db, "importState", { json, gateApproved: true });
  assert(!noGate.ok && noGate.conflict === true, `import bez replace gate: ${JSON.stringify(noGate).slice(0, 120)}`);
  const state = await call(db, "getState");
  assert(state.receipts.length === 2, `dane po odrzuconym imporcie=${state.receipts.length}`);
});

await check("g zapis A/B: cel to slot starszy/uszkodzony, najnowsza zdrowa nietknięta (quota/kill)", async () => {
  const a = await classifyCopy(await copyOf("idb:a", seedBytes, 5));
  const b = await classifyCopy(await copyOf("idb:b", seedBytes, 4));
  assert(pickWriteSlot([{ slot: "a", classified: a }, { slot: "b", classified: b }]) === "b",
    "zapis do starszego slotu b, gen5 w a nietknięta");
  const badB = await copyOf("idb:b", seedBytes, 6);
  badB.bytes = corrupt(seedBytes);
  const badClassified = await classifyCopy(badB);
  assert(pickWriteSlot([{ slot: "a", classified: a }, { slot: "b", classified: badClassified }]) === "b",
    "zapis do uszkodzonego slotu (po kwarantannie), zdrowa a nietknięta");
  assert(pickWriteSlot([{ slot: "a", classified: a }, { slot: "b", classified: null }]) === "b",
    "pusty slot pierwszy");
});

await check("h runtime: STOP/quarantine/eksport/świeży start tylko za frazą (statyka kodu)", async () => {
  const runtime = readFileSync(join(ROOT, "client/src/embedded/runtime.ts"), "utf8");
  for (const needle of [
    "decideRecovery", "quarantineCopy", "exportRescueBundle",
    "resetDatabaseAfterGate", "USUWAM BAZĘ", "snapshot przed migracją",
    "STOP bramki bazy", "pickWriteSlot", "read-back",
  ]) {
    assert(runtime.includes(needle), `runtime brak ${needle}`);
  }
  assert(!runtime.includes("loadPersistCandidates"), "stara ścieżka gubiąca uszkodzone kopie usunięta");
  const main = readFileSync(join(ROOT, "client/src/main.tsx"), "utf8");
  assert(main.includes("RecoveryStopOverlay") && main.includes("eksport ratunkowy"),
    "overlay STOP z eksportem ratunkowym");
});

console.log(`\ntest-db-recovery-gate: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
