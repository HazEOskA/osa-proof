// Test Pomysły + Aktualności (APK v30) na embedded runtime poza
// WebView: sql.js + Drizzle + migracje drizzle/ (w tym 0014 ideas),
// ctx jak w embedded/runtime.ts. Uruchom: bun scripts/test-ideas-feed-v30.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const SQL = await initSqlJs();
const sqlite = new SQL.Database();
sqlite.exec("PRAGMA foreign_keys=ON;");
for (const file of readdirSync(join(import.meta.dir, "..", "drizzle"))
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
  const sql = readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8");
  for (const stmt of sql.split("--> statement-breakpoint")) {
    const trimmed = stmt.trim();
    if (trimmed) sqlite.exec(trimmed);
  }
}
const db = drizzle(sqlite, { schema });
const ctx: any = {
  db: () => db,
  viewer: { isOwner: true, id: "owner" },
  invalidateQueries() {},
  async executePrivileged(contract: any) {
    throw new Error(`GATED: privileged ${contract.__osaPrivilegedName ?? "?"}`);
  },
  inference: { async complete() { throw new Error("GATED: inference offline"); } },
  tool: { async generate_media() { throw new Error("GATED: media offline"); } },
  blobs: {
    async put() {},
    async getUrl() { throw new Error("brak bloba"); },
    async delete() {},
  },
};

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
function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  assert(def, `brak akcji ${action}`);
  const parsedArgs = def.request.parse(args);
  const result = await def.handler(ctx, parsedArgs);
  const parsed = def.response.safeParse(result);
  if (!parsed.success) throw new Error(`response schema mismatch ${action}: ${JSON.stringify(parsed.error.issues).slice(0, 300)}`);
  return parsed.data;
}

console.log(`actions=${Object.keys(Actions).length}`);

await check("karty: 11 podpinek (v33 +Docker Sandbox), status+źródło+czas, zero fikcyjnych POŁĄCZONE", async () => {
  const s = await call("connectGateState");
  assert(s.cards.length === 11, "11 kart");
  for (const id of ["github","google","meta","elevenlabs","shopify","mcp-neurosa","mcp-gate","codespace","solana","webhooks","docker-sandbox"])
    assert(s.cards.some((c: any) => c.id === id), `karta ${id}`);
  assert(s.cards.every((c: any) => c.source && c.updatedAt && c.statusPl), "źródło+czas");
  assert(!s.cards.some((c: any) => c.status === "CONNECTED"), "pusta baza = zero POŁĄCZONE");
  assert(s.cards.find((c: any) => c.id === "meta").status === "GATED", "Meta GATED ręczna publikacja");
});
await check("connect QR: sesja PENDING, payload tylko karta+kod, receipt", async () => {
  const r = await call("connectGateConnect", { id: "mcp-neurosa", gateApproved: true });
  assert(r.status === "PENDING" && r.method === "qr", "PENDING qr");
  assert(r.qrPayload.startsWith("osaproof://connect?card=mcp-neurosa&code="), "payload");
  assert(!/token/i.test(r.qrPayload), "token nie w QR");
  assert(r.receiptHash.length === 64 && r.steps.length === 4, "receipt+kreator");
});
await check("connect login: OAuth live GATED, nie POŁĄCZONE", async () => {
  const r = await call("connectGateConnect", { id: "shopify", gateApproved: true });
  assert(r.status === "GATED", "shopify GATED");
});
await check("test bez sygnału = UNKNOWN z powodem + receipt", async () => {
  const r = await call("connectGateTest", { id: "google", gateApproved: true });
  assert(r.status === "UNKNOWN" && r.detail.includes("Brak żywego sygnału"), "UNKNOWN");
  assert(r.receiptHash.length === 64, "receipt testu");
});
await check("generator QR: jednorazowy kod, ważność 10 min", async () => {
  const r = await call("connectGateQr", { id: "codespace", gateApproved: true });
  assert(r.code.length === 6 && r.qrPayload.includes("card=codespace"), "qr codespace");
  const ttl = new Date(r.expiresAt).getTime() - Date.now();
  assert(ttl > 9 * 60e3 && ttl <= 10 * 60e3 + 5e3, "TTL 10 min");
});
await check("prawdziwy sygnał: cache GitHub = POŁĄCZONE ze źródłem", async () => {
  await db.insert(schema.settings).values({ key: "github_cache_at", value: String(Date.now()) });
  const s = await call("connectGateState");
  const gh = s.cards.find((c: any) => c.id === "github");
  assert(gh.status === "CONNECTED" && gh.source.includes("github_cache"), "github CONNECTED z dowodu");
});
await check("disconnect za bramką + łańcuch receiptów rośnie", async () => {
  const before = (await call("connectGateState")).receipts.length;
  const r = await call("connectGateDisconnect", { id: "mcp-neurosa", gateApproved: true });
  assert(r.status === "NOT_CONNECTED", "odłączone");
  const after = (await call("connectGateState")).receipts.length;
  assert(after === before + 1, "receipt disconnect");
});
await check("mutacja bez gateApproved odrzucona przez schemat", async () => {
  let threw = false;
  try { await call("connectGateConnect", { id: "github" }); } catch { threw = true; }
  assert(threw, "gate wymagana");
});
console.log(`\nconnect-gate-v32: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
