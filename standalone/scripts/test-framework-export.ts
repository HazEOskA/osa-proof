// Test: exportState/importState obejmuje tabele fw_* (round-trip dwóch baz),
// import idempotentny (scalanie po PK, bez nadpisywania), stary eksport bez
// sekcji framework importuje się jak dotąd, zły kształt framework odrzucany
// przed mutacją. Uruchom: bun scripts/test-framework-export.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const SQL = await initSqlJs();
function makeCtx() {
  const sqlite = new SQL.Database();
  for (const f of readdirSync(join(import.meta.dir, "..", "drizzle")).filter((f) => f.endsWith(".sql")).sort())
    for (const stmt of readFileSync(join(import.meta.dir, "..", "drizzle", f), "utf8").split("--> statement-breakpoint"))
      if (stmt.trim()) sqlite.exec(stmt.trim());
  const db = drizzle(sqlite, { schema });
  const ctx: any = {
    db: () => db, viewer: { isOwner: true, id: "owner" }, invalidateQueries() {},
    executePrivileged: async () => { throw new Error("GATED"); },
    inference: { complete: async () => { throw new Error("GATED"); } },
    tool: { generate_media: async () => { throw new Error("GATED"); } },
    blobs: { put: async () => {}, getUrl: async () => "", delete: async () => {} },
  };
  return { ctx, sqlite };
}
async function call(ctx: any, a: string, args: any = {}) {
  const d = (Actions as any)[a];
  const r = await d.handler(ctx, d.request.parse(args));
  const p = d.response.safeParse(r);
  if (!p.success) throw new Error(a + " schema " + JSON.stringify(p.error?.issues?.slice(0, 2)));
  return p.data;
}
function assert(c: any, m: string) { if (!c) throw new Error(m); }
const fwCount = (sqlite: any, t: string) =>
  sqlite.exec(`SELECT COUNT(*) FROM ${t}`)[0].values[0][0] as number;
const FW_TABLES = ["fw_teams","fw_missions","fw_runs","fw_datasets","fw_evaluators",
  "fw_evaluations","fw_knowledge_docs","fw_deployments","fw_policies","fw_queue"];

// --- Baza A: dane framework we wszystkich 10 tabelach ---
const A = makeCtx();
await call(A.ctx, "fwCreateTeam", {
  teamId: "team_dev", version: "1",
  agents: [
    { agentId: "planner", role: "planner", executorRef: "dev.planner.v1" },
    { agentId: "builder", role: "builder", executorRef: "dev.builder.v1" },
  ],
  edges: [{ edgeId: "e1", fromAgentId: "planner", toAgentId: "builder", kind: "handoff" }],
});
const missionArgs = {
  missionId: "mission_hello", teamId: "team_dev", teamVersion: "1", entryAgentId: "planner",
  objective: "Write landing page copy", input: { request: "x" },
  requirements: [{ requirementId: "artifact_status", type: "evidence_field_equals", evidenceKind: "artifact", agentId: "builder", field: "status", expected: "built" }],
};
await call(A.ctx, "fwCreateMission", missionArgs);
const { run } = await call(A.ctx, "fwRunMission", { missionId: "mission_hello" });
await call(A.ctx, "fwCreateDataset", { datasetId: "ds", name: "DS", examples: [{ exampleId: "a", objective: "o", input: {}, requirements: missionArgs.requirements }] });
await call(A.ctx, "fwCreateEvaluator", { evaluatorId: "verdict", spec: { type: "verdict_match", expectedVerdict: "VERIFIED" } });
await call(A.ctx, "fwEvaluateRun", { runId: run.runId, evaluatorIds: ["verdict"] });
await call(A.ctx, "fwKnowledgeAddDoc", { collection: "docs", docId: "r", title: "R", text: "A proof receipt is sealed." });
await call(A.ctx, "fwCreateDeployment", { deploymentId: "dep1", teamId: "team_dev", teamVersion: "1", environment: "preview" });
await call(A.ctx, "fwCreatePolicy", { policyId: "ok-refs", rule: { type: "allowed_executor_refs", refs: ["dev.planner.v1", "dev.builder.v1"] } });
await call(A.ctx, "fwQueueAdd", { missionId: "mission_hello", runAt: new Date(Date.now() + 3600_000).toISOString() });
for (const t of FW_TABLES) assert(fwCount(A.sqlite, t) >= 1, `A ${t} pusta`);

const exp = await call(A.ctx, "exportState");
const parsed = JSON.parse(exp.json);
assert(parsed.framework, "eksport bez sekcji framework");
const fwKeys = Object.keys(parsed.framework);
assert(fwKeys.length === 10, `framework keys=${fwKeys.join(",")}`);
const totalRows = fwKeys.reduce((n: number, k: string) => n + parsed.framework[k].length, 0);
console.log(`eksport: framework ${fwKeys.length} tabel, ${totalRows} wierszy`);

// --- Baza B: import round-trip ---
const B = makeCtx();
const imp = await call(B.ctx, "importState", { json: exp.json, gateApproved: true });
assert(imp.ok, "import B: " + imp.detail);
for (const t of FW_TABLES)
  assert(fwCount(B.sqlite, t) === fwCount(A.sqlite, t), `B ${t}=${fwCount(B.sqlite, t)} A=${fwCount(A.sqlite, t)}`);
const proofB = await call(B.ctx, "fwGetRunProof", { runId: run.runId });
assert(proofB.verification.ok, "proof po imporcie weryfikuje się");
const searchB = await call(B.ctx, "fwKnowledgeSearch", { collection: "docs", query: "sealed receipt", k: 3 });
assert(searchB.hits.length >= 1, "knowledge search po imporcie");
console.log("PASS round-trip: 10 tabel fw_* A->eksport->B, proof i BM25 działają");

// --- Idempotencja: ponowny import niczego nie dubluje ani nie nadpisuje ---
const imp2 = await call(B.ctx, "importState", { json: exp.json, gateApproved: true });
assert(imp2.ok && imp2.detail.includes("framework fw_*: +0"), "idempotent: " + imp2.detail);
for (const t of FW_TABLES) assert(fwCount(B.sqlite, t) === fwCount(A.sqlite, t), `B2 ${t}`);
console.log("PASS idempotencja: drugi import +0 wierszy fw_*");

// --- Wsteczna kompatybilność: stary eksport bez framework ---
const C = makeCtx();
const oldExport = { ...parsed };
delete oldExport.framework;
const impOld = await call(C.ctx, "importState", { json: JSON.stringify(oldExport), gateApproved: true });
assert(impOld.ok, "stary eksport: " + impOld.detail);
for (const t of FW_TABLES) assert(fwCount(C.sqlite, t) === 0, `C ${t} powinna być pusta`);
console.log("PASS wsteczna kompatybilność: eksport bez framework importuje się, fw_* puste");

// --- Zły kształt framework: odrzucenie przed mutacją ---
const D = makeCtx();
const bad = { ...parsed, framework: { teams: [{ noPk: true }] } };
let rejected = false;
try { await call(D.ctx, "importState", { json: JSON.stringify(bad), gateApproved: true }); }
catch (e) { rejected = String(e).includes("framework.teams"); }
assert(rejected, "zły framework nie odrzucony");
assert(fwCount(D.sqlite, "fw_teams") === 0 && fwCount(D.sqlite, "receipts") === 0, "mutacja przed walidacją");
console.log("PASS walidacja: zły kształt framework odrzucony, nic nie zapisano");

console.log("\nframework-export test: ALL PASS");
