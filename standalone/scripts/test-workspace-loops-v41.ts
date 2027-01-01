// Test v41: Workspace Loops — workspace domyślny + tworzenie,
// loopy z prawdziwych danych (pusty stan uczciwy, potem metryki z
// receiptów/contentu), szczegóły loopa, kontekst, skill z zadania
// za Gate 0 + receipt, zadania ręczne, eksport/import, migracja 0016.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const SQL = await initSqlJs();
const sqlite = new SQL.Database();
for (const file of readdirSync(join(import.meta.dir, "..", "drizzle"))
  .filter((f) => f.endsWith(".sql")).sort()) {
  const sql = readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8");
  for (const stmt of sql.split("--> statement-breakpoint"))
    if (stmt.trim()) sqlite.exec(stmt.trim());
}
const db = drizzle(sqlite, { schema });
const ctx: any = {
  db: () => db, viewer: { isOwner: true, id: "owner" }, invalidateQueries() {},
  async executePrivileged() { throw new Error("GATED"); },
  inference: { async complete() { throw new Error("GATED"); } },
  tool: { async generate_media() { throw new Error("GATED"); } },
  blobs: { async put() {}, async getUrl() { return ""; }, async delete() {} },
};
let pass = 0, fail = 0;
async function check(name: string, fn: () => Promise<void>) {
  try { await fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(c: unknown, m: string) { if (!c) throw new Error(m); }
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  assert(def, `brak akcji ${action}`);
  const result = await def.handler(ctx, def.request.parse(args));
  const parsed = def.response.safeParse(result);
  if (!parsed.success) throw new Error(`schema ${action}: ${JSON.stringify(parsed.error.issues).slice(0, 300)}`);
  return parsed.data;
}
console.log(`actions=${Object.keys(Actions).length}`);

await check("workspace: domyślny OSA Workspace + 6 loopów + kontekst seedowane idempotentnie", async () => {
  const a = await call("workspaceList");
  const b = await call("workspaceList");
  assert(a.workspaces.length === 1 && b.workspaces.length === 1, "idempotentny seed");
  assert(a.workspaces[0].name === "OSA Workspace" && a.workspaces[0].isDefault, "domyślny");
  assert(a.workspaces[0].loops === 6 && a.workspaces[0].contextFiles === 4, "6 loopów, 4 pliki kontekstu");
  assert(a.activeWorkspaceId === "osa-workspace", "aktywny domyślny");
});
await check("loops: pusta baza = uczciwy pusty stan/UNKNOWN/GATED, zero fikcyjnych metryk", async () => {
  const r = await call("loopsList", {});
  assert(r.loops.length === 6, "6 loopów");
  const bySlug = Object.fromEntries(r.loops.map((l: any) => [l.slug, l]));
  assert(bySlug["receipti-anchor"].status === "UNKNOWN" && bySlug["receipti-anchor"].series.length === 0, "receipti UNKNOWN+pusto");
  assert(bySlug["docker-sandbox"].status === "GATED", "docker GATED bez PAT");
  assert(bySlug["sprzedaz-voice-gate"].status === "GATED", "sprzedaż GATED (brak tabeli)");
  assert(r.loops.every((l: any) => l.source && l.statusReason), "źródło+powód per loop");
});
await check("loops: prawdziwe dane — content + receipt zmieniają metryki/status/zadania", async () => {
  await call("contentCreate", { title: "Rolka v41", hook: "Loopy", gateApproved: true });
  const r = await call("loopsList", {});
  const content = r.loops.find((l: any) => l.slug === "content-workflow");
  assert(content.status === "WORKING" && content.metricValue === 1 && content.series.length === 14, "content WORKING, seria 14d");
  assert(content.taskCounts.open === 1 && content.lastRunAt, "zadanie pochodne + last run");
  const receipts = r.loops.find((l: any) => l.slug === "receipti-anchor");
  assert(receipts.metricValue === 0 || receipts.status === "WORKING", "receipti spójne z bazą");
});
let newWsId = "";
await check("workspaceCreate: Gate 0 + receipt, nowy workspace aktywny, szablony Loops/Context", async () => {
  const r = await call("workspaceCreate", {
    name: "Test Workspace", description: "v41", includeLoops: true, includeContext: true, gateApproved: true,
  });
  newWsId = r.workspace.id;
  assert(r.receipt.id > 0 && r.receipt.receiptHash.length === 64, "receipt Ed25519 w łańcuchu");
  assert(r.state.activeWorkspaceId === newWsId, "aktywny nowy");
  const loops = await call("loopsList", { workspaceId: newWsId });
  assert(loops.loops.length === 6, "loopy w nowym workspace");
  const back = await call("workspaceSelect", { workspaceId: "osa-workspace" });
  assert(back.activeWorkspaceId === "osa-workspace", "powrót do domyślnego");
});
await check("loopDetail: skill .md, aktywność, delta; contextList: product.md i kontrakt", async () => {
  const loops = await call("loopsList", {});
  const loop = loops.loops.find((l: any) => l.slug === "content-workflow");
  const d = await call("loopDetail", { loopId: loop.id });
  assert(d.skillMd.includes("CLAIM ≠ PROOF") && d.skillFileName.endsWith(".skill.md"), "skill .md loopa");
  assert(d.activity.length >= 1 && typeof d.loop.delta7 === "number", "aktywność + delta");
  const c = await call("contextList", {});
  const names = c.files.map((f: any) => f.name);
  assert(names.includes("product.md") && names.includes("OSA-CONTENT-CONTRACT-001.md"), "product.md + kontrakt");
  assert(c.files.every((f: any) => f.content.length > 50 && f.source), "treść+źródło");
});
await check("zadania ręczne + skillFromTask: Gate 0 + receipt, draft nieaktywny", async () => {
  const loops = await call("loopsList", {});
  const loop = loops.loops.find((l: any) => l.slug === "hub-testowy");
  const t = await call("loopTaskCreate", { loopId: loop.id, title: "Przeklikaj v41 na S22", gateApproved: true });
  assert(t.receipt.id > 0 && t.task.status === "open", "zadanie + receipt");
  const done = await call("loopTaskUpdate", { taskId: t.task.id, status: "done", gateApproved: true });
  assert(done.task.status === "done" && done.receipt.id > t.receipt.id, "done + receipt");
  const s = await call("skillFromTask", {
    loopId: loop.id, taskTitle: "Przeklikaj v41 na S22", taskRef: t.task.id, gateApproved: true,
  });
  assert(s.skill.status === "draft" && s.skill.contentMd.includes("DRAFT"), "draft nieaktywny");
  assert(s.receipt.id > 0, "receipt skillu");
  const after = await call("loopsList", {});
  assert(after.loopSkills.length === 1, "draft widoczny w loopsList");
});
await check("contextUpsert: zapis za Gate 0 + receipt, sekret BLOCKED", async () => {
  const r = await call("contextUpsert", {
    name: "notatki-v41.md", content: "# Notatki\nWorkspace Loops działa lokalnie.", gateApproved: true,
  });
  assert(r.receipt.id > 0, "receipt kontekstu");
  let blocked = false;
  try {
    await call("contextUpsert", { name: "x.md", content: "token ghp_1234567890abcdef", gateApproved: true });
  } catch { blocked = true; }
  assert(blocked, "sekret w kontekście BLOCKED");
});
await check("eksport/import workspace: osa-workspace-loops.v1 bez sekretów, import pomija istniejące", async () => {
  const exp = await call("workspaceExport");
  assert(exp.exportJson.includes("osa-workspace-loops.v1"), "format eksportu");
  assert(!/dckr_pat_|ghp_|PRIVATE KEY/.test(exp.exportJson), "zero sekretów w eksporcie");
  const imp = await call("workspaceImport", { json: exp.exportJson, gateApproved: true });
  assert(imp.inserted === 0 && imp.skipped > 0 && imp.receipt.id > 0, "import idempotentny + receipt");
  const state = await call("exportState");
  assert(state.json.includes("workspaceLoops"), "globalny eksport zawiera workspaceLoops");
});
await check("mutacje bez właściciela GATED", async () => {
  const guestCtx = { ...ctx, viewer: { isOwner: false, id: "guest" } };
  const def = (Actions as Record<string, any>).workspaceCreate;
  let gated = false;
  try {
    await def.handler(guestCtx, def.request.parse({ name: "X", gateApproved: true }));
  } catch { gated = true; }
  assert(gated, "gość nie tworzy workspace");
});
console.log(`\ntest-workspace-loops-v41: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
