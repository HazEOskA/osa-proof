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

await check("pusta baza: pomysły 0, kolejka GATED, feed uczciwie pusty, źródła UNKNOWN", async () => {
  const ideas = await call("ideasList");
  assert(ideas.counts.total === 0 && ideas.ideas.length === 0, "ideas puste");
  assert(ideas.queue.status === "GATED" && ideas.queue.candidates.length === 0, "kolejka GATED");
  assert(ideas.queue.detail.includes("nie są wymyślane"), "powód GATED");
  const feed = await call("feedList", { limit: 50 });
  assert(feed.entries.length === 0 && feed.total === 0 && feed.unread === 0, `feed pusty: ${JSON.stringify(feed.entries).slice(0, 200)}`);
  const contracts = feed.sources.find((s: any) => s.id === "contracts");
  const prs = feed.sources.find((s: any) => s.id === "prs");
  assert(contracts?.status === "UNKNOWN", "kontrakty UNKNOWN bez bundle");
  assert(prs?.status === "UNKNOWN", "PR-y UNKNOWN bez cache");
  const badges = await call("ideasFeedBadges");
  assert(badges.newIdeas === 0 && badges.unreadFeed === 0, "badge 0/0");
});

await check("mutacja bez Gate 0 odrzucona schematem", async () => {
  let threw = false;
  try { await call("ideasCreate", { title: "Bez bramki", description: "" }); }
  catch { threw = true; }
  assert(threw, "ideasCreate bez gateApproved ma rzucić");
  threw = false;
  try { await call("ideasUpdate", { id: 1, status: "done" }); }
  catch { threw = true; }
  assert(threw, "ideasUpdate bez gateApproved ma rzucić");
});

let ideaId = 0;
await check("ideasCreate + lista + badge nowych", async () => {
  const r = await call("ideasCreate", {
    title: "Feed jak Muse", description: "Aktualności z prawdziwych zdarzeń",
    gateApproved: true,
  });
  ideaId = r.idea.id;
  assert(ideaId > 0 && r.idea.status === "new" && r.idea.source === "manual", "idea new/manual");
  assert(r.state.counts.new === 1 && r.state.counts.total === 1, "liczniki");
  const badges = await call("ideasFeedBadges");
  assert(badges.newIdeas === 1 && badges.totalIdeas === 1, "badge newIdeas=1");
  assert(badges.unreadFeed >= 1, "feed ma nieprzeczytany wpis pomysłu");
});

await check("statusy za Gate 0: nowy -> w toku -> zrobiony, filtr, edycja", async () => {
  let r = await call("ideasUpdate", { id: ideaId, status: "in_progress", gateApproved: true });
  assert(r.idea.status === "in_progress" && r.state.counts.in_progress === 1, "w toku");
  r = await call("ideasUpdate", {
    id: ideaId, title: "Feed jak Muse (v30)", description: "dowiezione",
    status: "done", gateApproved: true,
  });
  assert(r.idea.status === "done" && r.idea.title.includes("v30"), "zrobiony + edycja");
  const filtered = await call("ideasList", { status: "done" });
  assert(filtered.ideas.length === 1, "filtr done");
  const empty = await call("ideasList", { status: "rejected" });
  assert(empty.ideas.length === 0 && empty.counts.total === 1, "filtr rejected pusty, liczniki pełne");
});

await check("import z pustej kolejki = GATED, zero wymyślonych findings", async () => {
  const r = await call("ideasImportQueue", { gateApproved: true });
  assert(r.status === "GATED" && r.imported === 0, "GATED import");
});

await check("import z prawdziwej kolejki ng_proposals + dedup", async () => {
  await db.insert(schema.ngProposals).values({
    id: "prop-test-1", agentId: "osa-researcher",
    title: "Research: dock jak Muse", intent: "findings Researchera do pomysłów",
    payload: "{}", status: "pending",
  });
  const list = await call("ideasList");
  assert(list.queue.status === "WORKING" && list.queue.candidates.length === 1, "kandydat z kolejki");
  assert(list.queue.candidates[0].alreadyImported === false, "jeszcze niezaimportowany");
  const r = await call("ideasImportQueue", { gateApproved: true });
  assert(r.status === "WORKING" && r.imported === 1 && r.skipped === 0, `import 1: ${r.detail}`);
  const again = await call("ideasImportQueue", { gateApproved: true });
  assert(again.imported === 0 && again.skipped === 1, "dedup sourceRef");
  const imported = r.state.ideas.find((i: any) => i.sourceRef === "ng_proposal:prop-test-1");
  assert(imported && imported.status === "new" && imported.source === "queue:network-gate", "zaimportowany pomysł");
});

let receiptId = 0;
await check("feed: receipt + weryfikacja jako prawdziwe wpisy ze źródłem i czasem", async () => {
  const r = await call("createReceipt", {
    title: "v30 feed test", intent: "dowód wpisu w Aktualnościach",
    payloadText: JSON.stringify({ ok: true }), gateApproved: true, agentName: "Osman",
  });
  receiptId = r.receipt.id;
  await call("verifyReceipt", { id: receiptId });
  const feed = await call("feedList", { limit: 100 });
  const receiptEntry = feed.entries.find((e: any) => e.id === `receipt:${receiptId}`);
  assert(receiptEntry && receiptEntry.category === "receipts" && receiptEntry.receiptId === receiptId, "wpis receiptu");
  assert(receiptEntry.source.includes("receipts") && !Number.isNaN(Date.parse(receiptEntry.at)), "źródło+czas");
  assert(feed.entries.some((e: any) => e.category === "verifications"), "wpis weryfikacji");
  assert(feed.entries.some((e: any) => e.category === "ideas"), "wpis pomysłu");
  const onlyReceipts = await call("feedList", { category: "receipts", limit: 100 });
  assert(onlyReceipts.entries.every((e: any) => e.category === "receipts"), "filtr kategorii");
  const counts = Object.fromEntries(feed.counts.map((c: any) => [c.category, c.count]));
  assert(counts.receipts >= 1 && counts.verifications >= 1 && counts.ideas >= 1, "liczniki kategorii");
});

await check("feed: PR-y z cache GitHub i kontrakty z bundle (tylko prawdziwe dane)", async () => {
  await db.insert(schema.settings).values({
    key: "github_cache",
    value: JSON.stringify({
      ok: true, stale: false, fetchedAt: new Date().toISOString(), error: null,
      pulls: [{
        number: 999, title: "Testowy PR z cache", draft: true,
        url: "https://github.com/HazEOskA/osa-proof/pull/999",
        headRef: "feat/test", headSha: "abc", updatedAt: new Date().toISOString(),
        ciStatus: "success", ciUrl: null,
      }],
      runs: [],
    }),
  }).onConflictDoUpdate({ target: schema.settings.key, set: { value: JSON.stringify({
    ok: true, stale: false, fetchedAt: new Date().toISOString(), error: null,
    pulls: [{
      number: 999, title: "Testowy PR z cache", draft: true,
      url: "https://github.com/HazEOskA/osa-proof/pull/999",
      headRef: "feat/test", headSha: "abc", updatedAt: new Date().toISOString(),
      ciStatus: "success", ciUrl: null,
    }],
    runs: [],
  }) } });
  await db.insert(schema.settings).values({
    key: "contract_registry_bundle",
    value: JSON.stringify({
      receipts: [{
        receipt_id: "rcp_test", task_id: "tsk_test", verification: "PASS",
        human_decision: "APPROVED", cost_usd: 0, finished_at: new Date().toISOString(),
      }],
      evidence: [{
        evidence_id: "evd_test", type: "research", created_by: "agt_osa-researcher",
        created_at: new Date().toISOString(), claims: ["claim testowy"],
      }],
    }),
  }).onConflictDoUpdate({ target: schema.settings.key, set: { value: JSON.stringify({
    receipts: [{
      receipt_id: "rcp_test", task_id: "tsk_test", verification: "PASS",
      human_decision: "APPROVED", cost_usd: 0, finished_at: new Date().toISOString(),
    }],
    evidence: [{
      evidence_id: "evd_test", type: "research", created_by: "agt_osa-researcher",
      created_at: new Date().toISOString(), claims: ["claim testowy"],
    }],
  }) } });
  const feed = await call("feedList", { limit: 100 });
  const pr = feed.entries.find((e: any) => e.id === "pr:999");
  assert(pr && pr.category === "prs" && pr.url?.includes("/pull/999"), "wpis PR z cache");
  assert(feed.entries.some((e: any) => e.category === "contracts"), "wpisy kontraktów");
  const prSource = feed.sources.find((s: any) => s.id === "prs");
  assert(prSource?.status === "WORKING" && prSource.detail.includes("cache"), "źródło PR WORKING z cache");
});

await check("feedMarkRead zeruje nieprzeczytane; nowy pomysł znów podnosi badge", async () => {
  const before = await call("ideasFeedBadges");
  assert(before.unreadFeed > 0, "przed: nieprzeczytane > 0");
  const marked = await call("feedMarkRead");
  assert(marked.unread === 0, "po markRead unread=0");
  const after = await call("ideasFeedBadges");
  assert(after.unreadFeed === 0, "badge feed 0");
  await new Promise((r) => setTimeout(r, 5));
  await call("ideasCreate", { title: "Po przeczytaniu", description: "", gateApproved: true });
  const again = await call("ideasFeedBadges");
  assert(again.unreadFeed >= 1 && again.newIdeas >= 1, "badge rośnie po nowym zdarzeniu");
});

await check("dock: Aktualności (feed) konfigurowalne w ustawieniach", async () => {
  const r = await call("updateSettings", {
    dockItems: ["chat", "spaces", "ideas", "feed", "agent"],
  });
  assert(r.settings.dockItems.includes("feed") && r.settings.dockItems.includes("ideas"), "dock z feed+ideas");
  const gs = await call("updateGlobalSettings", {
    patch: { appearance: { dockItems: ["chat", "ideas", "feed", "tasks", "agent"] } },
  });
  assert(gs.settings.appearance.dockItems.includes("feed"), "globalny dock z feed");
});

await check("eksport/import konfiguracji obejmuje pomysły (dedup, walidacja)", async () => {
  const exp = await call("exportState");
  const parsed = JSON.parse(exp.json);
  assert(parsed.ideasFeed && Array.isArray(parsed.ideasFeed.ideas), "sekcja ideasFeed w eksporcie");
  assert(parsed.ideasFeed.ideas.length >= 3, `pomysły w eksporcie: ${parsed.ideasFeed.ideas.length}`);
  const imp = await call("importState", { json: exp.json, gateApproved: true });
  assert(imp.ok === true && imp.detail.includes("Pomysły ideas:"), `import detail: ${imp.detail.slice(0, 200)}`);
  const list = await call("ideasList");
  assert(list.counts.total === parsed.ideasFeed.ideas.length, "import bez duplikatów");
  let threw = false;
  try {
    await call("importState", {
      json: JSON.stringify({ ...parsed, ideasFeed: { ideas: [{ description: "bez tytułu" }] } }),
      gateApproved: true,
    });
  } catch { threw = true; }
  assert(threw, "zła sekcja ideasFeed odrzucona przed zapisem");
});

await check("ideasDelete za Gate 0 + trwałość bajtów SQLite", async () => {
  const before = await call("ideasList");
  const victim = before.ideas.find((i: any) => i.title === "Po przeczytaniu");
  assert(victim, "pomysł do usunięcia istnieje");
  const r = await call("ideasDelete", { id: victim.id, gateApproved: true });
  assert(r.deleted === true && r.state.counts.total === before.counts.total - 1, "usunięty");
  const bytes = sqlite.export();
  const restored = new SQL.Database(bytes);
  const res = restored.exec("SELECT COUNT(*) FROM ideas");
  assert(Number(res[0].values[0][0]) === r.state.counts.total, "pomysły po restore bajtów");
  const mig = restored.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='ideas'");
  assert(mig[0].values.length === 1, "tabela ideas istnieje");
});

console.log(`\nideas-feed v30 test: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
