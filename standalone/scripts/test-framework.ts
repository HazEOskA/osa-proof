// Test backendu OSA Framework (akcje fw*) na sql.js + Drizzle + migracje
// z drizzle/ (w tym 0011_framework), ctx jak embedded/runtime.ts.
// Uruchom: bun scripts/test-framework.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const SQL = await initSqlJs();
const sqlite = new SQL.Database();
sqlite.exec("PRAGMA foreign_keys=ON;");
const migrationFiles = readdirSync(join(import.meta.dir, "..", "drizzle"))
  .filter((f) => f.endsWith(".sql")).sort();
// Upgrade istniejącej bazy: najpierw migracje sprzed 0011 + dane, potem 0011.
function apply(file: string) {
  const sql = readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8");
  for (const stmt of sql.split("--> statement-breakpoint")) {
    const t = stmt.trim();
    if (t) sqlite.exec(t);
  }
}
for (const f of migrationFiles.filter((f) => f < "0011")) apply(f);
sqlite.exec("INSERT INTO settings (key, value) VALUES ('pre_upgrade_marker', 'alive')");
for (const f of migrationFiles.filter((f) => f >= "0011")) apply(f);
// Migracja idempotentna: ponowne zastosowanie 0011 nie wywala (IF NOT EXISTS).
apply("0011_framework.sql");

const db = drizzle(sqlite, { schema });
const ctx: any = {
  db: () => db,
  viewer: { isOwner: true, id: "owner" },
  invalidateQueries() {},
  async executePrivileged() { throw new Error("GATED: privileged niedostępny w teście"); },
  inference: { async complete() { throw new Error("GATED: inference niedostępny"); } },
  tool: { async generate_media() { throw new Error("GATED: media niedostępne"); } },
  blobs: { async put() {}, async getUrl() { throw new Error("brak bloba"); }, async delete() {} },
};
const viewerCtx: any = { ...ctx, viewer: { isOwner: false, id: "member" } };

let pass = 0, fail = 0;
async function check(name: string, fn: () => Promise<void>) {
  try { await fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
async function call(action: string, args: unknown = {}, c: any = ctx) {
  const def = (Actions as Record<string, any>)[action];
  assert(def, `brak akcji ${action}`);
  const result = await def.handler(c, def.request.parse(args));
  const parsed = def.response.safeParse(result);
  assert(parsed.success, `response schema mismatch ${action}: ${JSON.stringify(parsed.error?.issues?.slice(0, 3))}`);
  return parsed.data;
}
async function rejects(action: string, args: unknown, needle: string, c: any = ctx) {
  try { await call(action, args, c); } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    assert(msg.includes(needle), `${action}: oczekiwano "${needle}", jest: ${msg}`);
    return;
  }
  throw new Error(`${action}: oczekiwano odrzucenia "${needle}", przeszło`);
}

const fwActions = Object.keys(Actions).filter((a) => a.startsWith("fw"));
console.log(`actions=${Object.keys(Actions).length} fw=${fwActions.length}: ${fwActions.join(",")}`);

await check("upgrade: dane sprzed 0011 przeżyły, tabele fw_* istnieją", async () => {
  const marker = sqlite.exec("SELECT value FROM settings WHERE key='pre_upgrade_marker'");
  assert(marker[0].values[0][0] === "alive", "marker");
  const tables = sqlite.exec("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'fw_%'")[0].values.map((v) => v[0]);
  assert(tables.length === 10, `fw tables=${tables.join(",")}`);
});

await check("layers: 6, school/dev ALLOWED, regulowane GATED", async () => {
  const { layers } = await call("fwGetLayers");
  assert(layers.length === 6, "6 warstw");
  assert((await call("fwEnterLayer", { layerId: "school" })).result === "ALLOWED", "school");
  assert((await call("fwEnterLayer", { layerId: "dev" })).result === "ALLOWED", "dev owner");
  assert((await call("fwEnterLayer", { layerId: "dev" }, viewerCtx)).result === "GATED", "dev viewer");
  for (const id of ["bank", "financial", "cybersecurity", "army"])
    assert((await call("fwEnterLayer", { layerId: id })).result === "GATED", id);
  await rejects("fwEnterLayer", { layerId: "nope" }, "[404]");
});

const teamArgs = {
  teamId: "team_dev", version: "1",
  agents: [
    { agentId: "planner", role: "planner", executorRef: "dev.planner.v1" },
    { agentId: "builder", role: "builder", executorRef: "dev.builder.v1" },
  ],
  edges: [{ edgeId: "planner_to_builder", fromAgentId: "planner", toAgentId: "builder", kind: "handoff" }],
};
await check("team: create + graphSha256 + idempotent + 409 + walidacja grafu", async () => {
  const r = await call("fwCreateTeam", teamArgs);
  assert(r.created && /^[0-9a-f]{64}$/.test(r.team.graphSha256), "graphSha256");
  assert(!(await call("fwCreateTeam", teamArgs)).created, "idempotent");
  await rejects("fwCreateTeam", { ...teamArgs, agents: teamArgs.agents.map((a) => ({ ...a, role: a.role + "-x" })) }, "[409]");
  await rejects("fwCreateTeam", { teamId: "x", version: "1", agents: [], edges: [] }, "min. 1 agenta");
  await rejects("fwCreateTeam", { teamId: "x", version: "1", agents: teamArgs.agents, edges: [{ edgeId: "e", fromAgentId: "planner", toAgentId: "ghost", kind: "handoff" }] }, "nie istnieje");
  await rejects("fwCreateTeam", teamArgs, "GATED", viewerCtx);
  assert((await call("fwListTeams")).teams.length === 1, "list");
});

const missionArgs = {
  missionId: "mission_hello", teamId: "team_dev", teamVersion: "1", entryAgentId: "planner",
  objective: "Write landing page copy", input: { request: "Write landing page copy" },
  requirements: [{ requirementId: "artifact_status", type: "evidence_field_equals", evidenceKind: "artifact", agentId: "builder", field: "status", expected: "built" }],
};
let runId = "", proofId = "";
await check("mission+run+proof: VERIFIED, evidence artifact built, sealDraft gate", async () => {
  await rejects("fwCreateMission", { ...missionArgs, missionId: "m0", requirements: [] }, "bez requirements");
  await rejects("fwCreateMission", { ...missionArgs, missionId: "m0", teamId: "ghost" }, "[404]");
  const m = await call("fwCreateMission", missionArgs);
  assert(m.created && m.mission.graphSha256, "mission");
  const { run, sealDraft } = await call("fwRunMission", { missionId: "mission_hello" });
  runId = run.runId; proofId = run.proofId;
  assert(run.verdict === "VERIFIED", `verdict=${run.verdict}`);
  assert(run.executorMode === "fixture-local", "fixture jawnie");
  assert(run.evidence.some((e: any) => e.kind === "artifact" && e.fields.status === "built"), "artifact built");
  assert(/^proof_[0-9a-f]{64}$/.test(run.proofId) && /^[0-9a-f]{64}$/.test(run.evidenceRoot), "proofId/root");
  assert(sealDraft.gateApprovedRequired === true && sealDraft.payloadText.includes(run.proofId), "sealDraft");
  const proof = await call("fwGetRunProof", { runId });
  assert(proof.verification.ok && proof.verification.checks.every((c: any) => c.ok), JSON.stringify(proof.verification));
  assert(proof.requirementVerdicts[0].verdict === "VERIFIED", "req verdict");
  assert((await call("fwListRuns", { missionId: "mission_hello" })).runs.length === 1, "listRuns");
  // Gate człowieka: sealDraft pieczętuje istniejący łańcuch, fw sam nie pieczętował.
  const before = (await call("getState")).receipts.length;
  await call("createReceipt", { title: sealDraft.title, intent: sealDraft.intent, payloadText: sealDraft.payloadText, gateApproved: true });
  assert((await call("getState")).receipts.length === before + 1, "receipt po gate");
});

await check("run FAILED/INCOMPLETE uczciwie", async () => {
  await call("fwCreateMission", { ...missionArgs, missionId: "m_fail", requirements: [{ ...missionArgs.requirements[0], requirementId: "r", expected: "shipped" }] });
  assert((await call("fwRunMission", { missionId: "m_fail" })).run.verdict === "FAILED", "FAILED");
  await call("fwCreateMission", { ...missionArgs, missionId: "m_inc", requirements: [{ ...missionArgs.requirements[0], requirementId: "r", evidenceKind: "deploy" }] });
  assert((await call("fwRunMission", { missionId: "m_inc" })).run.verdict === "INCOMPLETE", "INCOMPLETE");
});

await check("datasets: wersje niemutowalne, 409 bez zmian, verify", async () => {
  const ex = { exampleId: "a", objective: "Draft release notes", input: { request: "notes" }, requirements: missionArgs.requirements, expected: { verdict: "VERIFIED" } };
  const d1 = await call("fwCreateDataset", { datasetId: "release-notes", name: "Release notes", examples: [ex] });
  assert(d1.dataset.version === 1 && /^[0-9a-f]{64}$/.test(d1.dataset.examples[0].exampleSha256), "v1");
  await rejects("fwCreateDataset", { datasetId: "release-notes", name: "Release notes", examples: [ex] }, "[409]");
  const d2 = await call("fwCreateDataset", { datasetId: "release-notes", name: "Release notes", examples: [ex, { ...ex, exampleId: "b" }] });
  assert(d2.dataset.version === 2 && d2.dataset.versionSha256 !== d1.dataset.versionSha256, "v2");
  assert((await call("fwVerifyDataset", { datasetId: "release-notes" })).ok, "verify latest");
  assert((await call("fwVerifyDataset", { datasetId: "release-notes", version: 1 })).ok, "verify v1 nadal czytelna");
  assert((await call("fwListDatasets")).datasets.length === 2, "list versions");
});

await check("evaluators: deterministic, model judge odrzucony, bound do proofId", async () => {
  await rejects("fwCreateEvaluator", { evaluatorId: "judge", spec: { type: "model_judge" } }, "Model judge odrzucony");
  await call("fwCreateEvaluator", { evaluatorId: "verdict", spec: { type: "verdict_match", expectedVerdict: "VERIFIED" } });
  await call("fwCreateEvaluator", { evaluatorId: "receipt", spec: { type: "receipt_valid" } });
  await call("fwCreateEvaluator", { evaluatorId: "label", spec: { type: "human_label", choices: [0, 1] } });
  await rejects("fwCreateEvaluator", { evaluatorId: "verdict", spec: { type: "receipt_valid" } }, "[409]");
  const r = await call("fwEvaluateRun", { runId, evaluatorIds: ["verdict", "receipt", "label"] });
  assert(r.receiptValid && r.proofId === proofId, "bound proofId");
  assert(r.results[0].score === 1 && r.results[1].score === 1, "scores");
  assert(r.results[2].status === "AWAITING_LABEL" && r.results[2].score === null, "label czeka");
  assert(r.results.every((x: any) => /^[0-9a-f]{64}$/.test(x.observationSha256)), "observationSha256");
  const labeled = await call("fwEvaluateRun", { runId, evaluatorIds: ["label"], labels: [{ evaluatorId: "label", choice: 1 }] });
  assert(labeled.results[0].status === "LABELED" && labeled.results[0].score === 1, "labeled");
});

await check("knowledge: BM25, chunki z hashami, 409 niemutowalny", async () => {
  const doc = { collection: "docs", docId: "receipts", title: "Proof receipt", text: "A proof receipt is sealed after the final verdict.\n\nEvidence hashes bind the receipt to the run." };
  const added = await call("fwKnowledgeAddDoc", doc);
  assert(added.created && added.chunkCount === 2, "chunks");
  assert(!(await call("fwKnowledgeAddDoc", doc)).created, "idempotent");
  await rejects("fwKnowledgeAddDoc", { ...doc, text: "inna treść" }, "[409]");
  const search = await call("fwKnowledgeSearch", { collection: "docs", query: "sealed receipt", k: 3 });
  assert(search.hits.length >= 1 && search.hits[0].docId === "receipts", "hit");
  assert(/^[0-9a-f]{64}$/.test(search.hits[0].chunkSha256) && /^[0-9a-f]{64}$/.test(search.retrievalSha256), "digests");
  assert((await call("fwKnowledgeList")).collections[0].documents === 1, "list");
});

await check("deployments/policies/queue: supersede, POLICY_DENIED, drain due", async () => {
  const d1 = await call("fwCreateDeployment", { deploymentId: "dep1", teamId: "team_dev", teamVersion: "1", environment: "preview" });
  assert(d1.deployment.status === "ACTIVE" && d1.deployment.graphSha256, "dep1 pin");
  const d2 = await call("fwCreateDeployment", { deploymentId: "dep2", teamId: "team_dev", teamVersion: "1", environment: "preview" });
  assert(d2.superseded.includes("dep1"), "supersede");
  const deps = (await call("fwListDeployments")).deployments;
  assert(deps.filter((d: any) => d.status === "ACTIVE").length === 1, "jedna ACTIVE");
  await rejects("fwCreatePolicy", { policyId: "bad", rule: { type: "whatever" } }, "Nieznany typ polityki");
  await call("fwCreatePolicy", { policyId: "max1", rule: { type: "max_agents", max: 1 } });
  await rejects("fwRunMission", { missionId: "mission_hello" }, "POLICY_DENIED");
  // Polityka wyłączona przez osobny wpis nie istnieje — usuwamy wprost z bazy testu,
  // żeby dalsze runy (queue) przeszły; w apce politykę wyłącza enabled=false przy tworzeniu.
  sqlite.exec("DELETE FROM fw_policies WHERE policy_id='max1'");
  await call("fwCreatePolicy", { policyId: "ok-refs", rule: { type: "allowed_executor_refs", refs: ["dev.planner.v1", "dev.builder.v1"] } });
  assert((await call("fwListPolicies")).policies.length === 1, "policies list");
  const job = await call("fwQueueAdd", { missionId: "mission_hello" });
  const future = await call("fwQueueAdd", { missionId: "mission_hello", runAt: new Date(Date.now() + 3600_000).toISOString() });
  const drain = await call("fwQueueDrain");
  assert(drain.drained === 1 && drain.remainingQueued === 1 && drain.results[0].jobId === job.job.jobId, JSON.stringify(drain));
  assert(drain.results[0].verdict === "VERIFIED" && drain.results[0].runId, "drain run");
  const jobs = (await call("fwQueueList")).jobs;
  assert(jobs.find((j: any) => j.jobId === future.job.jobId).status === "queued", "future queued");
});

await check("intelligence: 9 modułów, status z proofów, reportSha256", async () => {
  const { modules } = await call("fwIntelligence");
  assert(modules.length === 9, "9 modułów");
  const byId = Object.fromEntries(modules.map((m: any) => [m.id, m]));
  assert(byId["context-hub"].status === "SOON" && byId["memory"].status === "SOON" && byId["experiments"].status === "SOON", "SOON uczciwie");
  assert(byId["datasets"].status === "LIVE", `datasets=${byId["datasets"].status} ${JSON.stringify(byId["datasets"].proofs)}`);
  assert(byId["knowledge"].status === "LIVE", `knowledge=${byId["knowledge"].status}`);
  assert(byId["models"].status === "PREVIEW", "models bez klucza PREVIEW");
  assert(modules.every((m: any) => /^[0-9a-f]{64}$/.test(m.reportSha256)), "reportSha256");
});

await check("trust: łańcuch apki + verify podpisu + GATED bez podpisu", async () => {
  const status = await call("fwTrustStatus");
  assert(status.receiptCount >= 1 && status.chainIntegrity === true, JSON.stringify(status).slice(0, 200));
  assert(status.attestation === "none" && status.publicKeyPem?.includes("PUBLIC KEY"), "bez atestacji");
  const state = await call("getState");
  const receipt = state.receipts[0];
  const ok = await call("fwTrustVerify", { payload: receipt.receiptHash, signature: receipt.signature });
  assert(ok.result === "VERIFIED" && ok.verified === true, "podpis receiptu");
  const bad = await call("fwTrustVerify", { payload: receipt.receiptHash, signature: receipt.signature.replace(/^./, receipt.signature[0] === "A" ? "B" : "A") });
  assert(bad.result === "FAILED", "zły podpis FAILED");
  assert((await call("fwTrustVerify", { payload: "cokolwiek" })).result === "GATED", "bez podpisu GATED");
});

await check("delivery lab: starter bajty+hashe, connected BLOCKED, other GAP", async () => {
  const doc = await call("fwDeliveryLabRun", { objective: "Landing copy", kind: "document", mode: "starter" });
  assert(doc.status === "COMPLETED" && doc.artifact.content.includes("# Landing copy"), "md scaffold");
  assert(doc.checks.every((c: any) => c.ok) && doc.artifact.bytes > 100, "checks/bytes");
  const web = await call("fwDeliveryLabRun", { objective: "Todo <script>", kind: "webapp", mode: "starter" });
  assert(web.artifact.content.startsWith("<!DOCTYPE html>") && !web.artifact.content.includes("<title>Todo <script>"), "html escaped");
  const conn = await call("fwDeliveryLabRun", { objective: "X", kind: "document", mode: "connected" });
  assert(conn.status === "BLOCKED" && conn.artifact === null, "connected BLOCKED");
  assert((await call("fwDeliveryLabRun", { objective: "X", kind: "other", mode: "starter" })).status === "GAP", "other GAP");
});

await check("memory/auth/catalog: BLOCKED z warunkami, 93 wpisy unikalne", async () => {
  const mem = await call("fwMemoryStatus");
  assert(mem.status === "BLOCKED" && mem.conditions.length >= 3 && mem.mcp.tokenSet === false, "memory");
  const auth = await call("fwAuthStatus");
  assert(auth.mode === "embedded-owner" && auth.viewer.isOwner === true && auth.devLogin.includes("org_dev_local"), "auth");
  const catalog = await call("fwApiCatalog");
  assert(catalog.count === 93 && catalog.entries.length === 93, `catalog=${catalog.count}`);
  const keys = new Set(catalog.entries.map((e: any) => `${e.method} ${e.path}`));
  assert(keys.size === 93, "unikalne method/path");
  assert(catalog.entries.some((e: any) => e.appEquivalent === "fwRunMission"), "mapowanie fw");
  assert(catalog.entries.some((e: any) => e.appEquivalent.includes("GATED")), "mapowanie GATED");
});

console.log(`\nframework test: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
