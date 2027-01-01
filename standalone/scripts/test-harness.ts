// Test v29 Answer Harness + Rich Blocks + Limit UI:
// prawdziwe kroki (zero fabrykowanego CoT), reasoning summary tylko
// od providera, bloki z treści odpowiedzi, symulacja lokalna,
// licznik limitu z bazy i miękka bramka GATED.
// Uruchom: bun scripts/test-harness.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import { buildTrace, classifyIntent, parseRichBlocks, runSimulation, usageStatus } from "../client/src/harness";

let pass = 0, fail = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  try { await fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }

await check("harness trace: intencja/trasa/źródła/czas/koszt UNKNOWN/bramka, źródła kroków", () => {
  const steps = buildTrace({
    prompt: "Zbuduj workflow sprzedaży produktu i symulację",
    agentName: "OSA", connection: "builtin", durationMs: 4200,
    contextCount: 7, thought: null, detailLevel: "full",
  });
  const ids = steps.map((s) => s.id);
  for (const id of ["intent", "route", "context", "tools", "generate", "cost", "gate", "blocks"])
    assert(ids.includes(id), `brak kroku ${id}`);
  assert(steps.find((s) => s.id === "cost")!.status === "unknown", "koszt UNKNOWN, nie wymyślony");
  assert(steps.every((s) => s.source.length > 0), "każdy krok ma źródło");
  assert(!ids.includes("reasoning-summary"), "brak thought = brak reasoning summary (zero CoT)");
});

await check("reasoning summary tylko od providera i oznaczone; detailLevel off/summary", () => {
  const full = buildTrace({ prompt: "cześć", agentName: "OSA", connection: "builtin", durationMs: 100, contextCount: 1, thought: "Krótkie podsumowanie providera", detailLevel: "full" });
  const rs = full.find((s) => s.id === "reasoning-summary")!;
  assert(rs.source.includes("provider") && rs.source.includes("nie pełny CoT"), rs.source);
  assert(buildTrace({ prompt: "x", agentName: "OSA", connection: "b", durationMs: null, contextCount: null, thought: "t", detailLevel: "off" }).length === 0, "off = pusty panel");
  const summary = buildTrace({ prompt: "x", agentName: "OSA", connection: "b", durationMs: null, contextCount: null, thought: null, detailLevel: "summary" });
  assert(summary.length === 4, "summary = 4 kroki");
  assert(classifyIntent("audyt repo i architektury").blocks.includes("repo"), "klasyfikacja bloków");
});

await check("rich blocks: tabela/architektura/repo/scenariusze/symulacja z treści, bez wymyślonych liczb", () => {
  const answer = [
    "| Krok | Status |", "|---|---|", "| Research | DONE |", "| Build | UNKNOWN |",
    "Komponenty: Frontend → Backend → Baza, Worker, Gate",
    "Pliki: client/src/App.tsx oraz server/src/actions.ts",
    "Scenariusz bazowy: wzrost 10% (hipoteza)",
  ].join("\n");
  const blocks = parseRichBlocks("workflow architektura repo przewidywania symulacja produktu", answer);
  const kinds = blocks.map((b) => b.kind);
  for (const k of ["workflow", "architecture", "repo", "scenarios", "simulation"])
    assert(kinds.includes(k as never), `brak bloku ${k}: ${kinds.join(",")}`);
  const wf = blocks.find((b) => b.kind === "workflow") as any;
  assert(wf.rows.length === 2 && wf.source.includes("odpowiedzi"), "tabela z odpowiedzi");
  assert(parseRichBlocks("cześć", "Siema!").length === 0, "brak pasujących bloków = brak atrap");
});

await check("symulacja lokalna: przeliczenie deterministyczne, parametry użytkownika", () => {
  const rows = runSimulation({ pricePln: 100, customers: 10, growthPct: 10, costPln: 500, months: 3 });
  assert(rows[0].revenue === 1000 && rows[0].profit === 500, JSON.stringify(rows[0]));
  assert(rows[1].customers === 11 && rows[2].customers === 12, "wzrost klientów");
  assert(runSimulation({ pricePln: 0, customers: 0, growthPct: 0, costPln: 0, months: 12 }).every((r) => r.revenue === 0), "zero wejścia = zero wyniku, nie fikcja");
});

await check("limit UI: statusy OK/WARNING/LIMIT/UNLIMITED", () => {
  assert(usageStatus(0, 0).status === "UNLIMITED", "bez limitu");
  assert(usageStatus(5, 100).status === "OK" && usageStatus(5, 100).remaining === 95, "OK");
  assert(usageStatus(85, 100).status === "WARNING", "WARNING");
  const lim = usageStatus(100, 100);
  assert(lim.status === "LIMIT" && lim.detail.includes("GATED"), "LIMIT GATED");
});

// Serwer: prawdziwy licznik + bramka w sendMessage
const SQL = await initSqlJs();
const sqlite = new SQL.Database();
for (const file of readdirSync(join(import.meta.dir, "..", "drizzle")).filter((f) => f.endsWith(".sql")).sort()) {
  for (const stmt of readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8").split("--> statement-breakpoint")) {
    if (stmt.trim()) sqlite.exec(stmt);
  }
}
const db = drizzle(sqlite, { schema });
const ctx: any = {
  db: () => db, viewer: { isOwner: true, id: "owner" }, invalidateQueries() {},
  async executePrivileged() { throw new Error("GATED"); },
  inference: { async complete() { throw new Error("GATED"); } },
  tool: { async generate_media() { throw new Error("GATED"); } },
  blobs: { async put() {}, async getUrl() { return ""; }, async delete() {} },
};
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  const result = await def.handler(ctx, def.request.parse(args));
  const parsed = def.response.safeParse(result);
  assert(parsed.success, `schema ${action}`);
  return parsed.data;
}

await check("licznik limitu z bazy + sendMessage blokowany po limicie (GATED, zero płatności)", async () => {
  await call("updateGlobalSettings", { patch: { usage: { limitMessages: 1 }, harness: { detailLevel: "summary" } } });
  const g = await call("getGlobalSettings");
  assert(g.settings.harness.detailLevel === "summary" && g.settings.usage.limitMessages === 1, "globalne harness/limit");
  let u = await call("getUsageLimit");
  assert(u.used === 0 && u.remaining === 1 && u.status === "OK" && u.source.includes("messages"), JSON.stringify(u));
  const now = Date.now();
  sqlite.exec(`INSERT INTO conversations (title, created_at, updated_at) VALUES ('t', ${now}, ${now});`);
  sqlite.exec(`INSERT INTO messages (conversation_id, role, content, created_at) VALUES (1, 'assistant', 'odpowiedź', ${now});`);
  u = await call("getUsageLimit");
  assert(u.used === 1 && u.status === "LIMIT" && u.remaining === 0, JSON.stringify(u));
  let err = "";
  try { await call("sendMessage", { conversationId: 1, text: "jeszcze jedna" }); }
  catch (e) { err = e instanceof Error ? e.message : String(e); }
  assert(err.includes("LIMIT") && err.includes("GATED") && err.includes("zero płatności"), err || "brak blokady");
  await call("updateGlobalSettings", { patch: { usage: { limitMessages: 0 } } });
  u = await call("getUsageLimit");
  assert(u.status === "UNLIMITED", "limit wyłączony globalnie");
});

console.log(`\nharness: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
