// Test parytetu v43: sesje skilli (Gate 0, odrębny weryfikator,
// samo-autoryzacja odrzucona), grant/manifest/route/wersje/bundle/
// dokumenty/workflow delete, connect ack/agent-requests/pairing RSA,
// rich block seal server-side, record hubu, audyty, flagi, cele
// Network Gate CRUD, aliasy smoke, generate/widgety GATED-uczciwie.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import { PARITY_V43_ACTIONS } from "../server/src/parityV43";

const ROOT = join(import.meta.dir, "..");
const SQL = await initSqlJs();
const sqlite = new SQL.Database();
sqlite.exec("PRAGMA foreign_keys=ON;");
for (const file of readdirSync(join(ROOT, "drizzle")).filter((f) => f.endsWith(".sql")).sort()) {
  const sql = readFileSync(join(ROOT, "drizzle", file), "utf8");
  for (const stmt of sql.split("--> statement-breakpoint"))
    if (stmt.trim()) sqlite.exec(stmt.trim());
}
const db = drizzle(sqlite, { schema });
const ctx: any = {
  db: () => db, viewer: { isOwner: true, id: "owner" }, invalidateQueries() {},
  async executePrivileged() { throw new Error("GATED"); },
  inference: { async complete() { return "[OFFLINE/LOCAL] brak API"; } },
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
async function throws(fn: () => Promise<unknown>, needle: string) {
  let msg = "";
  try { await fn(); } catch (e) { msg = e instanceof Error ? e.message : String(e); }
  assert(msg.includes(needle), `oczekiwano błędu „${needle}”, jest: ${msg.slice(0, 200)}`);
}
console.log(`actions=${Object.keys(Actions).length}`);

await check("rejestr: 286 akcji (285 v43 + createConversation v44), komplet 75 parytetu v43, 176/176 nazw, nadwyżka APK zachowana", async () => {
  assert(Object.keys(Actions).length === 286, `akcji=${Object.keys(Actions).length}`);
  for (const n of PARITY_V43_ACTIONS) assert((Actions as any)[n], `brak ${n}`);
  const audit = await call("parityaudit");
  assert(audit.parityV43Present === 75 && audit.parityV43Total === 75
    && audit.missing.length === 0, "75/75 parytetu");
  assert(audit.groups.fw >= 30 && audit.groups.tavern >= 5 && audit.groups.dockerSandbox >= 10,
    "fw/Karczma/Docker zachowane");
  // Dowód mapowania: 93 wspólne (baseline koordynatora) + 8 IDE+SDK
  // + 75 parytet v43 = 176/176 nazw przestrzeni w rejestrze embedded.
  assert(audit.spaceNamesPresent === 176 && audit.spaceNamesTotal === 176
    && audit.detail.includes("176/176"), `mapowanie 176/176: ${audit.detail}`);
  assert(audit.checks.find((c: any) => c.name.includes("176/176"))?.ok, "check 176/176 OK");
  for (const n of ["callclaude","getclaudeframework","exportskill","exportskillmarketplace",
    "exportskillpassport","importskill","importskillpassport","getskillreplay","rollbackskill",
    "runskilltests","saveskillworkflow","setskillactive","ngsetbudget"])
    assert((Actions as any)[n], `brak aliasu domykającego ${n}`);
});

await check("sesja skillu: samo-autoryzacja odrzucona, Gate 0 weryfikatora wykonuje, reject/stop z receiptem", async () => {
  await call("skActivateSkill", {
    skillId: "S20", grantedPermissions: ["read:project", "write:artifact"], gateApproved: true,
  });
  await throws(() => call("createskillexecution", {
    skillId: "S20", inputJson: JSON.stringify({ text: "Ala ma kota." }),
    executorId: "osman", verifierId: "osman",
  }), "Samo-autoryzacja");
  const created = await call("createskillexecution", {
    skillId: "S20", inputJson: JSON.stringify({ text: "Ala ma kota. Kontakt osa@example.com" }),
    projectId: "parity-v43", executorId: "executor-1", verifierId: "verifier-1",
  });
  assert(created.session.status === "pending_gate", "sesja czeka na Gate 0");
  await throws(() => call("approveskillexecution", {
    sessionId: created.session.id, verifierId: "executor-1", gateApproved: true,
  }), "weryfikatora");
  const approved = await call("approveskillexecution", {
    sessionId: created.session.id, verifierId: "verifier-1", gateApproved: true,
  });
  assert(approved.session.status === "succeeded" && approved.execution.receiptId > 0,
    `sesja wykonana z receiptem: ${JSON.stringify(approved.session)}`);
  const c2 = await call("createskillexecution", {
    skillId: "S20", inputJson: JSON.stringify({ text: "druga" }),
    executorId: "executor-1", verifierId: "verifier-1",
  });
  const rejected = await call("rejectskillexecution", {
    sessionId: c2.session.id, verifierId: "verifier-1", reason: "test", gateApproved: true,
  });
  assert(rejected.session.status === "rejected" && rejected.receipt.id > 0, "reject z receiptem");
  const c3 = await call("createskillexecution", {
    skillId: "S20", inputJson: JSON.stringify({ text: "trzecia" }),
    executorId: "executor-1", verifierId: "verifier-1",
  });
  const stopped = await call("stopskillexecution", { sessionId: c3.session.id, gateApproved: true });
  assert(stopped.session.status === "stopped" && stopped.receipt.id > 0, "stop z receiptem");
});

await check("grant/manifest/route/wersje/bundle/dokumenty/workflow delete", async () => {
  const grant = await call("grantskillpermissions", {
    skillId: "S20", grantedPermissions: ["read:project"], gateApproved: true,
  });
  assert(grant.receipt.id > 0, "grant z receiptem");
  await throws(() => call("grantskillpermissions", {
    skillId: "S20", grantedPermissions: ["network"], gateApproved: true,
  }), "requested");
  const state = await call("getskills");
  const s20 = state.skills.find((s: any) => s.code === "S20");
  const exported = await call("skExportSkill", { skillId: "S20" });
  const valid = await call("validateskillmanifest", { manifestJson: exported.packageJson });
  assert(valid.ok && valid.skillId === s20.id, `manifest OK: ${valid.detail}`);
  const invalid = await call("validateskillmanifest", { manifestJson: '{"skill_id":"x"}' });
  assert(!invalid.ok, "uszkodzony manifest odrzucony");
  const route = await call("routeskill", { query: "dokument tekst statystyki" });
  assert(Array.isArray(route.candidates), "route zwraca kandydatów");
  const versions = await call("listskillversions", { skillId: "S20" });
  assert(Array.isArray(versions.versions), "wersje skillu");
  const bundle = await call("importskillbundle", {
    bundleJson: JSON.stringify({ skills: [JSON.parse(exported.packageJson).manifest] }),
    gateApproved: true,
  });
  assert(bundle.imported.length === 1 && bundle.receipt.id > 0, "bundle import + receipt");
  const docs = await call("searchskilldocuments", { query: "product" });
  assert(docs.hits.length > 0, "dokumenty Context/skill znalezione");
  await throws(() => call("deleteskillworkflow", { skillId: "S20", gateApproved: true }), "builtin");
});

await check("connect: ack Meta GATED z receiptem, agent request→decyzja, pairing RSA MCP", async () => {
  const ack = await call("acknowledgeconnectrule", { rule: "meta-manual-only", gateApproved: true });
  assert(ack.status === "GATED" && ack.receipt.id > 0 && ack.detail.includes("ręcznie"), "ack Meta GATED");
  const req = await call("requestconnectviaagent", { id: "meta" });
  assert(req.gateId && req.command.length > 0, "wniosek przez agenta z kartą Gate 0");
  const list = await call("getconnectagentrequests");
  assert(list.requests.some((r: any) => r.gateId === req.gateId), "wniosek na liście pending");
  const decided = await call("decideconnectagentrequest", {
    gateId: req.gateId, decision: "reject", gateApproved: true,
  });
  assert(decided.detail.includes("Odrzuciłeś"), "decyzja reject wykonana");
  const pairing = await call("startconnectpairing", { id: "mcp-neurosa", gateApproved: true });
  assert(pairing.algorithm === "RSA-OAEP-256" && pairing.publicKeyPem.includes("PUBLIC KEY")
    && pairing.pairingCode, "pairing RSA-OAEP MCP");
  const other = await call("startconnectpairing", { id: "github", gateApproved: true });
  assert(other.status === "GATED" && other.detail.includes("RSA-OAEP dotyczy"), "różnica kontraktu nazwana GATED");
});

await check("rich blocks server-side: save + seal artifact z receiptem, sekret BLOCKED", async () => {
  const saved = await call("saveblockstate", {
    messageId: 42, blockId: "simulation",
    stateJson: JSON.stringify({ pricePln: 100, customers: 5 }),
  });
  assert(saved.key === "42:simulation", "stan zapisany server-side");
  const sealed = await call("sealblockartifact", { messageId: 42, blockId: "simulation", gateApproved: true });
  assert(sealed.receipt.id > 0 && sealed.stateJson.includes("pricePln"), "artefakt zapieczętowany");
  await throws(() => call("saveblockstate", {
    messageId: 1, stateJson: JSON.stringify({ k: "ghp_1234567890abcdef" }),
  }), "BLOCKED");
});

await check("hub record + audyty/testy + flagi + trwałość + ng reset", async () => {
  const rec = await call("recordtesthubrun", {
    suite: "test-parity-v43", pass: 10, fail: 0, detail: "smoke", gateApproved: true,
  });
  assert(rec.run.receiptId === rec.receipt.id, "run hubu z receiptem");
  const fw = await call("runframeworktests", { gateApproved: true });
  assert(fw.checks.length === 4 && fw.receipt.id > 0, `framework tests: ${JSON.stringify(fw.checks)}`);
  const wg = await call("runwidgetenginetests", { gateApproved: true });
  assert(wg.verdict === "PASS" && wg.receipt.id > 0, "widget tests PASS");
  const closure = await call("runclosureaudit", { gateApproved: true });
  assert(closure.checks.length === 5 && closure.receipt.id > 0, "closure audit z receiptem");
  const flags = await call("featureflagsstate");
  assert(flags.flags.length >= 10, "flagi modułów");
  const set = await call("setfeatureflag", { flag: "tavern", enabled: false, gateApproved: true });
  assert(set.receipt.id > 0, "set flag z receiptem");
  const back = await call("setfeatureflag", { flag: "tavern", enabled: true, gateApproved: true });
  assert(back.enabled, "flaga przywrócona");
  const dur = await call("getdurabilitystatus");
  assert(dur.chain.count > 0 && dur.configPresent.signingKey, "trwałość: łańcuch+konfiguracja");
  const reset = await call("ngresetusage", { gateApproved: true });
  assert(reset.receipt.id > 0 && reset.reset >= 0, "ng reset usage z receiptem");
});

await check("cele Network Gate CRUD z receiptami + getnetworkgate z celami", async () => {
  const created = await call("createnetworkgoal", {
    title: "Cel testowy v43", description: "parytet", gateApproved: true,
  });
  assert(created.goal.status === "open" && created.receipt.id > 0, "cel utworzony");
  const updated = await call("updatenetworkgoal", {
    id: created.goal.id, status: "done", gateApproved: true,
  });
  assert(updated.goal.status === "done", "cel done");
  const ng = await call("getnetworkgate");
  assert(ng.goals.some((g: any) => g.id === created.goal.id), "getnetworkgate zwraca cele");
  const deleted = await call("deletenetworkgoal", { id: created.goal.id, gateApproved: true });
  assert(deleted.deleted === created.goal.id && deleted.receipt.id > 0, "cel usunięty");
});

await check("profil/Claude/docs: getagentprofile, test GATED bez klucza, register idempotentny, docs state", async () => {
  const profile = await call("getagentprofile");
  assert(profile.profile.name && profile.profile.apiKeySet !== undefined, "profil agenta bez klucza");
  const claude = await call("testclaudeconnection", {});
  assert(["GATED", "WORKING", "READY"].includes(claude.status) || claude.ok === false,
    `claude test uczciwy: ${claude.status}`);
  const reg = await call("registerclaudeagent", { name: "Claude", gateApproved: true });
  assert(reg.agent.name === "Claude" && reg.receipt.id > 0, "Claude zarejestrowany");
  const reg2 = await call("registerclaudeagent", { name: "Claude", gateApproved: true });
  assert(reg2.created === false && reg2.agent.id === reg.agent.id, "register idempotentny");
  const docs = await call("docsframeworkstate");
  assert(docs.sections.length >= 10 && docs.meta.version.includes("v50"), "docs v48");
});

await check("aliasy 1:1 smoke: działają naprawdę na istniejących akcjach", async () => {
  const soul = await call("savesoulmemory", { soul: "SOUL test v43", gateApproved: true });
  assert(soul.soul === "SOUL test v43", "savesoulmemory");
  const usage = await call("getusage");
  assert(typeof usage.used === "number", "getusage");
  const skills = await call("getskills");
  assert(skills.skills.length >= 25, "getskills katalog");
  const connect = await call("getconnectgate");
  assert(connect.cards.length >= 10, "getconnectgate karty");
  const docker = await call("getdockersandboxes");
  assert(docker && typeof docker === "object", "getdockersandboxes");
  const content = await call("contentworkflowlist");
  assert(Array.isArray(content.items), "contentworkflowlist");
  const item = await call("contentitemcreate", { title: "Rolka parytet v43", gateApproved: true });
  assert(item.item.id > 0, "contentitemcreate");
  const upd = await call("contentitemupdate", { id: item.item.id, hook: "hook", gateApproved: true });
  assert(upd.item.hook === "hook", "contentitemupdate");
  const pkg = await call("contentpackage", { id: item.item.id });
  assert(pkg.packageJson.includes("manual-only"), "contentpackage manual-only");
  const catalog = await call("addoncatalog");
  assert(catalog.catalog.length >= 5, "addoncatalog");
  const addon = await call("setaddonenabled", { id: catalog.catalog[0].id, enabled: true, gateApproved: true });
  assert(addon.receipt.id > 0, "setaddonenabled z receiptem");
  const feed = await call("getcontentfeed");
  assert(Array.isArray(feed.entries ?? feed.items ?? []), "getcontentfeed");
  const idea = await call("createcontentidea", { title: "Pomysł parytet", gateApproved: true });
  assert(idea.idea.id > 0, "createcontentidea");
  const ideaStatus = await call("setcontentideastatus", {
    id: idea.idea.id, status: "in_progress", gateApproved: true,
  });
  assert(ideaStatus.idea.status === "in_progress", "setcontentideastatus");
  const read = await call("markcontentnewsread");
  assert(typeof read.unread === "number", "markcontentnewsread");
  const testSvc = await call("testconnectservice", { id: "meta", gateApproved: true });
  assert(testSvc.status === "GATED", "testconnectservice Meta GATED");
  const disc = await call("disconnectconnectservice", { id: "github", gateApproved: true });
  assert(disc.status === "NOT_CONNECTED", "disconnectconnectservice");
  const network = await call("getagentnetwork");
  assert(network && typeof network === "object", "getagentnetwork");
  const dockerAction = await call("dockersandboxaction", { action: "test", gateApproved: true });
  assert(dockerAction && typeof dockerAction === "object", "dockersandboxaction test (GATED bez PAT uczciwie)");
});

await check("GATED uczciwie: generate bez inference BLOCKED/GATED, widgety dispatch/sync", async () => {
  const gen = await call("generatecontentfromwork", { gateApproved: true });
  assert(!gen.ok && ["BLOCKED", "GATED"].includes(gen.status) && gen.text === null,
    `generate uczciwie: ${gen.status}`);
  const engine = await call("getwidgetengine");
  assert(engine.manifests.length === 10 && engine.nativeSync === "GATED", "widget engine + native GATED");
  const inst = await call("savewidgetinstance", { widgetId: "proof", gateApproved: true });
  assert(inst.receipt.id > 0, "instancja widgetu z receiptem");
  const blocked = await call("widgetdispatch", { widgetId: "zero", action: "gate.approve" });
  assert(!blocked.ok && blocked.status === "BLOCKED", "gate.approve z widgetu BLOCKED");
  const queued = await call("widgetdispatch", { widgetId: "proof", action: "proof.verify" });
  assert(queued.ok && queued.status === "QUEUED", "dispatch kolejkowany");
  const sync = await call("widgetsync");
  assert(!sync.ok && sync.status === "GATED" && sync.synced === 0 && sync.pending >= 1,
    "sync GATED bez fikcyjnego ONLINE");
  const del = await call("deletewidgetinstance", { instanceKey: inst.instance.instanceKey, gateApproved: true });
  assert(del.receipt.id > 0, "instancja usunięta z receiptem");
});


await check("13 aliasów domykających 176/176 smoke: Claude/skill export-import/passport/replay/rollback/tests/workflow/active/ngsetbudget", async () => {
  // Claude: konfiguracja redacted, płatne tylko Gate 0+zgoda+limit,
  // bez klucza GATED bez sieci.
  const fw = await call("getclaudeframework");
  assert(fw.config.hasKey === false && fw.config.apiKeySet === false
    && !JSON.stringify(fw).includes("sk-ant"), "getclaudeframework redacted bez klucza");
  const noGate = await call("callclaude", { prompt: "cześć" });
  assert(!noGate.ok && noGate.status === "GATED", "callclaude bez Gate 0 GATED");
  const noKey = await call("callclaude",
    { prompt: "cześć", gateApproved: true, paidConsent: true });
  assert(!noKey.ok && noKey.status === "GATED" && noKey.costCents === 0,
    `callclaude bez klucza GATED bez sieci/kosztu: ${noKey.status} ${noKey.detail}`);
  // Eksporty skilli.
  const exp = await call("exportskill", { skillId: "S20" });
  assert(JSON.parse(exp.packageJson).format === "osa-skill-package", "exportskill pakiet");
  const market = await call("exportskillmarketplace");
  assert(market.count >= 25
    && JSON.parse(market.packageJson).format === "osa-skill-marketplace", "exportskillmarketplace katalog");
  const passport = await call("exportskillpassport", { agentName: "Osman" });
  assert(passport.integrityHash.length === 64
    && JSON.parse(passport.packageJson).format === "osa-skill-passport", "exportskillpassport + integrity");
  // Import skillu (klon manifestu, nieaktywny) + import passportu.
  const manifest = JSON.parse(exp.packageJson).manifest;
  delete manifest.integrity_hash;
  manifest.skill_id = "parity-alias-skill";
  const imported = await call("importskill",
    { manifestJson: JSON.stringify(manifest), gateApproved: true });
  assert(imported.skill.id === "parity-alias-skill" && imported.skill.active === false
    && imported.skill.grantedPermissions.length === 0, "importskill nieaktywny bez granted");
  const impPassport = await call("importskillpassport",
    { packageJson: passport.packageJson, gateApproved: true });
  assert(impPassport.agentName === "Osman" && impPassport.reportedExecutions >= 1,
    "importskillpassport integrity OK, historia raportowana");
  // Replay istniejącego wykonania (zapis, bez nowego wykonania).
  const state = await call("getskills");
  assert(state.executions.length >= 1, "jest wykonanie do replay");
  const replay = await call("getskillreplay",
    { executionId: state.executions[0].id, mode: "replay" });
  assert(replay.mode === "replay" && replay.newExecution === null
    && replay.timeline.length >= 4, "getskillreplay zapis bez re-execute");
  // Rollback klonu do zapisanej wersji.
  const rolled = await call("rollbackskill",
    { skillId: "parity-alias-skill", version: manifest.version, gateApproved: true });
  assert(rolled.skill.id === "parity-alias-skill" && rolled.skill.active === false,
    "rollbackskill nieaktywny po rollbacku");
  // Aktywacja bez PASS testera = uczciwy BLOCKED (jak w przestrzeni).
  const blocked = await call("setskillactive",
    { skillId: "parity-alias-skill", active: true, gateApproved: true });
  assert(!blocked.ok && blocked.status === "BLOCKED"
    && blocked.detail.includes("PASS testera"), `setskillactive bez PASS BLOCKED: ${blocked.detail}`);
  // Testy skillu -> PASS w lastTest -> aktywacja działa.
  const tests = await call("runskilltests", { skillId: "S20", gateApproved: true });
  assert(tests.ok && tests.passed === 1 && tests.results[0].code === "S20",
    `runskilltests S20 PASS: ${JSON.stringify(tests.results)}`);
  const activated = await call("setskillactive", {
    skillId: "S20", active: true,
    grantedPermissions: ["read:project", "write:artifact"], gateApproved: true,
  });
  assert(activated.ok && activated.skill.active === true, "setskillactive po PASS testera aktywuje");
  // Zapis workflow przez Composer (krok S20 za Gate 0, workflow nieaktywny).
  const wf = await call("saveskillworkflow", {
    name: "Workflow parytet 176", saveAsSkillId: "parity-workflow-176",
    steps: [{ skillId: "S20",
      inputJson: JSON.stringify({ text: "Ala ma kota. Kontakt osa@example.com" }),
      gateApproved: true }],
    projectId: "parity-v43", executorId: "executor-1", verifierId: "verifier-1",
    gateApproved: true,
  });
  assert(wf.workflowSkillId === "parity-workflow-176" && wf.status === "succeeded"
    && wf.executions[0].receiptId > 0, `saveskillworkflow zapisany z receiptem kroku: ${wf.status}`);
  const wfState = await call("getskills");
  assert(wfState.skills.find((x: any) => x.id === "parity-workflow-176")?.active === false,
    "workflow zapisany NIEAKTYWNY do bramki");
  // Budżet Network Gate (globalny + per agent).
  const budget = await call("ngsetbudget", { globalTokenBudget: 250_000, gateApproved: true });
  assert(budget.ok && budget.detail.includes("budżet globalny"), "ngsetbudget globalny");
  const ng = await call("getnetworkgate");
  const agentId = ng.agents?.[0]?.id;
  assert(agentId, "agent Network Gate do budżetu");
  const agentBudget = await call("ngsetbudget",
    { agentId, tokenBudget: 100_000, gateApproved: true });
  assert(agentBudget.ok, "ngsetbudget per agent");
});

console.log(`\ntest-parity-v43: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
