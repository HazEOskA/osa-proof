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



// FAZA 4: Composer, Passport, Replay, Genome, Dojo, Marketplace.
await check("katalog kompletny S01–S25 WORKING v4 S22–S25", async () => {
  const s = await call("skGetState");
  assert(s.skills.length === 25 && s.skills.every((x) => x.status === "WORKING" && x.active), "komplet");
  for (const c of ["S22","S23","S24","S25"]) {
    const sk = s.skills.find((x) => x.code === c);
    assert(sk.version === "4.0.0" && sk.executor.startsWith("builtin:"), c);
  }
});

let firstExec;
await check("Composer workflow E2E: kroki, artefakt przekazany, zapis nieaktywny", async () => {
  const r = await call("skComposeWorkflow", {
    name: "Dokument do raportu", projectId: "projekt-a",
    executorId: "osman", verifierId: "osa-reviewer", gateApproved: true,
    maxTotalCostCents: 0, saveAsSkillId: "workflow-dokument-raport",
    steps: [
      { skillId: "S20", inputJson: JSON.stringify({ text: "Faktura 2026-12-24 kwota 100 PLN. Kontakt osa@example.com." }), gateApproved: true },
      { skillId: "S19", inputJson: JSON.stringify({ transcript: "Decyzja: wysyłamy raport. Zadanie: Osa do piątku." }), gateApproved: true },
    ],
  });
  assert(r.status === "succeeded" && r.executions.length === 2, r.status);
  assert(r.executions.every((e) => e.receiptHash?.length === 64), "receipti kroków");
  firstExec = r.executions[0];
  const s = await call("skGetState");
  const wf = s.skills.find((x) => x.id === "workflow-dokument-raport");
  assert(wf && wf.active === false && wf.grantedPermissions.length === 0, "workflow nieaktywny do bramki");
});

await check("Composer: krok bez bramki i limit sumaryczny odrzucone", async () => {
  await expectThrow("bez bramki kroku", () => call("skComposeWorkflow", {
    name: "X", projectId: "projekt-a", executorId: "osman", verifierId: "osa-reviewer", gateApproved: true,
    steps: [{ skillId: "S20", inputJson: JSON.stringify({ text: "abc" }), gateApproved: false }],
  }), "bez bramki człowieka");
  await expectThrow("limit", () => call("skComposeWorkflow", {
    name: "X", projectId: "projekt-a", executorId: "osman", verifierId: "osa-reviewer", gateApproved: true,
    maxTotalCostCents: 0,
    steps: [{ skillId: "S20", inputJson: JSON.stringify({ text: "abc" }), gateApproved: true, estCostCents: 5 }],
  }), "limit sumaryczny");
});

await check("Passport eksport/import: integralność, bez sekretów, import nieaktywny", async () => {
  const exp = await call("skPassportExport", { agentName: "Osman" });
  assert(exp.integrityHash.length === 64 && !/apiKey|api[_-]?key|password/i.test(exp.packageJson), "bez sekretów");
  const pkg = JSON.parse(exp.packageJson);
  assert(pkg.format === "osa-skill-passport" && pkg.verifiedExecutions.length >= 2, "historia");
  const imp = await call("skPassportImport", { packageJson: exp.packageJson, gateApproved: true });
  assert(imp.reportedExecutions >= 2, "raport historii");
  const tampered = exp.packageJson.replace("Osman", "Haker");
  await expectThrow("podmieniony", () => call("skPassportImport", { packageJson: tampered, gateApproved: true }), "integrity");
});

await check("Replay vs re-execute: replay bez nowego wykonania, reexecute z nowym", async () => {
  const before = (await call("skGetState")).executions.length;
  const rep = await call("skReplayExecution", { executionId: firstExec.id, mode: "replay" });
  assert(rep.mode === "replay" && rep.newExecution === null && rep.artifactHashValid === true, "replay");
  assert((await call("skGetState")).executions.length === before, "replay nie tworzy wykonania");
  const re = await call("skReplayExecution", { executionId: firstExec.id, mode: "reexecute", gateApproved: true });
  assert(re.mode === "reexecute" && re.newExecution.id !== firstExec.id && re.newExecution.status === "succeeded", "reexecute");
  await expectThrow("reexecute bez bramki", () =>
    call("skReplayExecution", { executionId: firstExec.id, mode: "reexecute" }), "bramki");
});

await check("Genome: dziedziczenie limitów, eskalacja BLOCKED", async () => {
  const g = await call("skGenomeCompose", {
    name: "Dok+Spotkanie", skillId: "genome-dok-spotkanie",
    componentSkillIds: ["S20", "S19"], gateApproved: true,
  });
  assert(g.skill.active === false && g.skill.grantedPermissions.length === 0, "nieaktywny");
  assert(JSON.parse(g.inherited).approvalPolicy === "human_gate", "dziedziczenie");
  await expectThrow("eskalacja", () => call("skGenomeCompose", {
    name: "Zły", skillId: "genome-zly", componentSkillIds: ["S20", "S19"],
    requestedPermissions: ["network", "spend"], gateApproved: true,
  }), "BLOCKED: eskalacja");
  const s24 = await run("S24", { components: [
    { code: "S20", permissions: ["read:project"] }, { code: "S19", permissions: ["read:project"] },
  ], requestedPermissions: ["publish"] });
  assert(s24.execution.status === "failed" && String(s24.execution.error).includes("eskalacja"), "S24 executor BLOCKED");
});

await check("Dojo benchmark: zadania, scoring, ranking, receipti", async () => {
  const r = await call("skDojoBenchmark", {
    projectId: "projekt-a", executorId: "osman", verifierId: "osa-reviewer", gateApproved: true,
    tasks: [
      { skillId: "S20", inputJson: JSON.stringify({ text: "Kontakt osa@example.com kwota 50 PLN." }), expectedIncludes: "osa@example.com", agentLabel: "osman" },
      { skillId: "S19", inputJson: JSON.stringify({ transcript: "Decyzja: startujemy." }), expectedIncludes: "BRAK-TEGO", agentLabel: "osman" },
    ],
  });
  assert(r.results.length === 2 && r.results[0].passed && !r.results[1].passed, "scoring");
  assert(r.passRate === 0.5 && r.ranking.length === 2, "ranking");
  assert(r.results.every((x) => x.receiptId), "receipti dojo");
});

await check("Marketplace lokalny: eksport katalogu bez sekretów/granted", async () => {
  const m = await call("skMarketplaceExport");
  assert(m.count >= 25 && !m.packageJson.includes("grantedPermissions"), "katalog");
  assert(!/apiKey|password/i.test(m.packageJson), "bez sekretów");
});

await check("executory S22–S25 RUN z receiptem", async () => {
  const cases: [string, unknown][] = [
    ["S22", { agentName: "Osman", skills: [{ code: "S20", version: "2.0.0" }] }],
    ["S23", { executionId: firstExec.id, mode: "replay" }],
    ["S25", { results: [{ agent: "osman", skill: "S20", score: 100, passed: true }] }],
  ];
  for (const [code, input] of cases) {
    const r = await run(code, input);
    assert(r.execution.status === "succeeded" && r.execution.receiptHash?.length === 64, code);
  }
});

console.log(`\nskill-engine-phase4: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
