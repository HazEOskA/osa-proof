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
let db = drizzle(sqlite, { schema });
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


await check("zapis danych + konfiguracji API/globalnych", async () => {
  await call("ideasCreate", { title: "Trwały pomysł v31", description: "nie znikaj", gateApproved: true });
  await call("updateGlobalSettings", { patch: { contentContract: { enabled: true, maxPendingIdeas: 3, feedPrompt: "Prompt trwały. CLAIM ≠ PROOF." } } });
  const sent = await call("sendMessage", { conversationId: null, text: "Czy działasz bez API?" });
  assert(sent.ok === true, "fallback odpowiada bez API/sieci");
  const conv = await call("getConversation", { conversationId: sent.conversationId });
  const msgs = conv.messages ?? conv;
  assert(JSON.stringify(msgs).includes("OFFLINE/LOCAL"), "odpowiedź oznaczona OFFLINE/LOCAL");
});

await check("restart procesu: nowa baza z bajtów SQLite, dane i konfiguracja są", async () => {
  const bytes = sqlite.export();
  const restored = new SQL.Database(bytes);
  db = drizzle(restored, { schema });
  const ideas = await call("ideasList");
  assert(ideas.ideas.some((i: any) => i.title === "Trwały pomysł v31"), "pomysł po restarcie");
  const gs = await call("getGlobalSettings");
  assert(gs.settings.contentContract.feedPrompt === "Prompt trwały. CLAIM ≠ PROOF.", "prompt po restarcie");
  assert(gs.settings.contentContract.enabled === true && gs.settings.contentContract.maxPendingIdeas === 3, "kontrakt po restarcie");
  const convs = await call("listConversations");
  assert(JSON.stringify(convs).includes("Czy działasz bez API?"), "wątek czatu po restarcie");
  const garage = await call("agentNetworkGarage");
  assert(garage.badge === "EXPERIMENTAL" && garage.observability.pendingIdeas >= 1, "garaż widzi dane po restarcie");
});

await check("eksport stanu zawiera pomysły/kontrakt (droga odzysku)", async () => {
  const exp = await call("exportState");
  const raw = JSON.stringify(exp);
  assert(raw.includes("Trwały pomysł v31"), "eksport ma pomysł");
});

console.log(`\npersistence v31 test: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
