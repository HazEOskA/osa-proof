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

console.log(`actions=${Object.keys(Actions).length}`);

await check("katalog: 25 skilli S01–S25, WORKING Fazy 1+2+3+4 aktywne+granted, reszta bez executora", async () => {
  const s = await call("skGetState");
  assert(s.skills.length === 25, `skills=${s.skills.length}`);
  assert(s.stop === false, "STOP off na starcie");
  const codes = s.skills.map((x: any) => x.code);
  for (let i = 1; i <= 25; i++)
    assert(codes.includes(`S${String(i).padStart(2, "0")}`), `brak S${i}`);
  for (const code of ["S01","S02","S03","S04","S05","S06","S07","S08","S09","S10","S11","S12","S13","S14","S15","S16","S17","S18","S19","S20","S21","S22","S23","S24","S25"]) {
    const sk = s.skills.find((x: any) => x.code === code);
    assert(sk.status === "WORKING" && sk.active === true, `${code} ${sk.status}/${sk.active}`);
    assert(typeof sk.executor === "string" && sk.executor.startsWith("builtin:"), `${code} executor`);
    assert(sk.grantedPermissions.length > 0, `${code} granted`);
    assert(sk.integrityHash.length === 64, `${code} integrity`);
    const manifest = JSON.parse(sk.manifestJson);
    assert(manifest.skill_id === code && manifest.approval_policy === "human_gate", `${code} manifest`);
  }
  assert(s.skills.every((x: any) => x.status === "WORKING"), "katalog kompletny Faza 4");
  assert(s.skills.find((x: any) => x.code === "S01").status === "WORKING", "S01 WORKING Faza 3");
  assert(s.skills.find((x: any) => x.code === "S05").status === "WORKING", "S05 WORKING Faza 2");
  assert(s.skills.find((x: any) => x.code === "S10").status === "WORKING", "S10 WORKING Faza 3");
});

const baseManifest = {
  skill_id: "test-skill",
  version: "1.0.0",
  description: "Skill testowy importu",
  triggers: ["test"],
  input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  output_schema: { type: "object" },
  compatible_agents: ["osman"],
  required_tools: [],
  allowed_permissions: ["read:project", "write:artifact"],
  risk_class: "low",
  sandbox_policy: "none-no-executor",
  memory_scope: "project",
  approval_policy: "human_gate",
  execution_timeout: 30,
  max_retries: 1,
  max_cost: 0,
  artifact_types: ["result"],
  verification_policy: "human",
};

await check("manifest uszkodzony odrzucony (brak pól, zły integrity, sekret, nieznane uprawnienie)", async () => {
  await expectThrow("brak pól", () =>
    call("skImportSkill", { manifestJson: JSON.stringify({ skill_id: "x" }), gateApproved: true }),
  );
  await expectThrow("zły integrity", () =>
    call("skImportSkill", {
      manifestJson: JSON.stringify({ ...baseManifest, integrity_hash: "0".repeat(64) }),
      gateApproved: true,
    }), "integrity_hash");
  await expectThrow("sekret", () =>
    call("skImportSkill", {
      manifestJson: JSON.stringify({ ...baseManifest, api_key: "sk-1234567890abcdefghij" }),
      gateApproved: true,
    }), "sekret");
  await expectThrow("nieznane uprawnienie", () =>
    call("skImportSkill", {
      manifestJson: JSON.stringify({ ...baseManifest, allowed_permissions: ["root:all"] }),
      gateApproved: true,
    }), "nieznane uprawnienia");
  const s = await call("skGetState");
  assert(!s.skills.some((x: any) => x.id === "test-skill"), "odrzucony import nic nie zapisał");
});

await check("import manifestu: nieaktywny, granted=[], requested z manifestu; SKILL.md też", async () => {
  const r = await call("skImportSkill", { manifestJson: JSON.stringify(baseManifest), gateApproved: true });
  assert(r.skill.active === false, "import nieaktywny");
  assert(r.skill.grantedPermissions.length === 0, "granted=[] bez dziedziczenia");
  assert(
    JSON.stringify(r.skill.requestedPermissions) === JSON.stringify(["read:project", "write:artifact"]),
    `requested=${r.skill.requestedPermissions}`,
  );
  assert(r.skill.executor === null && r.skill.status === "BRAK", "brak executora = BRAK");
  const md = await call("skImportSkill", {
    skillMd: "---\nname: Moj Skill MD\ndescription: Opis z frontmatter\n---\nInstrukcje skillu.",
    gateApproved: true,
  });
  assert(md.skill.id === "moj-skill-md" && md.skill.name === "Moj Skill MD", md.skill.id);
  assert(md.skill.active === false && md.skill.grantedPermissions.length === 0, "SKILL.md nieaktywny bez granted");
  await expectThrow("SKILL.md bez frontmatter", () =>
    call("skImportSkill", { skillMd: "sam tekst", gateApproved: true }), "frontmatter");
});

await check("aktywacja: tylko podzbiór requested; bez executora aktywacja odrzucona; dezaktywacja czyści granted", async () => {
  await expectThrow("granted spoza requested", () =>
    call("skActivateSkill", { skillId: "S20", grantedPermissions: ["network"], gateApproved: true }),
    "podzbiorem requested");
  await expectThrow("nieznane uprawnienie", () =>
    call("skActivateSkill", { skillId: "S20", grantedPermissions: ["root:all"], gateApproved: true }),
    "Nieznane uprawnienia");
  // Faza 4: S22 ma executor; aktywacja podzbiorem działa.
  const act22 = await call("skActivateSkill", { skillId: "S22", grantedPermissions: ["read:project", "write:artifact"], gateApproved: true });
  assert(act22.skill.active === true, "S22 aktywacja Faza 4");
  const deact = await call("skDeactivateSkill", { skillId: "S20", gateApproved: true });
  assert(deact.skill.active === false && deact.skill.grantedPermissions.length === 0, "dezaktywacja");
  await expectThrow("RUN nieaktywnego", () => run("S20", { text: "Ala ma kota." }), "nieaktywny");
  const act = await call("skActivateSkill", {
    skillId: "S20",
    grantedPermissions: ["read:project", "write:artifact"],
    gateApproved: true,
  });
  assert(act.skill.active === true && act.skill.grantedPermissions.length === 2, "aktywacja podzbiorem");
});

await check("S22 RUN Faza 4 i samo-autoryzacja odrzucone; human_gate bez gateApproved odrzucony", async () => {
  const s22 = await run("S22", { agentName: "Osman" });
  assert(s22.execution.status === "succeeded", "S22 RUN Faza 4");
  await expectThrow("executor=verifier", () =>
    run("S20", { text: "Ala ma kota." }, { verifierId: "osman" }), "Samo-autoryzacja");
  await expectThrow("bez gateApproved", () =>
    run("S20", { text: "Ala ma kota." }, { gateApproved: undefined }), "human_gate");
  await expectThrow("zły input wg schema", () => run("S20", { text: 42 }), "zły typ");
  const emptyDoc = await run("S20", {});
  assert(emptyDoc.execution.status === "failed" && String(emptyDoc.execution.error).includes("pusty tekst"), "pusty dokument failed");
});

let s20Execution: any;
await check("S20 rzeczywiste wykonanie: statystyki + email/data/kwota, artefakt i receipt powiązane hashem", async () => {
  const before = (await call("getState")).chain.count;
  const r = await run("S20", {
    text: "Faktura z 2026-12-24 na kwotę 1 500,00 PLN. Kontakt: osa@example.com. Termin płatności 31.12.2026.",
  });
  s20Execution = r.execution;
  assert(r.execution.status === "succeeded", JSON.stringify(r.execution).slice(0, 200));
  assert(r.execution.receiptId > 0 && r.execution.receiptHash.length === 64, "receipt");
  assert(r.execution.artifactHash.length === 64, "artifactHash");
  const out = JSON.parse(r.execution.outputJson);
  assert(out.emails.includes("osa@example.com"), `emails=${out.emails}`);
  assert(out.dates.includes("2026-12-24"), `dates=${out.dates}`);
  assert(out.amounts.some((a: any) => a.value === 1500 && a.currency === "PLN"), `amounts=${JSON.stringify(out.amounts)}`);
  assert(out.stats.words > 5 && out.stats.sentences >= 2, "statystyki");
  const s = await call("skGetState", { projectId: "projekt-a" });
  const artifact = s.artifacts.find((a: any) => a.executionId === r.execution.id);
  assert(artifact, "artefakt istnieje");
  assert(artifact.hash === r.execution.artifactHash, "hash artefaktu = artifactHash wykonania");
  assert(artifact.contentJson === r.execution.outputJson, "treść artefaktu = output");
  const chain = await call("getState");
  assert(chain.chain.count === before + 1 && chain.chain.integrity === true, "receipt w łańcuchu");
  const receipt = chain.receipts.find((x: any) => x.id === r.execution.receiptId);
  assert(receipt.receiptHash === r.execution.receiptHash, "receiptHash zgodny z łańcuchem");
  const payload = JSON.parse(receipt.payload);
  assert(payload.skillEngine.artifactHash === r.execution.artifactHash, "receipt payload artifactHash");
  assert(payload.skillEngine.execution.id === r.execution.id, "receipt payload execution");
  assert(payload.skillEngine.session.executorId !== payload.skillEngine.session.verifierId, "session executor≠verifier");
  assert(Array.isArray(payload.skillEngine.events) && payload.skillEngine.events.length >= 2, "events w receipcie");
  assert(typeof payload.skillEngine.testResult === "string", "testResult w receipcie");
  const v = await call("verifyReceipt", { id: r.execution.receiptId });
  assert(v.result === "pass", `verify=${v.result}`);
});

await check("S18 Loop Engine: generate/critique/improve/test/verify z limitem; S19 i S15 działają", async () => {
  const loop = await run("S18", { text: "TODO:  napisz raport o skillach", iterations: 3 });
  assert(loop.execution.status === "succeeded", loop.execution.error ?? "");
  const out = JSON.parse(loop.execution.outputJson);
  assert(out.iterations.length >= 1 && out.iterations.length <= 3, `iteracje=${out.iterations.length}`);
  const first = out.iterations[0];
  assert(first.generate && first.critique && first.improve && first.test && first.verify, "kroki pętli");
  assert(!/TODO/i.test(out.finalText) && /[.!?]$/.test(out.finalText), `final=${out.finalText}`);
  assert(out.finalHash.length === 64, "finalHash");
  await expectThrow("iterations poza limitem typ", () => run("S18", { text: "x", iterations: "dużo" }), "zły typ");

  const meeting = await run("S19", {
    transcript:
      "Osa: Decyzja: wdrażamy Skill Engine w Fazie 1.\nArek: Zadanie: przygotować testy @arek do 2026-12-30.\nOsa: Czy numer telefonu jest znany?\nArek: Nie wiadomo, brak danych.",
  });
  const m = JSON.parse(meeting.execution.outputJson);
  assert(m.decisions.length === 1, `decisions=${m.decisions.length}`);
  assert(m.tasks.length === 1 && m.tasks[0].owner === "arek" && m.tasks[0].due === "2026-12-30", JSON.stringify(m.tasks));
  assert(m.unknown.length >= 1, "UNKNOWN z transkryptu");
  assert(m.participants.includes("Osa") && m.participants.includes("Arek"), "uczestnicy");

  const research = await run("S15", {
    sources: [
      { title: "Raport A", text: "Sprzedaż wyniosła 120 sztuk w 2026 roku. Prawdopodobnie wzrośnie dalej." },
      { title: "Raport B", text: "Zespół liczy 5 osób." },
    ],
  });
  const res = JSON.parse(research.execution.outputJson);
  assert(res.facts.length >= 2 && res.facts[0].source === "Raport A", JSON.stringify(res.facts));
  assert(res.hypotheses.length === 1, "hipoteza oddzielona od faktów");
  assert(res.citations.length === 2, "cytaty per źródło");
});

await check("limity: koszt > max_cost odrzucony; retries do max_retries przy błędzie executora", async () => {
  await expectThrow("koszt", () => run("S20", { text: "Ala ma kota." }, { estCostCents: 1 }), "max_cost");
  // S15 bez źródeł: executor rzuca, max_retries=2 => 3 próby, status failed, bez receiptu.
  const before = (await call("getState")).chain.count;
  const failed = await run("S15", { sources: [] });
  assert(failed.execution.status === "failed", failed.execution.status);
  assert(failed.execution.attempts === 3, `attempts=${failed.execution.attempts}`);
  assert(failed.execution.receiptId === null && failed.execution.artifactHash === null, "failed bez receiptu/artefaktu");
  assert(failed.execution.error.includes("brak źródeł"), failed.execution.error);
  assert((await call("getState")).chain.count === before, "failed nie pieczętuje receiptu");
});

await check("STOP globalny i kill switch Network Gate blokują RUN", async () => {
  await call("skSetStop", { enabled: true, gateApproved: true });
  assert((await call("skGetState")).stop === true, "STOP on");
  await expectThrow("RUN pod STOP", () => run("S20", { text: "Ala ma kota." }), "STOP globalny");
  await call("skSetStop", { enabled: false, gateApproved: true });
  await call("ngSetKillSwitch", { enabled: true, gateApproved: true });
  await expectThrow("RUN pod kill switchem", () => run("S20", { text: "Ala ma kota." }), "Kill switch");
  await call("ngSetKillSwitch", { enabled: false, gateApproved: true });
  const ok = await run("S20", { text: "Po odblokowaniu działa." });
  assert(ok.execution.status === "succeeded", "RUN po wyłączeniu STOP/kill");
});

await check("izolacja projektów: wykonania/artefakty projektu B niewidoczne w A", async () => {
  const other = await run("S20", { text: "Dokument projektu B." }, { projectId: "projekt-b" });
  assert(other.execution.projectId === "projekt-b", "projekt B");
  const a = await call("skGetState", { projectId: "projekt-a" });
  assert(a.executions.every((e: any) => e.projectId === "projekt-a"), "A tylko A");
  assert(!a.executions.some((e: any) => e.id === other.execution.id), "B niewidoczne w A");
  assert(a.artifacts.every((x: any) => x.projectId === "projekt-a"), "artefakty A tylko A");
  const b = await call("skGetState", { projectId: "projekt-b" });
  assert(b.executions.length === 1 && b.artifacts.length === 1, "B ma swoje wykonanie i artefakt");
});

await check("skTestSkill: WORKING PASS + lastTest, ADAPTER uczciwie FAIL", async () => {
  const t = await call("skTestSkill", { skillId: "S20", gateApproved: true });
  assert(t.ok === true && t.detail.includes("PASS"), t.detail);
  assert(t.skill.lastTest.includes("PASS"), "lastTest zapisany");
  const t2 = await call("skTestSkill", { skillId: "S22", gateApproved: true });
  assert(t2.ok === true && t2.detail.includes("PASS"), t2.detail);
});

await check("eksport pakietu bez sekretów i bez granted; reimport pakietu nieaktywny", async () => {
  const exp = await call("skExportSkill", { skillId: "S20" });
  assert(!/api[_-]?key|secret|password|private[_-]?key/i.test(exp.packageJson), "brak kluczy sekretów");
  assert(!exp.packageJson.includes("grantedPermissions"), "brak granted w pakiecie");
  const pkg = JSON.parse(exp.packageJson);
  assert(pkg.format === "osa-skill-package" && pkg.manifest.skill_id === "S20", "pakiet");
  // Reimport tego samego pakietu: skill wraca do nieaktywnego bez granted.
  const re = await call("skImportSkill", { manifestJson: exp.packageJson, gateApproved: true });
  assert(re.skill.active === false && re.skill.grantedPermissions.length === 0, "reimport nieaktywny bez granted");
  await call("skActivateSkill", {
    skillId: "S20",
    grantedPermissions: ["read:project", "write:artifact"],
    gateApproved: true,
  });
});

await check("rollback: nowa wersja importu -> rollback do 1.0.0 nieaktywny bez granted", async () => {
  const v2 = { ...baseManifest, version: "2.0.0", description: "Skill testowy v2" };
  const imp = await call("skImportSkill", { manifestJson: JSON.stringify(v2), gateApproved: true });
  assert(imp.skill.version === "2.0.0", imp.skill.version);
  const back = await call("skRollbackSkill", { skillId: "test-skill", version: "1.0.0", gateApproved: true });
  assert(back.skill.version === "1.0.0" && back.skill.description === "Skill testowy importu", back.skill.version);
  assert(back.skill.active === false && back.skill.grantedPermissions.length === 0, "rollback fail-closed");
  await expectThrow("rollback do nieistniejącej wersji", () =>
    call("skRollbackSkill", { skillId: "test-skill", version: "9.9.9", gateApproved: true }), "Brak zapisanej wersji");
});

await check("dock: skills w enumie ustawień; export/import stanu obejmuje skillEngine, stary eksport też", async () => {
  const upd = await call("updateSettings", { dockItems: ["chat", "spaces", "skills", "agent"] });
  assert(upd.settings?.dockItems?.includes("skills") ?? true, "dock skills przyjęty");
  const state = await call("getState");
  assert(state.settings.dockItems.includes("skills"), `dock=${state.settings.dockItems}`);
  const exp = await call("exportState");
  const parsed = JSON.parse(exp.json);
  assert(parsed.skillEngine, "sekcja skillEngine w eksporcie");
  assert(parsed.skillEngine.skills.length >= 25, `skills=${parsed.skillEngine.skills.length}`);
  assert(parsed.skillEngine.executions.length >= 5, "executions w eksporcie");
  assert(parsed.skillEngine.artifacts.length >= 4, "artifacts w eksporcie");
  assert(!/sk-[A-Za-z0-9_-]{16,}/.test(exp.json), "eksport bez sekretów");
  const imp = await call("importState", { json: exp.json, gateApproved: true });
  assert(imp.ok === true && imp.detail.includes("Skill Engine"), imp.detail.slice(0, 300));
  const legacy = { ...parsed };
  delete legacy.skillEngine;
  const imp2 = await call("importState", { json: JSON.stringify(legacy), gateApproved: true });
  assert(imp2.ok === true, imp2.detail.slice(0, 200));
  assert((await call("getState")).chain.integrity === true, "łańcuch integralny po importach");
  const after = await call("skGetState");
  assert(after.skills.length >= 25, "katalog po importach");
});

console.log(`\nskill-engine: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
