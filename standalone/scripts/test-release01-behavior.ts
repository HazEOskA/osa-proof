// Release 01: testy ZACHOWANIA (nie obecności literałów) dla odbioru PR #103:
// propagacja błędów secure-store, deduplikacja kwarantanny, prawdziwość
// statusów Replay. Run: bun scripts/test-release01-behavior.ts
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import { migratePlaintextSecrets, type SecureAdapter } from "../client/src/secure-store";

const ROOT = join(import.meta.dir, "..");
let pass = 0, fail = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  try { await fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg); }

const fileStore = createRequire(import.meta.url)("../desktop/secure-store-file.cjs") as {
  readSecureFile: (p: string) => Record<string, string>;
};
function corruptFile(): { dir: string; file: string } {
  const dir = mkdtempSync(join(tmpdir(), "osa-r01-"));
  const file = join(dir, "secure-store.json");
  writeFileSync(file, '{"osa-proof-token":"cipher"');
  return { dir, file };
}
const quarantines = (dir: string) => readdirSync(dir).filter((f) => f.includes(".corrupt-"));

// --- secure-store: błąd odczytu nie może zniknąć ---
const throwingGet = (failKey: string | null): SecureAdapter => ({
  kind: "fake",
  available: async () => true,
  get: async (k) => {
    if (failKey === null || k === failKey) throw new Error("STOP: magazyn uszkodzony");
    return `sec-${k}`;
  },
  set: async () => { throw new Error("set nie powinien być wołany po błędzie odczytu"); },
  remove: async () => {},
});

await check("migracja: błąd secure.get wraca do wołającego, plaintext nietknięty", async () => {
  const plain = new Map([["a", "plain-a"]]);
  const r = await migratePlaintextSecrets({
    keys: ["a"], secure: throwingGet(null), requireSecure: true,
    readPlain: async (k) => plain.get(k) ?? null,
    deletePlain: async (k) => { plain.delete(k); },
  }).then((ok) => ok, (e: Error) => e);
  const message = r instanceof Error ? r.message : (r.errors ?? []).join(" ");
  assert(message.includes("STOP"), `błąd połknięty: ${JSON.stringify(r)}`);
  assert(plain.get("a") === "plain-a", "plaintext skasowany mimo błędu");
});

await check("migracja: jeden nieczytelny klucz nie gubi pozostałych", async () => {
  const r = await migratePlaintextSecrets({
    keys: ["bad", "good"], secure: throwingGet("bad"), requireSecure: true,
    readPlain: async () => null, deletePlain: async () => {},
  });
  assert(r.values.good === "sec-good", "zdrowy klucz nie odtworzony");
  assert((r.errors ?? []).length === 1, `errors=${JSON.stringify(r.errors)}`);
});

await check("start desktopu z uszkodzonym plikiem: status unavailable + zdarzenie błędu", async () => {
  const { file } = corruptFile();
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); },
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size; },
  };
  const events: string[] = [];
  const g = globalThis as any;
  g.localStorage = storage;
  g.sessionStorage = storage;
  g.window = {
    localStorage: storage,
    sessionStorage: storage,
    dispatchEvent: (e: CustomEvent) => { events.push(String(e.detail)); return true; },
    osaDesktop: {
      secureAvailable: async () => ({ available: true }),
      secureGet: async () => { fileStore.readSecureFile(file); return { value: null }; },
      secureSet: async () => { fileStore.readSecureFile(file); },
      secureRemove: async () => { fileStore.readSecureFile(file); },
    },
  };
  const durable = await import("../client/src/durable-config");
  await durable.hydrateDurableConfig();
  const status = durable.getSecureStoreStatus();
  assert(status.mode === "unavailable", `mode=${status.mode} (${status.detail})`);
  assert(status.detail.includes("STOP"), status.detail);
  assert(events.some((m) => m.includes("STOP")), "brak zdarzenia osa-secure-store-error");
});

await check("zapis sekretu po starcie pada: status + zdarzenie, sekret nie zostaje w pamięci", async () => {
  const durable = await import("../client/src/durable-config");
  const g = globalThis as any;
  const events: string[] = [];
  g.window.dispatchEvent = (e: CustomEvent) => { events.push(String(e.detail)); return true; };
  durable.durableSet("osa-proof-token", "nowy");
  await Bun.sleep(30);
  assert(events.some((m) => m.includes("STOP")), `events=${events.length}`);
  assert(durable.getSecret("osa-proof-token") === null, "sekret udaje zapisany");
});

// --- kwarantanna pliku: jedna kopia na unikalne bajty ---
await check("kwarantanna: 5 odczytów tych samych bajtów = 1 kopia", async () => {
  const { dir, file } = corruptFile();
  for (let i = 0; i < 5; i++) {
    try { fileStore.readSecureFile(file); } catch { /* oczekiwany STOP */ }
    await Bun.sleep(3);
  }
  assert(quarantines(dir).length === 1, `kopii=${quarantines(dir).length}`);
});

await check("kwarantanna: inne uszkodzone bajty = druga kopia, pierwsza nietknięta", async () => {
  const { dir, file } = corruptFile();
  try { fileStore.readSecureFile(file); } catch { /* STOP */ }
  const first = quarantines(dir)[0];
  const firstBytes = readFileSync(join(dir, first), "utf8");
  await Bun.sleep(3);
  writeFileSync(file, "{inne");
  let message = "";
  try { fileStore.readSecureFile(file); } catch (e) { message = (e as Error).message; }
  assert(quarantines(dir).length === 2, `kopii=${quarantines(dir).length}`);
  assert(readFileSync(join(dir, first), "utf8") === firstBytes, "pierwsza kopia zmieniona");
  assert(message.includes(".corrupt-"), "komunikat nie wskazuje kopii");
});

// --- Replay: status tylko z dowodu ---
async function freshCtx() {
  const SQL = await initSqlJs();
  const sqlite = new SQL.Database();
  sqlite.exec("PRAGMA foreign_keys=ON;");
  for (const f of readdirSync(join(ROOT, "drizzle")).filter((f) => f.endsWith(".sql")).sort())
    for (const s of readFileSync(join(ROOT, "drizzle", f), "utf8").split("--> statement-breakpoint"))
      if (s.trim()) sqlite.exec(s.trim());
  const db = drizzle(sqlite, { schema });
  const ctx: any = {
    db: () => db, viewer: { isOwner: true, id: "owner" }, invalidateQueries() {},
    async executePrivileged() { throw new Error("GATED"); },
    inference: { async complete() { throw new Error("GATED"); } },
    blobs: { async put() {}, async getUrl() { return ""; }, async delete() {} },
  };
  const call = async (name: string, args: unknown = {}) => {
    const d = (Actions as any)[name];
    return d.response.parse(await d.handler(ctx, d.request.parse(args)));
  };
  const seal = async (title: string, payload: unknown) => {
    await call("createReceipt", { title, intent: title, payloadText: JSON.stringify(payload), gateApproved: true, agentName: "OSA" });
    const rows = await db.select().from(schema.receipts);
    return rows[rows.length - 1]!;
  };
  const replay = async () => {
    const r = await call("missionReplay");
    const byId = new Map<string, string>(r.steps.map((s: any) => [s.id, s.status]));
    const nodes = new Map<string, string>(r.nodes.map((n: any) => [n.id, n.status]));
    return { step: (id: string) => byId.get(id), node: (id: string) => nodes.get(id) };
  };
  return { db, call, seal, replay };
}

await check("Replay: receipt bez weryfikacji nie jest PASS (krok i graf zgodne)", async () => {
  const t = await freshCtx();
  const r = await t.seal("bez weryfikacji", { note: "x" });
  const v = await t.replay();
  assert(v.step(`receipt-${r.id}`) === "UNKNOWN", `krok=${v.step(`receipt-${r.id}`)}`);
  assert(v.node(`receipt-${r.id}`) === "UNKNOWN", `graf=${v.node(`receipt-${r.id}`)}`);
});

await check("Replay: deklarowany PASS w payloadzie bez weryfikacji = UNKNOWN; po weryfikacji PASS", async () => {
  const t = await freshCtx();
  const r = await t.seal("claim", { status: "PASS", steps: [{ tool: "bun test", status: "PASS" }] });
  let v = await t.replay();
  assert(v.step(`receipt-${r.id}`) === "UNKNOWN", `przed: ${v.step(`receipt-${r.id}`)}`);
  assert(v.step(`receipt-${r.id}-step-0`) === "UNKNOWN", `krok przed: ${v.step(`receipt-${r.id}-step-0`)}`);
  await t.call("verifyReceipt", { id: r.id });
  v = await t.replay();
  assert(v.step(`receipt-${r.id}`) === "PASS", `po: ${v.step(`receipt-${r.id}`)}`);
  assert(v.step(`receipt-${r.id}-step-0`) === "PASS", `krok po: ${v.step(`receipt-${r.id}-step-0`)}`);
});

await check("Replay: deklarowany FAIL zostaje FAIL, 'NOT OK' nie jest PASS", async () => {
  const t = await freshCtx();
  const r = await t.seal("claim-fail", { steps: [{ tool: "a", status: "FAILED" }, { tool: "b", status: "NOT OK" }] });
  await t.call("verifyReceipt", { id: r.id });
  const v = await t.replay();
  assert(v.step(`receipt-${r.id}-step-0`) === "FAIL", `FAILED -> ${v.step(`receipt-${r.id}-step-0`)}`);
  assert(v.step(`receipt-${r.id}-step-1`) !== "PASS", `NOT OK -> ${v.step(`receipt-${r.id}-step-1`)}`);
});

await check("Replay: ręczne 'done' zadania Code nie jest PASS", async () => {
  const t = await freshCtx();
  await t.db.insert(schema.codeTasks).values({ repo: "a/b", title: "t", status: "done", model: "m" } as any);
  const row = (await t.db.select().from(schema.codeTasks))[0]!;
  const v = await t.replay();
  assert(v.step(`task-${row.id}`) === "UNKNOWN", `task=${v.step(`task-${row.id}`)}`);
});

await check("Replay: przy >200 weryfikacjach liczy się NAJNOWSZA (FAIL), nie stara (PASS)", async () => {
  const t = await freshCtx();
  const r = await t.seal("historia", { n: 1 });
  const row = (result: "pass" | "fail") => ({ receiptId: r.id, receiptHash: r.receiptHash, result, checks: "[]" });
  for (let i = 0; i < 200; i++) await t.db.insert(schema.verifications).values(row("pass"));
  await t.db.insert(schema.verifications).values(row("fail"));
  const v = await t.replay();
  assert(v.node(`receipt-${r.id}`) === "FAIL", `graf=${v.node(`receipt-${r.id}`)}`);
  assert(v.step(`receipt-${r.id}`) === "FAIL", `krok=${v.step(`receipt-${r.id}`)}`);
});

await check("Replay: weryfikacja innego hasha (to samo id po imporcie) nie daje PASS", async () => {
  const t = await freshCtx();
  const r = await t.seal("po imporcie", { n: 2 });
  await t.db.insert(schema.verifications).values({ receiptId: r.id, receiptHash: "0".repeat(64), result: "pass", checks: "[]" });
  const v = await t.replay();
  assert(v.node(`receipt-${r.id}`) === "UNKNOWN", `graf=${v.node(`receipt-${r.id}`)}`);
  assert(v.step(`receipt-${r.id}`) === "UNKNOWN", `krok=${v.step(`receipt-${r.id}`)}`);
});

console.log(`\ntest-release01-behavior: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
