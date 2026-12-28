// Test Skill Engine (OSA-SKILL-ENGINE-001 Faza 1): katalog S01–S25,
// manifest OK/uszkodzony, import nieaktywny+bez uprawnień, aktywacja
// podzbiór, eksport bez sekretów, nieaktywny/bez executora odrzucony,
// samo-autoryzacja odrzucona, limity kosztu/prób, STOP blokuje,
// receipt↔artefakt hash, izolacja projektów, rzeczywiste S20/S18
// (+S19/S15), rollback, export/import stanu.
// Uruchom: bun scripts/test-skill-engine.ts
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
  async executePrivileged() {
    throw new Error("GATED");
  },
  inference: { async complete() { throw new Error("GATED"); } },
  tool: { async generate_media() { throw new Error("GATED"); } },
  blobs: {
    async put() {},
    async getUrl() { return ""; },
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
  assert(parsed.success, `response schema mismatch ${action}: ${JSON.stringify(parsed.error?.issues)}`);
  return parsed.data;
}
async function expectThrow(name: string, fn: () => Promise<unknown>, needle?: string) {
  let msg = "";
  try {
    await fn();
  } catch (e) {
    msg = e instanceof Error ? e.message : String(e);
  }
  assert(msg, `${name}: miało rzucić, nie rzuciło`);
  if (needle) assert(msg.includes(needle), `${name}: błąd bez „${needle}”: ${msg.slice(0, 200)}`);
  return msg;
}
const run = (skillId: string, input: unknown, extra: Record<string, unknown> = {}) =>
  call("skRunSkill", {
    skillId,
    inputJson: JSON.stringify(input),
    projectId: "projekt-a",
    executorId: "osman",
    verifierId: "osa-reviewer",
    gateApproved: true,
    ...extra,
  });

// Faza 2: S05/S13/S18/S21/S20 rzeczywiste wykonanie + blokady.
await check("S05 queue: zadanie w kolejce Code + receipt, dedup", async () => {
  const r = await run("S05", { task: "Napraw webhook retry", mode: "queue", repo: "HazEOskA/osa-proof" });
  assert(r.execution.status === "succeeded" && r.execution.receiptHash?.length === 64, "S05 receipt");
  const out = JSON.parse(r.execution.outputJson);
  assert(out.kind === "codespace-queue" && out.taskId > 0 && out.status === "queued", JSON.stringify(out));
  const tasks = await call("listCodeTasks");
  assert(tasks.tasks.some((t: any) => t.id === out.taskId), "zadanie w kolejce Code");
  const r2 = await run("S05", { task: "Napraw webhook retry", mode: "queue", repo: "HazEOskA/osa-proof" });
  assert(JSON.parse(r2.execution.outputJson).deduplicated === true, "dedup kolejki");
});
await check("S05 worker niedostępny/niepodpięty = BLOCKED uczciwie, failed bez receiptu", async () => {
  const r = await run("S05", { task: "build", mode: "worker", workerUrl: "http://127.0.0.1:1" });
  assert(r.execution.status === "failed" && r.execution.receiptHash === null, "failed bez receiptu");
  assert(String(r.execution.error).includes("BLOCKED"), r.execution.error);
  const r2 = await run("S05", { task: "build", mode: "worker" });
  assert(String(r2.execution.error).includes("niepodpięty"), r2.execution.error);
});
await check("S13 rada: konsensus, sprzeczności, dissent, krytyka + receipt", async () => {
  const r = await run("S13", { question: "Wdrażać?", positions: [
    { agent: "a", stance: "za", text: "Za: 14 testów PASS i hash zgodny.", confidence: 0.9 },
    { agent: "b", stance: "za", text: "Za: regresja 9/9, budżet 0." },
    { agent: "c", stance: "przeciw", text: "Przeciw: 1 bloker runtime S22." },
  ]});
  const out = JSON.parse(r.execution.outputJson);
  assert(out.consensus === "za" && out.dissent.includes("c"), JSON.stringify(out.consensus));
  assert(out.contradictions.length === 2 && out.critique.length === 3, "sprzeczności/krytyka");
  assert(r.execution.receiptHash?.length === 64, "receipt rady");
});
await check("S13 bez stanowisk = GATED/BLOCKED, nie symulacja", async () => {
  const r = await run("S13", { question: "Wdrażać?", positions: [{ agent: "a", stance: "za", text: "sam" }] });
  assert(r.execution.status === "failed" && String(r.execution.error).includes("GATED"), r.execution.error);
});
await check("S18 loop: modele rotują, checkpointy, budżet stop, kryteria", async () => {
  const r = await run("S18", { text: "TODO popraw ten tekst", iterations: 3, models: ["m1", "m2"], budgetCents: 100, costPerIterationCents: 10, criteria: { minLength: 10 } });
  const out = JSON.parse(r.execution.outputJson);
  assert(out.iterations[0].model === "m1" && out.checkpoints.length >= 1, "modele/checkpointy");
  assert(out.spentCents > 0 && out.finalText.endsWith("."), "budżet/final");
  const r2 = await run("S18", { text: "tekst do pętli budżetowej", iterations: 5, budgetCents: 10, costPerIterationCents: 10 });
  const out2 = JSON.parse(r2.execution.outputJson);
  assert(out2.stopped === true && out2.spentCents === 10, `budget stop ${out2.spentCents}`);
});
await check("S21 forge: propozycja nieaktywna w rejestrze, RUN zablokowany, duplikat odrzucony", async () => {
  const r = await run("S21", { task: "Codzienny raport receiptów do pliku", name: "Raport receiptów", skillId: "raport-receiptow" });
  const out = JSON.parse(r.execution.outputJson);
  assert(out.active === false && out.manifest.skill_id === "raport-receiptow" && out.tests.every((t: any) => t.ok), "forge propozycja");
  const s = await call("skGetState");
  const forged = s.skills.find((x: any) => x.id === "raport-receiptow");
  assert(forged && forged.active === false && forged.executor === null && forged.grantedPermissions.length === 0, "nieaktywny bez granted");
  await expectThrow("RUN forged", () => run("raport-receiptow", { text: "x" }), "brak prawdziwego executora");
  const dup = await run("S21", { task: "Codzienny raport receiptów do pliku", skillId: "raport-receiptow" });
  assert(dup.execution.status === "failed" && String(dup.execution.error).includes("już istnieje"), dup.execution.error);
});
await check("S20 dokumenty: ekstrakcja, indeks projektu, PDF bez tekstu BLOCKED", async () => {
  const r = await run("S20", { documents: [
    { name: "umowa.md", kind: "text", text: "# Umowa\nStatus: aktywna\nTermin: 2026-12-24\n| pozycja | kwota |\n| hosting | 100 |" },
    { name: "notatka.txt", kind: "text", text: "Kontakt: osa@example.com. Status: robocza." },
  ]});
  const out = JSON.parse(r.execution.outputJson);
  assert(out.documentCount === 2 && out.indexedTerms > 3, "indeks");
  assert(out.documents[0].keyValues.some((kv: any) => kv.key === "Status"), "klucz:wartość");
  assert(out.projectIndex["status"]?.length === 2, "indeks terminu status w 2 dokumentach");
  const bad = await run("S20", { documents: [{ name: "skan.pdf", kind: "pdf", text: "" }] });
  assert(bad.execution.status === "failed" && String(bad.execution.error).includes("OCR"), bad.execution.error);
});
await check("Faza 2 katalog: 5 priorytetowych WORKING v2.0.0 aktywne", async () => {
  const s = await call("skGetState");
  for (const code of ["S05", "S13", "S18", "S20", "S21"]) {
    const sk = s.skills.find((x: any) => x.code === code);
    assert(sk.status === "WORKING" && sk.active === true && sk.version === "2.0.0" && sk.executor, `${code} ${sk.status} v${sk.version}`);
  }
});
console.log(`\nskill-engine-phase2: ${pass} PASS / ${fail} FAIL`);
if (fail > 0) process.exit(1);
