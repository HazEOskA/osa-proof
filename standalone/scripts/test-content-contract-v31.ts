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


await check("domyślny kontrakt: ON, limit 3, prompt feedu 1:1, dock jak Muse", async () => {
  const gs = await call("getGlobalSettings");
  const cc = gs.settings.contentContract;
  assert(cc.enabled === true && cc.maxPendingIdeas === 3, "ON + limit 3");
  assert(cc.feedPrompt.startsWith("Feed dla Bartosza Osy, po polsku"), "prompt start");
  assert(cc.feedPrompt.includes("CLAIM ≠ PROOF"), "prompt CLAIM");
  assert(cc.feedPrompt.endsWith("Monetyzacja promocje reflinki darmowe narzedzia itd"), "prompt koniec");
  assert(JSON.stringify(gs.settings.appearance.dockItems) === JSON.stringify(["chat","spaces","ideas","feed","tasks","agent"]), "dock 6: czat/przestrzenie/pomysły/aktualności/zadania/agent (v44)");
});

await check("brak zdarzeń = cisza, zero fikcyjnego contentu", async () => {
  const r = await call("contentContractRun");
  assert(r.contract.status === "WORKING" && r.contract.createdLastRun === 0, "0 utworzonych");
  assert(r.contract.detail.includes("cisza"), "cisza w detail");
  assert(r.state.counts.total === 0, "ideas nadal 0");
});

await check("generator z prawdziwej pracy + limit pending 3, nadmiar czeka, dedup", async () => {
  for (let i = 1; i <= 5; i++) {
    await db.insert(schema.ngProposals).values({
      id: `prop-v31-${i}`, agentId: "osa-researcher",
      title: `Pomysł z pracy ${i}`, intent: `research ${i}`,
      payload: "{}", status: "pending",
    });
  }
  await db.insert(schema.codeTasks).values({
    title: "Zablokowane zadanie", repo: "HazEOskA/osa-proof", model: "osa-auto", status: "blocked",
  });
  const r = await call("contentContractRun");
  assert(r.contract.createdLastRun === 3, `utworzono 3, jest ${r.contract.createdLastRun}`);
  assert(r.contract.pendingIdeas === 3 && r.contract.waitingCandidates === 3, `pending 3 czeka 3: ${JSON.stringify(r.contract)}`);
  assert(r.state.ideas.every((i: any) => i.source.startsWith("content-contract:")), "źródło kontraktu");
  const again = await call("contentContractRun");
  assert(again.contract.createdLastRun === 0 && again.contract.waitingCandidates === 3, "dedup + limit trzyma");
  // Gate 0: status zmienia tylko człowiek; po zwolnieniu miejsca generator dokłada czekające
  const first = r.state.ideas[0];
  await call("ideasUpdate", { id: first.id, status: "done", gateApproved: true });
  const refill = await call("contentContractRun");
  assert(refill.contract.createdLastRun === 1 && refill.contract.pendingIdeas === 3, "dokłada 1 po Gate 0");
});

await check("OFF w ustawieniach globalnych = zero generacji", async () => {
  await call("updateGlobalSettings", { patch: { contentContract: { enabled: false } } });
  const r = await call("contentContractRun");
  assert(r.contract.status === "OFF" && r.contract.createdLastRun === 0, "OFF");
  await call("updateGlobalSettings", { patch: { contentContract: { enabled: true, maxPendingIdeas: 10 } } });
  const on = await call("contentContractRun");
  assert(on.contract.status === "WORKING" && on.contract.pendingIdeas > 3, "ON + większy limit dokłada czekające");
});

await check("edycja promptu feedu zapisana globalnie (przyszłe posty)", async () => {
  await call("updateGlobalSettings", { patch: { contentContract: { feedPrompt: "Feed testowy Osy. CLAIM ≠ PROOF." } } });
  const gs = await call("getGlobalSettings");
  assert(gs.settings.contentContract.feedPrompt === "Feed testowy Osy. CLAIM ≠ PROOF.", "prompt zapisany");
  const st = await call("contentContractStatus");
  assert(st.contract.feedPrompt === "Feed testowy Osy. CLAIM ≠ PROOF.", "status widzi prompt");
  assert(st.contract.contractId === "OSA-CONTENT-CONTRACT-001", "contract id");
});

await check("feed/badges odpalają generator automatycznie (bez crona)", async () => {
  await db.insert(schema.pluginDeliveries).values({
    pluginId: 1, pluginName: "test-plugin", event: "receipt.sealed", ok: 0,
    httpStatus: 500, detail: "boom", durationMs: 10,
  });
  const badges = await call("ideasFeedBadges");
  const ideas = await call("ideasList");
  assert(ideas.ideas.some((i: any) => i.sourceRef?.startsWith("plugin_failed:")), "pomysł z failed plugina po badges");
  assert(badges.newIdeas === ideas.counts.new, "badge = prawdziwe pending");
  const feed = await call("feedList", { limit: 50 });
  assert(feed.entries.some((e: any) => e.category === "plugins"), "aktualność plugin w feedzie");
});

await check("garaż sieci agentów EXPERIMENTAL: kontakty, cele, obserwowalność, zero ONLINE", async () => {
  const g = await call("agentNetworkGarage");
  assert(g.badge === "EXPERIMENTAL", "badge");
  const arek = g.connections.find((c: any) => c.id === "arek-pikselek");
  assert(arek && arek.status === "UNKNOWN" && arek.sharing.includes("GATED"), "Arek UNKNOWN+GATED");
  assert(g.connections.some((c: any) => c.id === "chatgpt-execution-manager"), "ChatGPT EM");
  assert(g.connections.some((c: any) => c.id === "eve-voice-gate"), "Eve");
  assert(g.connections.every((c: any) => c.status !== "ONLINE" && c.source && c.sharing), "zero ONLINE, źródło+sharing");
  assert(g.goals.length >= 1 && g.goals.every((x: any) => x.source && x.progress), "cele ze źródłem");
  assert(g.observability.pendingIdeas >= 0 && Array.isArray(g.observability.recent), "obserwowalność");
});

console.log(`\ncontent-contract v31 test: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
