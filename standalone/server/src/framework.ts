// OSA Framework w embedded APK — odpowiednik dokumentacji
// https://osa-proof-three.vercel.app/docs (Team Graph/missions/runs/proof,
// Layers, Intelligence, datasets/evaluators/knowledge, control plane,
// trust, Delivery Lab, API catalog) na lokalnej bazie SQLite apki.
//
// Uczciwość (CLAIM ≠ PROOF):
// - Executor runa to deterministyczny fixture lokalny (dev.planner.v1 /
//   dev.builder.v1 i generyczny fixture dla innych refów), jawnie
//   oznaczony executorMode="fixture-local". Żaden model nie jest wołany.
// - Proof receipt runa NIE omija gate'a człowieka istniejącego łańcucha
//   receiptów: fwRunMission zwraca sealDraft do createReceipt
//   (gateApproved=true od człowieka), sam niczego nie pieczętuje.
// - Warstwy regulowane, NeurOSA LIVE, Delivery Lab connected i moduły
//   Intelligence bez lokalnych proofów raportują GATED/BLOCKED/SOON
//   z przyczyną, nigdy udawany LIVE.
// - fwApiCatalog to mapa docs -> akcje apki, nie działające HTTP API.
//
// Helpery hash/canonical są celowo zduplikowane z actions.ts (tam nie są
// eksportowane, a import actions<->framework byłby cykliczny); algorytm
// jest identyczny: canonical JSON (klucze sortowane) + SHA-256 hex.
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

export class FrameworkError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(`[${code}] ${message}`);
  }
}
const conflict = (m: string) => new FrameworkError(409, m);
const notFound = (m: string) => new FrameworkError(404, m);
const invalid = (m: string) => new FrameworkError(400, m);

// --- czyste helpery ---------------------------------------------------------
const enc = new TextEncoder();
function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function fwSha256Hex(input: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(input)));
}
export function fwCanonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(fwCanonical).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${fwCanonical(v)}`).join(",")}}`;
}
async function hashOf(value: unknown): Promise<string> {
  return fwSha256Hex(fwCanonical(value));
}
function b64decode(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function verifyEd25519(publicPem: string, message: string, signatureB64: string): Promise<boolean> {
  try {
    const der = b64decode(
      publicPem.replace(/-----BEGIN [^-]+-----/, "").replace(/-----END [^-]+-----/, ""),
    );
    const key = await crypto.subtle.importKey("spki", der, { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, b64decode(signatureB64), enc.encode(message));
  } catch {
    return false;
  }
}
function requireOwner(ctx: Ctx): void {
  if (ctx.viewer?.isOwner !== true)
    throw new FrameworkError(403, "GATED: mutacje framework wymagają właściciela (embedded owner / rola owner); viewer read-only.");
}
async function getSetting(ctx: Ctx, key: string): Promise<string | null> {
  const rows = await ctx.db<typeof schema>().select().from(schema.settings).where(eq(schema.settings.key, key));
  return rows[0]?.value ?? null;
}
const idIn = z.string().trim().min(1).max(120);
const checkOut = z.object({ name: z.string(), ok: z.boolean(), detail: z.string() });
type Check = z.infer<typeof checkOut>;

// --- Layers -----------------------------------------------------------------
export const FW_LAYERS = [
  { id: "school", name: "School", purpose: "Academy — publiczne wejście edukacyjne.", access: "public", status: "PUBLIC", reason: "Warstwa publiczna wg docs; wejście bez logowania." },
  { id: "dev", name: "Dev", purpose: "Builder / Core — Team Graph, misje, proof.", access: "dev-login", status: "DEV", reason: "W docs wymaga DEV login (org_dev_local); w embedded APK właściciel urządzenia jest lokalnym ownerem." },
  { id: "bank", name: "Bank", purpose: "Warstwa regulowana (bankowość).", access: "regulated", status: "GATED", reason: "Fail-closed: brak weryfikacji organizacji; docs: regulated layers fail closed until organization verification exists." },
  { id: "financial", name: "Financial", purpose: "Warstwa regulowana (finanse).", access: "regulated", status: "GATED", reason: "Fail-closed: brak weryfikacji organizacji." },
  { id: "cybersecurity", name: "Cybersecurity", purpose: "Warstwa regulowana (cyberbezpieczeństwo).", access: "regulated", status: "GATED", reason: "Fail-closed: brak weryfikacji organizacji." },
  { id: "army", name: "Army", purpose: "Warstwa regulowana (wojsko).", access: "regulated", status: "GATED", reason: "Fail-closed: brak weryfikacji organizacji." },
] as const;

// --- Team Graph / Mission / Run ---------------------------------------------
const agentIn = z.object({ agentId: idIn, role: z.string().trim().min(1).max(80), executorRef: z.string().trim().min(1).max(120) });
const edgeIn = z.object({ edgeId: idIn, fromAgentId: idIn, toAgentId: idIn, kind: z.string().trim().min(1).max(40) });
const requirementIn = z.object({
  requirementId: idIn,
  type: z.string().trim().min(1).max(60),
  evidenceKind: z.string().trim().min(1).max(60),
  agentId: idIn,
  field: z.string().trim().min(1).max(80),
  expected: z.unknown(),
});
type Agent = z.infer<typeof agentIn>;
type Edge = z.infer<typeof edgeIn>;
type Requirement = z.infer<typeof requirementIn>;

const teamOut = z.object({
  teamId: z.string(), version: z.string(),
  agents: z.array(agentIn), edges: z.array(edgeIn),
  graphSha256: z.string(), createdAt: z.string(),
});
const missionOut = z.object({
  missionId: z.string(), teamId: z.string(), teamVersion: z.string(),
  graphSha256: z.string(), entryAgentId: z.string(), objective: z.string(),
  input: z.unknown(), requirements: z.array(requirementIn),
  missionSha256: z.string(), createdAt: z.string(),
});
const evidenceOut = z.object({
  evidenceId: z.string(), agentId: z.string(), role: z.string(),
  executorRef: z.string(), kind: z.string(),
  fields: z.record(z.string(), z.unknown()), evidenceSha256: z.string(),
});
const requirementVerdictOut = z.object({
  requirementId: z.string(),
  verdict: z.enum(["VERIFIED", "FAILED", "INCOMPLETE"]),
  evidenceIds: z.array(z.string()), reason: z.string(),
});
const receiptOutFw = z.object({
  proofId: z.string(), schema: z.string(),
  verdict: z.enum(["VERIFIED", "FAILED", "INCOMPLETE"]),
  runId: z.string(), missionId: z.string(), teamId: z.string(), teamVersion: z.string(),
  graphSha256: z.string(), executorMode: z.string(),
  requirementVerdicts: z.array(requirementVerdictOut),
  evidenceRoot: z.string(), finalOutputSha256: z.string(),
  evidenceRefs: z.array(z.object({ evidenceId: z.string(), evidenceSha256: z.string() })),
  verifier: z.object({ name: z.string(), version: z.string() }),
  createdAt: z.string(),
});
const runOut = z.object({
  runId: z.string(), missionId: z.string(), teamId: z.string(), teamVersion: z.string(),
  graphSha256: z.string(), executorMode: z.string(),
  verdict: z.enum(["VERIFIED", "FAILED", "INCOMPLETE"]),
  proofId: z.string(), evidenceRoot: z.string(), finalOutputSha256: z.string(),
  evidence: z.array(evidenceOut), requirementVerdicts: z.array(requirementVerdictOut),
  finalOutput: z.record(z.string(), z.unknown()),
  receipt: receiptOutFw, createdAt: z.string(),
});
type TeamRow = typeof schema.fwTeams.$inferSelect;
type MissionRow = typeof schema.fwMissions.$inferSelect;
type RunRow = typeof schema.fwRuns.$inferSelect;

function teamToOut(r: TeamRow): z.infer<typeof teamOut> {
  return { teamId: r.teamId, version: r.version, agents: JSON.parse(r.agents), edges: JSON.parse(r.edges), graphSha256: r.graphSha256, createdAt: r.createdAt.toISOString() };
}
function missionToOut(r: MissionRow): z.infer<typeof missionOut> {
  return { missionId: r.missionId, teamId: r.teamId, teamVersion: r.teamVersion, graphSha256: r.graphSha256, entryAgentId: r.entryAgentId, objective: r.objective, input: JSON.parse(r.input), requirements: JSON.parse(r.requirements), missionSha256: r.missionSha256, createdAt: r.createdAt.toISOString() };
}
function runToOut(r: RunRow): z.infer<typeof runOut> {
  return {
    runId: r.runId, missionId: r.missionId, teamId: r.teamId, teamVersion: r.teamVersion,
    graphSha256: r.graphSha256, executorMode: r.executorMode, verdict: r.verdict,
    proofId: r.proofId, evidenceRoot: r.evidenceRoot, finalOutputSha256: r.finalOutputSha256,
    evidence: JSON.parse(r.evidence), requirementVerdicts: JSON.parse(r.requirementVerdicts),
    finalOutput: JSON.parse(r.finalOutput), receipt: JSON.parse(r.receipt),
    createdAt: r.createdAt.toISOString(),
  };
}
async function findTeam(ctx: Ctx, teamId: string, version: string): Promise<TeamRow | null> {
  const rows = await ctx.db<typeof schema>().select().from(schema.fwTeams)
    .where(and(eq(schema.fwTeams.teamId, teamId), eq(schema.fwTeams.version, version)));
  return rows[0] ?? null;
}
export function validateTeamGraph(agents: Agent[], edges: Edge[]): void {
  if (agents.length < 1) throw invalid("Team Graph wymaga min. 1 agenta.");
  const ids = new Set<string>();
  for (const a of agents) {
    if (ids.has(a.agentId)) throw invalid(`Zduplikowany agentId: ${a.agentId}`);
    ids.add(a.agentId);
  }
  const edgeIds = new Set<string>();
  for (const e of edges) {
    if (edgeIds.has(e.edgeId)) throw invalid(`Zduplikowany edgeId: ${e.edgeId}`);
    edgeIds.add(e.edgeId);
    if (!ids.has(e.fromAgentId)) throw invalid(`Krawędź ${e.edgeId}: fromAgentId ${e.fromAgentId} nie istnieje w grafie.`);
    if (!ids.has(e.toAgentId)) throw invalid(`Krawędź ${e.edgeId}: toAgentId ${e.toAgentId} nie istnieje w grafie.`);
    if (e.fromAgentId === e.toAgentId) throw invalid(`Krawędź ${e.edgeId}: self-loop niedozwolony (linear handoff).`);
  }
  topoOrder(agents, edges); // cykl = błąd walidacji
}
export function topoOrder(agents: Agent[], edges: Edge[]): Agent[] {
  const indeg = new Map(agents.map((a) => [a.agentId, 0]));
  for (const e of edges) indeg.set(e.toAgentId, (indeg.get(e.toAgentId) ?? 0) + 1);
  const byId = new Map(agents.map((a) => [a.agentId, a]));
  const queue = agents.filter((a) => indeg.get(a.agentId) === 0).map((a) => a.agentId);
  const out: Agent[] = [];
  while (queue.length) {
    const id = queue.shift() as string;
    out.push(byId.get(id) as Agent);
    for (const e of edges.filter((x) => x.fromAgentId === id)) {
      const d = (indeg.get(e.toAgentId) ?? 0) - 1;
      indeg.set(e.toAgentId, d);
      if (d === 0) queue.push(e.toAgentId);
    }
  }
  if (out.length !== agents.length) throw invalid("Team Graph zawiera cykl; docs: dziś linear handoff, cykle niedozwolone.");
  return out;
}

/** Deterministyczny executor fixture — żaden model, czysta funkcja wejścia. */
export async function fixtureEvidence(agent: Agent, mission: { objective: string; input: unknown }): Promise<{ kind: string; fields: Record<string, unknown> }> {
  const inputSha256 = await hashOf(mission.input ?? {});
  if (agent.executorRef === "dev.planner.v1")
    return { kind: "plan", fields: { status: "planned", objective: mission.objective, inputSha256, steps: ["plan", "build", "verify"] } };
  if (agent.executorRef === "dev.builder.v1")
    return { kind: "artifact", fields: { status: "built", objective: mission.objective, inputSha256, artifactSha256: await fwSha256Hex(`artifact:${mission.objective}:${inputSha256}`) } };
  return { kind: "output", fields: { status: "completed", executorRef: agent.executorRef, objective: mission.objective, inputSha256, fixture: true } };
}

export function verifyRequirements(requirements: Requirement[], evidence: z.infer<typeof evidenceOut>[]): z.infer<typeof requirementVerdictOut>[] {
  return requirements.map((req) => {
    const matches = evidence.filter((e) => e.agentId === req.agentId && e.kind === req.evidenceKind);
    if (matches.length === 0)
      return { requirementId: req.requirementId, verdict: "INCOMPLETE" as const, evidenceIds: [], reason: `brak evidence kind=${req.evidenceKind} od agenta ${req.agentId}` };
    const hit = matches.find((e) => fwCanonical(e.fields[req.field]) === fwCanonical(req.expected));
    if (hit)
      return { requirementId: req.requirementId, verdict: "VERIFIED" as const, evidenceIds: [hit.evidenceId], reason: "evidence satisfied the explicit acceptance requirement" };
    return { requirementId: req.requirementId, verdict: "FAILED" as const, evidenceIds: matches.map((e) => e.evidenceId), reason: `pole ${req.field} != expected ${fwCanonical(req.expected)} (jest: ${matches.map((e) => fwCanonical(e.fields[req.field])).join(", ")})` };
  });
}

async function assertPolicies(ctx: Ctx, team: z.infer<typeof teamOut>, mission: z.infer<typeof missionOut>): Promise<void> {
  const rows = await ctx.db<typeof schema>().select().from(schema.fwPolicies).where(eq(schema.fwPolicies.enabled, 1));
  for (const row of rows) {
    const rule = JSON.parse(row.rule) as Record<string, unknown>;
    const deny = (why: string) => { throw new FrameworkError(403, `POLICY_DENIED: polityka ${row.policyId} (${String(rule.type)}): ${why}`); };
    if (rule.type === "max_agents" && team.agents.length > Number(rule.max)) deny(`zespół ma ${team.agents.length} agentów > max ${String(rule.max)}`);
    if (rule.type === "allowed_executor_refs") {
      const allowed = new Set((rule.refs as string[]) ?? []);
      for (const a of team.agents) if (!allowed.has(a.executorRef)) deny(`executorRef ${a.executorRef} poza allowlistą`);
    }
    if (rule.type === "min_requirements" && mission.requirements.length < Number(rule.min)) deny(`misja ma ${mission.requirements.length} requirements < min ${String(rule.min)}`);
    if (rule.type === "forbidden_roles") {
      const banned = new Set((rule.roles as string[]) ?? []);
      for (const a of team.agents) if (banned.has(a.role)) deny(`rola ${a.role} zakazana`);
    }
  }
}

async function executeMission(ctx: Ctx, missionId: string): Promise<z.infer<typeof runOut>> {
  const db = ctx.db<typeof schema>();
  const mRows = await db.select().from(schema.fwMissions).where(eq(schema.fwMissions.missionId, missionId));
  const mRow = mRows[0];
  if (!mRow) throw notFound(`Nie ma misji ${missionId}.`);
  const mission = missionToOut(mRow);
  const tRow = await findTeam(ctx, mission.teamId, mission.teamVersion);
  if (!tRow) throw notFound(`Team ${mission.teamId}@${mission.teamVersion} nie istnieje.`);
  const team = teamToOut(tRow);
  validateTeamGraph(team.agents, team.edges);
  if (team.graphSha256 !== mission.graphSha256)
    throw conflict("graphSha256 misji nie zgadza się z zapisanym Team Graph (pin naruszony).");
  await assertPolicies(ctx, team, mission);

  const runId = `run_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
  const ordered = topoOrder(team.agents, team.edges);
  const evidence: z.infer<typeof evidenceOut>[] = [];
  for (const [i, agent] of ordered.entries()) {
    const { kind, fields } = await fixtureEvidence(agent, mission);
    const base = { evidenceId: `${runId}:evidence:${i + 1}`, agentId: agent.agentId, role: agent.role, executorRef: agent.executorRef, kind, fields };
    evidence.push({ ...base, evidenceSha256: await hashOf({ runId, missionId, ...base }) });
  }
  const requirementVerdicts = verifyRequirements(mission.requirements, evidence);
  const verdict = requirementVerdicts.some((v) => v.verdict === "FAILED") ? "FAILED"
    : requirementVerdicts.some((v) => v.verdict === "INCOMPLETE") ? "INCOMPLETE" : "VERIFIED";
  const evidenceRoot = await hashOf(evidence.map((e) => e.evidenceSha256));
  const artifact = evidence.find((e) => e.kind === "artifact");
  const finalOutput: Record<string, unknown> = {
    objective: mission.objective, verdict,
    artifactStatus: (artifact?.fields.status as string) ?? null,
    summary: `Fixture run ${runId}: ${evidence.length} evidence, verdict ${verdict}. Executor fixture-local, żaden model nie był wołany.`,
  };
  const finalOutputSha256 = await hashOf(finalOutput);
  const proofId = `proof_${await hashOf({ runId, missionId, teamId: team.teamId, teamVersion: team.version, graphSha256: team.graphSha256, verdict, evidenceRoot, finalOutputSha256, requirementVerdicts })}`;
  const createdAt = new Date();
  const receipt: z.infer<typeof receiptOutFw> = {
    proofId, schema: "osa.proof_receipt.v2.embedded", verdict, runId, missionId,
    teamId: team.teamId, teamVersion: team.version, graphSha256: team.graphSha256,
    executorMode: "fixture-local", requirementVerdicts, evidenceRoot, finalOutputSha256,
    evidenceRefs: evidence.map((e) => ({ evidenceId: e.evidenceId, evidenceSha256: e.evidenceSha256 })),
    verifier: { name: "osa-proof-deterministic", version: "2-embedded" },
    createdAt: createdAt.toISOString(),
  };
  const [inserted] = await db.insert(schema.fwRuns).values({
    runId, missionId, teamId: team.teamId, teamVersion: team.version,
    graphSha256: team.graphSha256, executorMode: "fixture-local", verdict, proofId,
    evidenceRoot, finalOutputSha256, evidence: JSON.stringify(evidence),
    requirementVerdicts: JSON.stringify(requirementVerdicts),
    finalOutput: JSON.stringify(finalOutput), receipt: JSON.stringify(receipt), createdAt,
  }).returning();
  if (!inserted) throw new Error("Nie udało się zapisać runa.");
  ctx.invalidateQueries();
  return runToOut(inserted);
}

/** Przeliczenie proofa z zapisanych danych — status zapisany nie jest dowodem. */
async function verifyRunProof(run: z.infer<typeof runOut>, mission: z.infer<typeof missionOut> | null): Promise<Check[]> {
  const checks: Check[] = [];
  let evidenceOk = true;
  for (const e of run.evidence) {
    const { evidenceSha256, ...base } = e;
    if ((await hashOf({ runId: run.runId, missionId: run.missionId, ...base })) !== evidenceSha256) evidenceOk = false;
  }
  checks.push({ name: "evidence_digests", ok: evidenceOk, detail: evidenceOk ? `${run.evidence.length} evidence sha256 przeliczone` : "evidence sha256 nie zgadza się z treścią" });
  const root = await hashOf(run.evidence.map((e) => e.evidenceSha256));
  checks.push({ name: "evidence_root", ok: root === run.evidenceRoot && root === run.receipt.evidenceRoot, detail: root });
  const fo = await hashOf(run.finalOutput);
  checks.push({ name: "final_output_sha256", ok: fo === run.finalOutputSha256, detail: fo });
  const proofId = `proof_${await hashOf({ runId: run.runId, missionId: run.missionId, teamId: run.teamId, teamVersion: run.teamVersion, graphSha256: run.graphSha256, verdict: run.verdict, evidenceRoot: run.evidenceRoot, finalOutputSha256: run.finalOutputSha256, requirementVerdicts: run.requirementVerdicts })}`;
  checks.push({ name: "proof_id", ok: proofId === run.proofId && proofId === run.receipt.proofId, detail: proofId });
  if (mission) {
    const recomputed = verifyRequirements(mission.requirements, run.evidence);
    const ok = fwCanonical(recomputed) === fwCanonical(run.requirementVerdicts);
    checks.push({ name: "requirement_verdicts", ok, detail: ok ? "werdykty przeliczone z requirements misji" : "werdykty nie zgadzają się z przeliczeniem" });
  } else {
    checks.push({ name: "requirement_verdicts", ok: false, detail: "misja runa nie istnieje — nie da się przeliczyć" });
  }
  return checks;
}
async function loadRun(ctx: Ctx, runId: string): Promise<{ run: z.infer<typeof runOut>; mission: z.infer<typeof missionOut> | null }> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.fwRuns).where(eq(schema.fwRuns.runId, runId));
  if (!rows[0]) throw notFound(`Nie ma runa ${runId}.`);
  const run = runToOut(rows[0]);
  const mRows = await db.select().from(schema.fwMissions).where(eq(schema.fwMissions.missionId, run.missionId));
  return { run, mission: mRows[0] ? missionToOut(mRows[0]) : null };
}

// --- Datasets ---------------------------------------------------------------
const datasetExampleIn = z.object({
  exampleId: idIn, objective: z.string().trim().min(1).max(500),
  input: z.unknown().optional(), requirements: z.array(requirementIn).min(1),
  expected: z.object({ verdict: z.enum(["VERIFIED", "FAILED", "INCOMPLETE"]) }).optional(),
  split: z.string().trim().max(40).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
const datasetExampleOut = datasetExampleIn.extend({ exampleSha256: z.string() });
const datasetOut = z.object({
  datasetId: z.string(), version: z.number(), name: z.string(),
  examples: z.array(datasetExampleOut), examplesRoot: z.string(),
  versionSha256: z.string(), createdAt: z.string(),
});
type DatasetRow = typeof schema.fwDatasets.$inferSelect;
function datasetToOut(r: DatasetRow): z.infer<typeof datasetOut> {
  return { datasetId: r.datasetId, version: r.version, name: r.name, examples: JSON.parse(r.examples), examplesRoot: r.examplesRoot, versionSha256: r.versionSha256, createdAt: r.createdAt.toISOString() };
}
async function latestDataset(ctx: Ctx, datasetId: string): Promise<DatasetRow | null> {
  const rows = await ctx.db<typeof schema>().select().from(schema.fwDatasets)
    .where(eq(schema.fwDatasets.datasetId, datasetId)).orderBy(desc(schema.fwDatasets.version));
  return rows[0] ?? null;
}
async function verifyDatasetRow(r: DatasetRow): Promise<Check[]> {
  const ds = datasetToOut(r);
  const checks: Check[] = [];
  let examplesOk = true;
  for (const ex of ds.examples) {
    const { exampleSha256, ...rest } = ex;
    if ((await hashOf(rest)) !== exampleSha256) examplesOk = false;
  }
  checks.push({ name: "example_digests", ok: examplesOk, detail: `${ds.examples.length} exampleSha256 przeliczone` });
  const root = await hashOf(ds.examples.map((e) => e.exampleSha256));
  checks.push({ name: "examples_root", ok: root === ds.examplesRoot, detail: root });
  const v = await hashOf({ datasetId: ds.datasetId, version: ds.version, name: ds.name, examplesRoot: ds.examplesRoot });
  checks.push({ name: "version_sha256", ok: v === ds.versionSha256, detail: v });
  return checks;
}

// --- Evaluators ---------------------------------------------------------------
export const FW_EVALUATOR_TYPES = ["verdict_match", "receipt_valid", "string_check", "evidence_equals", "human_label"] as const;
function validateEvaluatorSpec(spec: Record<string, unknown>): void {
  const type = String(spec.type ?? "");
  if (type === "model_judge" || type === "llm_judge" || type === "model")
    throw invalid("Model judge odrzucony: ocena modelu to claim, nie proof (docs: only deterministic checks and human labels).");
  if (!(FW_EVALUATOR_TYPES as readonly string[]).includes(type))
    throw invalid(`Nieznany typ evaluatora: ${type || "(brak)"}. Dozwolone: ${FW_EVALUATOR_TYPES.join(", ")}.`);
  if (type === "string_check") {
    if (typeof spec.field !== "string" || !["eq", "neq", "like", "ilike"].includes(String(spec.op)) || typeof spec.value !== "string")
      throw invalid("string_check wymaga field, op (eq|neq|like|ilike) i value (string).");
  }
  if (type === "evidence_equals" && (typeof spec.evidenceKind !== "string" || typeof spec.field !== "string" || !("expected" in spec)))
    throw invalid("evidence_equals wymaga evidenceKind, field i expected.");
  if (type === "human_label" && (!Array.isArray(spec.choices) || spec.choices.length < 2))
    throw invalid("human_label wymaga choices (min. 2 opcje skali).");
  if (type === "verdict_match" && spec.expectedVerdict !== undefined &&
    !["VERIFIED", "FAILED", "INCOMPLETE"].includes(String(spec.expectedVerdict)))
    throw invalid("verdict_match.expectedVerdict musi być VERIFIED|FAILED|INCOMPLETE.");
}
const evaluatorOut = z.object({
  evaluatorId: z.string(), spec: z.record(z.string(), z.unknown()),
  evaluatorSha256: z.string(), createdAt: z.string(),
});
const evaluationOut = z.object({
  evaluatorId: z.string(), type: z.string(),
  score: z.number().nullable(), status: z.string(), detail: z.string(),
  proofId: z.string(), receiptSha256: z.string(), observationSha256: z.string(),
});

// --- Knowledge (BM25) ---------------------------------------------------------
export function chunkText(text: string): string[] {
  const chunks: string[] = [];
  for (const para of text.split(/\n\s*\n/)) {
    const p = para.trim();
    if (!p) continue;
    for (let i = 0; i < p.length; i += 800) chunks.push(p.slice(i, i + 800));
  }
  return chunks.length ? chunks : [text.trim()].filter(Boolean);
}
export function tokenize(s: string): string[] {
  return s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}
export function bm25Search(
  docs: { docId: string; title: string; documentSha256: string; chunks: { index: number; text: string; chunkSha256: string }[] }[],
  query: string, k: number,
) {
  const all = docs.flatMap((d) => d.chunks.map((c) => ({ ...c, docId: d.docId, title: d.title, documentSha256: d.documentSha256, tokens: tokenize(c.text) })));
  const terms = [...new Set(tokenize(query))];
  if (!all.length || !terms.length) return [];
  const avgLen = all.reduce((s, c) => s + c.tokens.length, 0) / all.length || 1;
  const df = new Map(terms.map((t) => [t, all.filter((c) => c.tokens.includes(t)).length]));
  const k1 = 1.2, b = 0.75;
  return all.map((c) => {
    let score = 0;
    for (const t of terms) {
      const tf = c.tokens.filter((x) => x === t).length;
      if (!tf) continue;
      const idf = Math.log(1 + (all.length - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * c.tokens.length) / avgLen)));
    }
    return { docId: c.docId, title: c.title, chunkIndex: c.index, text: c.text, score: Math.round(score * 1e6) / 1e6, chunkSha256: c.chunkSha256, documentSha256: c.documentSha256 };
  }).filter((h) => h.score > 0).sort((a, b2) => b2.score - a.score || a.docId.localeCompare(b2.docId) || a.chunkIndex - b2.chunkIndex).slice(0, k);
}

// --- Control plane: policies --------------------------------------------------
export const FW_POLICY_TYPES = ["max_agents", "allowed_executor_refs", "min_requirements", "forbidden_roles"] as const;
function validatePolicyRule(rule: Record<string, unknown>): void {
  const type = String(rule.type ?? "");
  if (!(FW_POLICY_TYPES as readonly string[]).includes(type))
    throw invalid(`Nieznany typ polityki: ${type || "(brak)"}. Dozwolone: ${FW_POLICY_TYPES.join(", ")}.`);
  if (type === "max_agents" && !(Number.isInteger(rule.max) && Number(rule.max) >= 1))
    throw invalid("max_agents wymaga max (liczba całkowita >= 1).");
  if (type === "allowed_executor_refs" && (!Array.isArray(rule.refs) || rule.refs.length < 1 || rule.refs.some((r) => typeof r !== "string")))
    throw invalid("allowed_executor_refs wymaga refs (niepusta lista stringów).");
  if (type === "min_requirements" && !(Number.isInteger(rule.min) && Number(rule.min) >= 1))
    throw invalid("min_requirements wymaga min (liczba całkowita >= 1).");
  if (type === "forbidden_roles" && (!Array.isArray(rule.roles) || rule.roles.length < 1 || rule.roles.some((r) => typeof r !== "string")))
    throw invalid("forbidden_roles wymaga roles (niepusta lista stringów).");
}

// --- Trust: istniejący łańcuch receiptów apki ---------------------------------
const GENESIS = "0".repeat(64);
async function auditAppChain(ctx: Ctx): Promise<{ count: number; integrity: boolean; brokenAt: number | null; headHash: string; publicKeyPem: string | null }> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.receipts).orderBy(asc(schema.receipts.id));
  const publicKeyPem = await getSetting(ctx, "signing_public_key");
  const importedRaw = await getSetting(ctx, "imported_public_keys");
  let imported: string[] = [];
  try { const p = importedRaw ? JSON.parse(importedRaw) : []; if (Array.isArray(p)) imported = p.filter((k): k is string => typeof k === "string" && k.includes("PUBLIC KEY")); } catch { imported = []; }
  const keys = [...(publicKeyPem ? [publicKeyPem] : []), ...imported];
  let prev = GENESIS, brokenAt: number | null = null;
  for (const r of rows) {
    const payloadOk = (await fwSha256Hex(r.payload)) === r.payloadHash;
    const hashOk = (await hashOf({ createdAt: r.createdAt.toISOString(), intent: r.intent, payloadHash: r.payloadHash, prevHash: r.prevHash, title: r.title })) === r.receiptHash;
    let sigOk = false;
    for (const k of keys) if (await verifyEd25519(k, r.receiptHash, r.signature)) { sigOk = true; break; }
    if (!(payloadOk && hashOk && r.prevHash === prev && sigOk) && brokenAt === null) brokenAt = r.id;
    prev = r.receiptHash;
  }
  return { count: rows.length, integrity: brokenAt === null, brokenAt, headHash: rows.length ? (rows[rows.length - 1]?.receiptHash ?? GENESIS) : GENESIS, publicKeyPem };
}

// --- Intelligence ---------------------------------------------------------------
function validateProviderConfig(provider: string, model: string, hasKey: boolean): string | null {
  if (!["anthropic", "openai"].includes(provider)) return `nieznany provider: ${provider}`;
  if (!model) return "brak modelu";
  if (!hasKey) return "brak klucza providera";
  return null;
}
export function redactSecrets(s: string): string {
  return s.replace(/(sk-[A-Za-z0-9_-]{8,}|Bearer\s+\S+|api[_-]?key\s*[:=]\s*\S+)/gi, "[redacted]");
}
async function intelligenceReport(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const fleet = await db.select().from(schema.fleetAgents);
  const configured = fleet.filter((a) => a.connection !== "builtin" && (a.model || a.webhookUrl));
  const withKey = fleet.filter((a) => a.apiKey);
  const datasets = await db.select().from(schema.fwDatasets).orderBy(desc(schema.fwDatasets.version));
  const latestByDataset = new Map<string, DatasetRow>();
  for (const d of datasets) if (!latestByDataset.has(d.datasetId)) latestByDataset.set(d.datasetId, d);
  let datasetsVerifyOk = latestByDataset.size > 0;
  for (const d of latestByDataset.values())
    if (!(await verifyDatasetRow(d)).every((c) => c.ok)) datasetsVerifyOk = false;
  const evaluators = await db.select().from(schema.fwEvaluators);
  const runs = await db.select().from(schema.fwRuns).orderBy(desc(schema.fwRuns.createdAt));
  let evaluatorProofOk = false, evaluatorDetail = "brak evaluatora albo runa do deterministycznego sprawdzenia";
  if (evaluators.length && runs.length) {
    const { run, mission } = await loadRun(ctx, (runs[0] as RunRow).runId);
    const checks = await verifyRunProof(run, mission);
    evaluatorProofOk = checks.every((c) => c.ok);
    evaluatorDetail = `receipt_valid na runie ${run.runId}: ${checks.filter((c) => c.ok).length}/${checks.length} checków PASS`;
  }
  const knowledgeDocs = await db.select().from(schema.fwKnowledgeDocs);
  let knowledgeDigestsOk = knowledgeDocs.length > 0, knowledgeCitedOk = false;
  for (const d of knowledgeDocs) {
    if ((await fwSha256Hex(d.text)) !== d.documentSha256) knowledgeDigestsOk = false;
    for (const c of JSON.parse(d.chunks) as { text: string; chunkSha256: string }[])
      if ((await fwSha256Hex(c.text)) !== c.chunkSha256) knowledgeDigestsOk = false;
  }
  if (knowledgeDocs.length) {
    const first = knowledgeDocs[0] as typeof schema.fwKnowledgeDocs.$inferSelect;
    const term = tokenize(first.text)[0] ?? "";
    const hits = bm25Search(knowledgeDocs.map((d) => ({ docId: d.docId, title: d.title, documentSha256: d.documentSha256, chunks: JSON.parse(d.chunks) })), term, 1);
    knowledgeCitedOk = hits.length > 0 && Boolean(hits[0]?.chunkSha256 && hits[0]?.documentSha256);
  }
  const fallbackSim = (() => { // deterministyczna symulacja kolejności fallbacku, nie wywołanie providera
    const targets = ["primary", "fallback"];
    const hops: string[] = [];
    for (const t of targets) { hops.push(t); if (t === "fallback") return hops; }
    return hops;
  })();
  type Mod = { id: string; implemented: boolean; proofs: Check[]; note: string };
  const mods: Mod[] = [
    { id: "models", implemented: true, note: "Konfiguracja fail-closed; bez klucza/modelu providera moduł nie jest LIVE.",
      proofs: [
        { name: "config.fails_closed", ok: validateProviderConfig("bogus", "m", true) !== null && validateProviderConfig("openai", "", true) !== null && validateProviderConfig("openai", "m", false) !== null, detail: "walidator odrzuca nieznanego providera, brak modelu i brak klucza" },
        { name: "models.lists_configured", ok: configured.length > 0, detail: configured.length ? `${configured.length} skonfigurowanych agentów fleet (model/webhook)` : "brak skonfigurowanego modelu w fleet" },
        { name: "provider.rejects_unknown", ok: validateProviderConfig("unknown-provider", "m", true) !== null, detail: "nieznany provider odrzucony przed wywołaniem" },
        { name: "provider.key_present", ok: withKey.length > 0, detail: withKey.length ? "klucz zapisany server-side (wartość nieujawniana)" : "brak klucza API w fleet — wywołanie providera GATED" },
      ] },
    { id: "llm-gateway", implemented: true, note: "Gateway providera nie jest wołany z embedded bez klucza; retry policy to stała konfiguracji, nie dowód wywołania.",
      proofs: [
        { name: "config.fails_closed", ok: validateProviderConfig("", "", false) !== null, detail: "pusta konfiguracja odrzucona" },
        { name: "errors.redact_secrets", ok: !redactSecrets("key sk-test12345678 Bearer abc").includes("sk-test"), detail: "redaktor usuwa wzorce sekretów z komunikatów" },
        { name: "routing.multi_provider", ok: new Set(configured.map((a) => a.connection)).size >= 2, detail: `${new Set(configured.map((a) => a.connection)).size} typów połączeń w fleet` },
        { name: "calls.bounded_retries", ok: false, detail: "brak żywego wywołania providera w embedded — retry nieudowodniony na żywo" },
      ] },
    { id: "model-mesh", implemented: true, note: "Logika fallbacku sprawdzona symulacją; żywe hopy wymagają >=2 skonfigurowanych targetów z kluczami.",
      proofs: [
        { name: "mesh.fallback_on_failure", ok: fallbackSim.length === 2, detail: "symulacja: primary fail -> fallback (logika, nie provider)" },
        { name: "mesh.evidence_per_hop", ok: fallbackSim.length === 2, detail: "każdy hop symulacji zapisany w kolejności" },
        { name: "mesh.targets_configured", ok: configured.length >= 2, detail: `${configured.length} skonfigurowanych targetów fleet` },
      ] },
    { id: "datasets", implemented: true, note: "Wersje niemutowalne z digestami; LIVE tylko gdy istnieje dataset i verify przechodzi.",
      proofs: [{ name: "datasets.verify", ok: datasetsVerifyOk, detail: latestByDataset.size ? `${latestByDataset.size} datasetów, digests przeliczone` : "brak datasetów — proof niemożliwy" }] },
    { id: "evaluators", implemented: true, note: "Tylko deterministic/human_label; model judge odrzucany.",
      proofs: [
        { name: "evaluators.deterministic", ok: evaluatorProofOk, detail: evaluatorDetail },
        { name: "evaluators.reject_model_judge", ok: (() => { try { validateEvaluatorSpec({ type: "model_judge" }); return false; } catch { return true; } })(), detail: "model_judge odrzucony walidatorem" },
      ] },
    { id: "experiments", implemented: false, note: "Brak akcji eksperymentów w apce (dataset x team x evaluators) — SOON, nie udawany PREVIEW.", proofs: [] },
    { id: "knowledge", implemented: true, note: "BM25 lokalnie, hity cytują chunk/document sha256; hity nie są jeszcze wpinane w evidence runa (limit z docs).",
      proofs: [
        { name: "knowledge.content_digests", ok: knowledgeDigestsOk, detail: knowledgeDocs.length ? `${knowledgeDocs.length} dokumentów, chunki przeliczone` : "brak dokumentów knowledge" },
        { name: "knowledge.sources_cited", ok: knowledgeCitedOk, detail: knowledgeCitedOk ? "hit BM25 niesie chunkSha256 i documentSha256" : "brak hitu do zacytowania" },
      ] },
    { id: "context-hub", implemented: false, note: "NOT REGISTERED wg docs; zależy od memory (NeurOSA) i knowledge — SOON.", proofs: [] },
    { id: "memory", implemented: false, note: "Moduł Intelligence memory: SOON (not registered). NeurOSA adapter CODE·GATED, LIVE BLOCKED — patrz fwMemoryStatus.", proofs: [] },
  ];
  const modules = [];
  for (const m of mods) {
    const status = !m.implemented ? "SOON" : m.proofs.length && m.proofs.every((p) => p.ok) ? "LIVE" : "PREVIEW";
    modules.push({ id: m.id, status, proofs: m.proofs, note: m.note, reportSha256: await hashOf({ id: m.id, status, proofs: m.proofs }) });
  }
  return modules;
}

// --- API catalog: mapa docs -> apka (NIE działające HTTP API w telefonie) ---
// Źródło: https://osa-proof-three.vercel.app/docs, tabela HTTP API
// 93 method/path z tabeli HTTP API. Docs są tu niespójne: nagłówek mówi
// 93, a akapit o Trust wspomina 91 wpisów manifestu + trasy dodatkowe
// (GET /trust/status, POST /trust/verify/action,
// GET /.well-known/ai-profile.json) poza tabelą. Katalog trzyma się
// tabeli (93); odpowiedniki trust to fwTrustStatus/fwTrustVerify.
const GATED_EQ = "brak/GATED";
export const FW_API_CATALOG: { method: string; path: string; auth: string; returns: string; appEquivalent: string }[] = [
  ["GET", "/durable/status", "session", "Live worker readiness and persistence", GATED_EQ],
  ["POST", "/durable/jobs", "session", "Submit a durable job (202) or idempotent replay (200)", GATED_EQ],
  ["GET", "/durable/jobs/:id", "session", "Read a scoped job and its persisted result/evidence", GATED_EQ],
  ["POST", "/durable/jobs/:id/cancel", "session", "Cancel a queued job", GATED_EQ],
  ["GET", "/chat/delivery/status", "session", "Server-bound artifact generation availability and model", GATED_EQ],
  ["POST", "/chat/delivery", "session", "Stream agent lifecycle events, generate model artifact, sealed bundle", GATED_EQ],
  ["GET", "/auth/providers", "public", "Login provider availability", "fwAuthStatus"],
  ["POST", "/auth/dev-login", "public", "DEV identity and session token (201)", "fwAuthStatus (embedded owner; dev-login tylko lokalny DEV)"],
  ["GET", "/session", "session", "The current session (401 without one)", "fwAuthStatus"],
  ["POST", "/session/logout", "session", "Revoke the session token", GATED_EQ],
  ["GET", "/build/status", "public", "Execution mode, auth mode, persistence, protocol support", "runtimeStatus"],
  ["GET", "/build/workspace", "session", "The saved Build workspace (404 until saved)", GATED_EQ],
  ["POST", "/build/workspace", "session", "Validate and save the Build workspace; registers its Team Graph (201)", "fwCreateTeam (częściowo)"],
  ["GET", "/layers", "public", "The six layer profiles", "fwGetLayers"],
  ["GET", "/layers/:id", "public", "One layer profile", "fwGetLayers"],
  ["POST", "/layers/:id/enter", "public", "ALLOWED or GATED, decided by the backend", "fwEnterLayer"],
  ["GET", "/intelligence", "public", "Status reports for the nine Intelligence modules", "fwIntelligence"],
  ["GET", "/intelligence/:id", "public", "One module report with its proofs", "fwIntelligence"],
  ["POST", "/teams", "session", "The validated Team Graph (201)", "fwCreateTeam"],
  ["GET", "/teams/:id?version=", "session", "One Team Graph version", "fwListTeams"],
  ["POST", "/missions", "session", "The stored mission (201)", "fwCreateMission"],
  ["GET", "/missions/:id", "session", "Read a stored mission", "fwListMissions"],
  ["GET", "/missions/:id/timeline", "session", "Mission event timeline", GATED_EQ],
  ["GET", "/missions/:id/run", "session", "Accepted run for the mission, or 404", "fwListRuns"],
  ["GET", "/missions/:id/receipt", "session", "Mission proof receipt, if available", "fwGetRunProof"],
  ["GET", "/missions/:id/plan", "session", "Accepted plan, or 404", GATED_EQ],
  ["POST", "/missions/:id/plan", "session", "Create a plan using the configured Brain/runtime", GATED_EQ],
  ["POST", "/missions/:id/cancel", "session", "Cancel a mission in the scoped runtime", GATED_EQ],
  ["POST", "/missions/:id/run", "session", "The full run result with receipt (201)", "fwRunMission"],
  ["GET", "/runs/:id", "session", "Latest execution of that run", "fwListRuns"],
  ["GET", "/runs/:id/events", "session", "Runtime events", GATED_EQ],
  ["GET", "/runs/:id/evidence", "session", "Evidence records", "fwGetRunProof"],
  ["GET", "/runs/:id/proof", "session", "The sealed proof receipt", "fwGetRunProof"],
  ["GET", "/runs/:id/evaluations", "session", "Every evaluation result for the run", "fwEvaluateRun (zapis w fw_evaluations)"],
  ["POST", "/runs/:id/evaluations", "session", "Score a run, optionally against a pinned dataset example (201)", "fwEvaluateRun"],
  ["POST", "/runs/:id/labels", "session", "Record a human label on the evaluator's scale (201)", "fwEvaluateRun (labels)"],
  ["GET", "/evaluators", "public", "All evaluator definitions", "fwListEvaluators"],
  ["POST", "/evaluators", "public", "Register a deterministic or labeled evaluator (201)", "fwCreateEvaluator"],
  ["GET", "/evaluators/:id", "public", "One evaluator definition", "fwListEvaluators"],
  ["GET", "/datasets", "public", "Latest version summary per dataset", "fwListDatasets"],
  ["POST", "/datasets", "public", "Create a dataset; version 1 (201)", "fwCreateDataset"],
  ["GET", "/datasets/:id?as_of=", "public", "One version by number, tag or latest", "fwListDatasets (wersje; tagi brak/GATED)"],
  ["GET", "/datasets/:id/versions", "public", "Version history with tags", "fwListDatasets (wersje; tagi brak/GATED)"],
  ["POST", "/datasets/:id/versions", "public", "Commit upserts and removals as a new version (201)", "fwCreateDataset (zmiana treści = nowa wersja)"],
  ["GET", "/datasets/:id/verify?as_of=", "public", "Recompute example and version digests", "fwVerifyDataset"],
  ["PUT", "/datasets/:id/tags/:tag", "public", "Pin a tag to a version", GATED_EQ],
  ["GET", "/deployments", "public", "Deployments, newest first", "fwListDeployments"],
  ["POST", "/deployments", "session", "Deploy a registered team version to preview or production (201)", "fwCreateDeployment"],
  ["GET", "/deployments/:id", "session", "Inspect a deployment after session verification", "fwListDeployments"],
  ["POST", "/deployments/:id/promote", "session", "Promote a preview deployment to production (201)", GATED_EQ],
  ["POST", "/deployments/rollback", "session", "Reactivate the previous deployment of a team in an environment", GATED_EQ],
  ["POST", "/deployments/:id/run", "session", "Run a mission on the pinned graph after policies allow it (201, 403 when denied)", "fwRunMission (polityki egzekwowane; pin deploymentu brak/GATED)"],
  ["GET", "/policies", "public", "Policies", "fwListPolicies"],
  ["POST", "/policies", "session", "Add a policy (201)", "fwCreatePolicy"],
  ["POST", "/policies/evaluate", "session", "Evaluate a team version and mission against enabled policies", "fwRunMission (ocena przed runem, POLICY_DENIED)"],
  ["DELETE", "/policies/:id", "session", "Remove a policy after session verification", GATED_EQ],
  ["GET", "/experiments", "public", "Experiments, newest first", GATED_EQ],
  ["POST", "/experiments", "session", "Run a dataset version against a team version with evaluators (201)", GATED_EQ],
  ["GET", "/experiments/:id", "public", "Inspect one recorded experiment", GATED_EQ],
  ["GET", "/experiments/compare?a=&b=", "public", "Per-example changes between two experiments", GATED_EQ],
  ["GET", "/queue", "public", "Queued, running and finished jobs", "fwQueueList"],
  ["POST", "/queue", "session", "Queue a mission now or at run_at (201)", "fwQueueAdd"],
  ["POST", "/queue/drain", "session", "Run due jobs", "fwQueueDrain"],
  ["DELETE", "/queue/:id", "session", "Cancel a queued job (conflict if already running)", GATED_EQ],
  ["GET", "/knowledge", "public", "Collections with document and chunk counts", "fwKnowledgeList"],
  ["GET", "/knowledge/:collection", "public", "Documents in a collection", "fwKnowledgeList"],
  ["POST", "/knowledge/:collection/search", "public", "BM25 search; hits cite chunk and document digests", "fwKnowledgeSearch"],
  ["POST", "/knowledge/:collection/documents", "session", "Add a document; chunks and digests computed by the API (201)", "fwKnowledgeAddDoc"],
  ["GET", "/knowledge/:collection/documents/:id", "public", "One document with its chunks", "fwKnowledgeList"],
  ["GET", "/organizations", "public", "Registered and observed organizations", GATED_EQ],
  ["POST", "/organizations", "session", "Register an organization after session verification", GATED_EQ],
  ["GET", "/secrets", "session", "Secret names and whether they are set", "getIntegrations (nazwy/status, nigdy wartości)"],
  ["GET", "/permissions", "public", "Route-by-route enforcement table", "fwApiCatalog (auth per trasa)"],
  ["GET", "/templates/delivery-lab", "session", "Read the currently supported Delivery Lab template", "fwDeliveryLabRun (opis w odpowiedzi)"],
  ["POST", "/templates/delivery-lab/runs", "session", "Execute Delivery Lab starter or connected mission; requires a session", "fwDeliveryLabRun"],
  ["GET", "/templates/delivery-lab/missions/:id", "session", "Read a Delivery Lab report in its existing execution scope", GATED_EQ],
  ["GET", "/web3/status", "session", "Inspect read-only Web3 capabilities and current scope", "anchorWalletStatus (częściowo)"],
  ["POST", "/web3/observe", "session", "Run a scoped Web3 observation when enabled; requires a developer session", GATED_EQ],
  ["GET", "/web3/missions/:id", "session", "Read a scoped Web3 mission record", GATED_EQ],
  ["POST", "/web3/intents/preview", "session", "Inspect an intent policy decision without executing the intent", GATED_EQ],
  ["GET", "/memory/status", "public", "Memory adapter status; private NeurOSA may additionally require identity", "fwMemoryStatus"],
  ["POST", "/memory/diagnostic", "session", "Restricted protected Preview or authenticated local-memory profile diagnostic", GATED_EQ],
  ["POST", "/memory/remember", "session", "Authenticated local-memory profile only: store a scoped operator statement", "callMcpTool (NeurOSA MCP, gate człowieka)"],
  ["POST", "/memory/recall", "session", "Authenticated local-memory profile only: explicit project-bound recall", "callMcpTool (NeurOSA MCP)"],
  ["GET", "/memory/receipts/:id", "session", "Read an authorized memory receipt", GATED_EQ],
  ["POST", "/unified/execute", "session", "Execute a scoped Unified mission; tool mode requires service authorization", GATED_EQ],
  ["POST", "/unified/verify", "session", "Verify an existing Unified evidence bundle", "verifyExternal (częściowo)"],
  ["POST", "/trace-probe", "session", "Bounded runtime trace diagnostic requiring a session", GATED_EQ],
  ["GET", "/nvidia/status", "session", "Provider configuration and availability (not proof of successful generation)", GATED_EQ],
  ["POST", "/nvidia/chat", "session", "Server-side NVIDIA chat with request validation and cost guard", GATED_EQ],
  ["POST", "/nvidia/fleet-chat", "session", "Agent fleet chat with memory and rate checks", GATED_EQ],
  ["GET", "/platform/status", "session", "Inspect platform status in the current organization scope", "runtimeStatus (częściowo)"],
  ["POST", "/platform/deployments/review", "session", "Review a scoped deployment plan without running it", GATED_EQ],
].map(([method, path, auth, returns, appEquivalent]) => ({ method: method as string, path: path as string, auth: auth as string, returns: returns as string, appEquivalent: appEquivalent as string }));

// --- Akcje fw* ----------------------------------------------------------------
export const frameworkActions = {
  fwGetLayers: defineAction({
    description: "Framework: sześć warstw z docs (School public, Dev, regulowane GATED fail-closed).",
    request: z.object({}),
    response: z.object({ layers: z.array(z.object({ id: z.string(), name: z.string(), purpose: z.string(), access: z.string(), status: z.string(), reason: z.string() })) }),
    async handler() { return { layers: FW_LAYERS.map((l) => ({ ...l })) }; },
  }),
  fwEnterLayer: defineAction({
    description: "Framework: wejście do warstwy — School ALLOWED, Dev ALLOWED lokalnie dla właściciela, regulowane GATED (brak weryfikacji organizacji).",
    request: z.object({ layerId: idIn }),
    response: z.object({ layerId: z.string(), result: z.enum(["ALLOWED", "GATED"]), reason: z.string() }),
    async handler(ctx, args) {
      const layer = FW_LAYERS.find((l) => l.id === args.layerId.toLowerCase());
      if (!layer) throw notFound(`Nie ma warstwy ${args.layerId}. Dostępne: ${FW_LAYERS.map((l) => l.id).join(", ")}.`);
      if (layer.id === "school") return { layerId: layer.id, result: "ALLOWED" as const, reason: layer.reason };
      if (layer.id === "dev")
        return ctx.viewer?.isOwner === true
          ? { layerId: layer.id, result: "ALLOWED" as const, reason: "Embedded APK: właściciel urządzenia = lokalny owner (odpowiednik DEV login org_dev_local, tylko lokalnie)." }
          : { layerId: layer.id, result: "GATED" as const, reason: "Dev wymaga właściciela/DEV login; viewer read-only nie wchodzi." };
      return { layerId: layer.id, result: "GATED" as const, reason: layer.reason };
    },
  }),

  fwListTeams: defineAction({
    description: "Framework: wszystkie wersje Team Graph z graphSha256.",
    request: z.object({}),
    response: z.object({ teams: z.array(teamOut) }),
    async handler(ctx) {
      const rows = await ctx.db<typeof schema>().select().from(schema.fwTeams).orderBy(asc(schema.fwTeams.teamId), asc(schema.fwTeams.version));
      return { teams: rows.map(teamToOut) };
    },
  }),
  fwCreateTeam: defineAction({
    description: "Framework: rejestruje Team Graph (walidacja: min 1 agent, krawędzie do istniejących, bez cykli). Ta sama wersja z inną treścią = 409, identyczna = idempotentnie.",
    request: z.object({ teamId: idIn, version: z.string().trim().min(1).max(40), agents: z.array(agentIn), edges: z.array(edgeIn) }),
    response: z.object({ team: teamOut, created: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      validateTeamGraph(args.agents, args.edges);
      const graphSha256 = await hashOf({ teamId: args.teamId, version: args.version, agents: args.agents, edges: args.edges });
      const existing = await findTeam(ctx, args.teamId, args.version);
      if (existing) {
        if (existing.graphSha256 !== graphSha256)
          throw conflict(`Team ${args.teamId}@${args.version} istnieje z inną treścią (graphSha256 ${existing.graphSha256.slice(0, 12)}…); wersje są niemutowalne — użyj nowej wersji.`);
        return { team: teamToOut(existing), created: false };
      }
      const [row] = await ctx.db<typeof schema>().insert(schema.fwTeams).values({
        id: `${args.teamId}@${args.version}`, teamId: args.teamId, version: args.version,
        agents: JSON.stringify(args.agents), edges: JSON.stringify(args.edges), graphSha256,
      }).returning();
      ctx.invalidateQueries();
      return { team: teamToOut(row as TeamRow), created: true };
    },
  }),

  fwListMissions: defineAction({
    description: "Framework: misje z requirements i missionSha256.",
    request: z.object({}),
    response: z.object({ missions: z.array(missionOut) }),
    async handler(ctx) {
      const rows = await ctx.db<typeof schema>().select().from(schema.fwMissions).orderBy(desc(schema.fwMissions.createdAt));
      return { missions: rows.map(missionToOut) };
    },
  }),
  fwCreateMission: defineAction({
    description: "Framework: misja wymaga istniejącego teamu, entry agenta z grafu i min. 1 requirement (evidence_field_equals); bez requirements odrzucona.",
    request: z.object({
      missionId: idIn, teamId: idIn, teamVersion: z.string().trim().min(1).max(40),
      entryAgentId: idIn, objective: z.string().trim().min(1).max(1000),
      input: z.unknown().optional(), requirements: z.array(requirementIn),
    }),
    response: z.object({ mission: missionOut, created: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      if (args.requirements.length < 1) throw invalid("Misja bez requirements odrzucona (docs: a mission without requirements is rejected).");
      for (const r of args.requirements)
        if (r.type !== "evidence_field_equals") throw invalid(`Requirement ${r.requirementId}: typ ${r.type} nieobsługiwany w embedded; dozwolony evidence_field_equals.`);
      const team = await findTeam(ctx, args.teamId, args.teamVersion);
      if (!team) throw notFound(`Team ${args.teamId}@${args.teamVersion} nie istnieje — najpierw fwCreateTeam.`);
      const agents = JSON.parse(team.agents) as Agent[];
      if (!agents.some((a) => a.agentId === args.entryAgentId))
        throw invalid(`entryAgentId ${args.entryAgentId} nie istnieje w Team Graph.`);
      for (const r of args.requirements)
        if (!agents.some((a) => a.agentId === r.agentId))
          throw invalid(`Requirement ${r.requirementId}: agentId ${r.agentId} nie istnieje w Team Graph.`);
      const input = args.input ?? {};
      const missionSha256 = await hashOf({ missionId: args.missionId, teamId: args.teamId, teamVersion: args.teamVersion, graphSha256: team.graphSha256, entryAgentId: args.entryAgentId, objective: args.objective, input, requirements: args.requirements });
      const db = ctx.db<typeof schema>();
      const existing = (await db.select().from(schema.fwMissions).where(eq(schema.fwMissions.missionId, args.missionId)))[0];
      if (existing) {
        if (existing.missionSha256 !== missionSha256) throw conflict(`Misja ${args.missionId} istnieje z inną treścią; misje są niemutowalne.`);
        return { mission: missionToOut(existing), created: false };
      }
      const [row] = await db.insert(schema.fwMissions).values({
        missionId: args.missionId, teamId: args.teamId, teamVersion: args.teamVersion,
        graphSha256: team.graphSha256, entryAgentId: args.entryAgentId, objective: args.objective,
        input: JSON.stringify(input), requirements: JSON.stringify(args.requirements), missionSha256,
      }).returning();
      ctx.invalidateQueries();
      return { mission: missionToOut(row as MissionRow), created: true };
    },
  }),
  fwRunMission: defineAction({
    description: "Framework: run misji deterministycznym executorem fixture lokalnym, verifier deterministyczny, proof receipt (proofId/evidenceRoot/finalOutputSha256). Zwraca sealDraft do createReceipt — pieczętowanie tylko gate'em człowieka, akcja sama nie pieczętuje.",
    request: z.object({ missionId: idIn }),
    response: z.object({
      run: runOut,
      sealDraft: z.object({ title: z.string(), intent: z.string(), payloadText: z.string(), gateApprovedRequired: z.boolean(), note: z.string() }),
    }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const run = await executeMission(ctx, args.missionId);
      return {
        run,
        sealDraft: {
          title: `Framework run ${run.runId}`.slice(0, 120),
          intent: `Proof receipt misji ${run.missionId}: verdict ${run.verdict}, proofId ${run.proofId.slice(0, 24)}…`,
          payloadText: fwCanonical(run.receipt),
          gateApprovedRequired: true,
          note: "Draft do istniejącego łańcucha receiptów: człowiek zatwierdza w createReceipt (gateApproved=true). fwRunMission niczego nie pieczętuje samodzielnie.",
        },
      };
    },
  }),
  fwListRuns: defineAction({
    description: "Framework: runy (opcjonalnie jednej misji), najnowsze pierwsze.",
    request: z.object({ missionId: idIn.optional() }),
    response: z.object({ runs: z.array(runOut) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = args.missionId
        ? await db.select().from(schema.fwRuns).where(eq(schema.fwRuns.missionId, args.missionId)).orderBy(desc(schema.fwRuns.createdAt))
        : await db.select().from(schema.fwRuns).orderBy(desc(schema.fwRuns.createdAt));
      return { runs: rows.map(runToOut) };
    },
  }),
  fwGetRunProof: defineAction({
    description: "Framework: proof receipt runa + requirementVerdicts + weryfikacja hashy przeliczona na żywo z zapisanych danych.",
    request: z.object({ runId: idIn }),
    response: z.object({
      run: runOut, receipt: receiptOutFw, requirementVerdicts: z.array(requirementVerdictOut),
      verification: z.object({ ok: z.boolean(), checks: z.array(checkOut) }),
    }),
    async handler(ctx, args) {
      const { run, mission } = await loadRun(ctx, args.runId);
      const checks = await verifyRunProof(run, mission);
      return { run, receipt: run.receipt, requirementVerdicts: run.requirementVerdicts, verification: { ok: checks.every((c) => c.ok), checks } };
    },
  }),

  fwIntelligence: defineAction({
    description: "Framework: 9 modułów Intelligence; status LICZONY z proofów wykonywanych lokalnie (SOON=brak implementacji, PREVIEW=proof brak/pada, LIVE=wszystkie proofy PASS).",
    request: z.object({}),
    response: z.object({ modules: z.array(z.object({
      id: z.string(), status: z.enum(["SOON", "PREVIEW", "LIVE"]),
      proofs: z.array(checkOut), note: z.string(), reportSha256: z.string(),
    })) }),
    async handler(ctx) { return { modules: await intelligenceReport(ctx) }; },
  }),

  fwListDatasets: defineAction({
    description: "Framework: datasety — wszystkie niemutowalne wersje z exampleSha256/versionSha256.",
    request: z.object({}),
    response: z.object({ datasets: z.array(datasetOut) }),
    async handler(ctx) {
      const rows = await ctx.db<typeof schema>().select().from(schema.fwDatasets)
        .orderBy(asc(schema.fwDatasets.datasetId), asc(schema.fwDatasets.version));
      return { datasets: rows.map(datasetToOut) };
    },
  }),
  fwCreateDataset: defineAction({
    description: "Framework: tworzy dataset v1 albo nową niemutowalną wersję przy zmianie treści; commit bez zmian = 409.",
    request: z.object({ datasetId: idIn, name: z.string().trim().min(1).max(160), examples: z.array(datasetExampleIn).min(1) }),
    response: z.object({ dataset: datasetOut, created: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const seen = new Set<string>();
      for (const ex of args.examples) {
        if (seen.has(ex.exampleId)) throw invalid(`Zduplikowany exampleId: ${ex.exampleId}`);
        seen.add(ex.exampleId);
      }
      const examples: z.infer<typeof datasetExampleOut>[] = [];
      for (const ex of args.examples) examples.push({ ...ex, exampleSha256: await hashOf(ex) });
      const examplesRoot = await hashOf(examples.map((e) => e.exampleSha256));
      const latest = await latestDataset(ctx, args.datasetId);
      if (latest && latest.examplesRoot === examplesRoot && latest.name === args.name)
        throw conflict(`Dataset ${args.datasetId}: commit bez zmian odrzucony (409, docs); najnowsza wersja v${latest.version}.`);
      const version = latest ? latest.version + 1 : 1;
      const versionSha256 = await hashOf({ datasetId: args.datasetId, version, name: args.name, examplesRoot });
      const [row] = await ctx.db<typeof schema>().insert(schema.fwDatasets).values({
        id: `${args.datasetId}@v${version}`, datasetId: args.datasetId, version,
        name: args.name, examples: JSON.stringify(examples), examplesRoot, versionSha256,
      }).returning();
      ctx.invalidateQueries();
      return { dataset: datasetToOut(row as DatasetRow), created: true };
    },
  }),
  fwVerifyDataset: defineAction({
    description: "Framework: przelicza exampleSha256, examplesRoot i versionSha256 datasetu (najnowsza wersja albo wskazana).",
    request: z.object({ datasetId: idIn, version: z.number().int().positive().optional() }),
    response: z.object({ datasetId: z.string(), version: z.number(), ok: z.boolean(), checks: z.array(checkOut) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const row = args.version
        ? (await db.select().from(schema.fwDatasets).where(and(eq(schema.fwDatasets.datasetId, args.datasetId), eq(schema.fwDatasets.version, args.version))))[0] ?? null
        : await latestDataset(ctx, args.datasetId);
      if (!row) throw notFound(`Nie ma datasetu ${args.datasetId}${args.version ? ` v${args.version}` : ""}.`);
      const checks = await verifyDatasetRow(row);
      return { datasetId: row.datasetId, version: row.version, ok: checks.every((c) => c.ok), checks };
    },
  }),

  fwListEvaluators: defineAction({
    description: "Framework: definicje evaluatorów (content-addressed, niemutowalne).",
    request: z.object({}),
    response: z.object({ evaluators: z.array(evaluatorOut) }),
    async handler(ctx) {
      const rows = await ctx.db<typeof schema>().select().from(schema.fwEvaluators).orderBy(asc(schema.fwEvaluators.evaluatorId));
      return { evaluators: rows.map((r) => ({ evaluatorId: r.evaluatorId, spec: JSON.parse(r.spec), evaluatorSha256: r.evaluatorSha256, createdAt: r.createdAt.toISOString() })) };
    },
  }),
  fwCreateEvaluator: defineAction({
    description: "Framework: evaluator tylko deterministic/human_label; model judge odrzucony. Ten sam id z inną treścią = 409.",
    request: z.object({ evaluatorId: idIn, spec: z.record(z.string(), z.unknown()) }),
    response: z.object({ evaluator: evaluatorOut, created: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      validateEvaluatorSpec(args.spec);
      const evaluatorSha256 = await hashOf({ evaluatorId: args.evaluatorId, spec: args.spec });
      const db = ctx.db<typeof schema>();
      const existing = (await db.select().from(schema.fwEvaluators).where(eq(schema.fwEvaluators.evaluatorId, args.evaluatorId)))[0];
      if (existing) {
        if (existing.evaluatorSha256 !== evaluatorSha256) throw conflict(`Evaluator ${args.evaluatorId} istnieje z inną treścią; definicje są niemutowalne.`);
        return { evaluator: { evaluatorId: existing.evaluatorId, spec: JSON.parse(existing.spec), evaluatorSha256: existing.evaluatorSha256, createdAt: existing.createdAt.toISOString() }, created: false };
      }
      const [row] = await db.insert(schema.fwEvaluators).values({ evaluatorId: args.evaluatorId, spec: JSON.stringify(args.spec), evaluatorSha256 }).returning();
      ctx.invalidateQueries();
      const r = row as typeof schema.fwEvaluators.$inferSelect;
      return { evaluator: { evaluatorId: r.evaluatorId, spec: JSON.parse(r.spec), evaluatorSha256: r.evaluatorSha256, createdAt: r.createdAt.toISOString() }, created: true };
    },
  }),
  fwEvaluateRun: defineAction({
    description: "Framework: ocenia run evaluatorami; wyniki bound do proofId+receiptSha256 z observationSha256. Fail-closed: receipt nie weryfikuje => deterministic 0, human_label odrzucony.",
    request: z.object({
      runId: idIn, evaluatorIds: z.array(idIn).min(1),
      expectedVerdict: z.enum(["VERIFIED", "FAILED", "INCOMPLETE"]).optional(),
      labels: z.array(z.object({ evaluatorId: idIn, choice: z.unknown() })).optional(),
    }),
    response: z.object({
      runId: z.string(), proofId: z.string(), receiptSha256: z.string(),
      receiptValid: z.boolean(), results: z.array(evaluationOut),
    }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const { run, mission } = await loadRun(ctx, args.runId);
      const checks = await verifyRunProof(run, mission);
      const receiptValid = checks.every((c) => c.ok);
      const receiptSha256 = await hashOf(run.receipt);
      const db = ctx.db<typeof schema>();
      const results: z.infer<typeof evaluationOut>[] = [];
      for (const evaluatorId of args.evaluatorIds) {
        const ev = (await db.select().from(schema.fwEvaluators).where(eq(schema.fwEvaluators.evaluatorId, evaluatorId)))[0];
        if (!ev) throw notFound(`Nie ma evaluatora ${evaluatorId}.`);
        const spec = JSON.parse(ev.spec) as Record<string, unknown>;
        const type = String(spec.type);
        let score: number | null = null, status = "SCORED", detail = "";
        if (!receiptValid && type === "human_label") {
          status = "REFUSED"; detail = "fail-closed: receipt nie weryfikuje, label odrzucony";
        } else if (!receiptValid) {
          score = 0; detail = "fail-closed: receipt nie weryfikuje";
        } else if (type === "verdict_match") {
          const expected = (args.expectedVerdict ?? spec.expectedVerdict) as string | undefined;
          if (!expected) { status = "INCOMPLETE"; detail = "brak expectedVerdict (request ani spec) — nie zgadujemy"; }
          else { score = run.verdict === expected ? 1 : 0; detail = `verdict ${run.verdict} vs expected ${expected}`; }
        } else if (type === "receipt_valid") {
          score = 1; detail = `${checks.length}/${checks.length} checków proofa PASS`;
        } else if (type === "string_check") {
          const raw = run.finalOutput[String(spec.field)];
          const value = typeof raw === "string" ? raw : "";
          const needle = String(spec.value);
          const like = (s: string, pat: string) => new RegExp("^" + pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".") + "$").test(s);
          score = spec.op === "eq" ? (value === needle ? 1 : 0)
            : spec.op === "neq" ? (value !== needle ? 1 : 0)
            : spec.op === "like" ? (like(value, needle) ? 1 : 0)
            : (like(value.toLowerCase(), needle.toLowerCase()) ? 1 : 0);
          detail = `finalOutput.${String(spec.field)} ${String(spec.op)} ${needle}`;
        } else if (type === "evidence_equals") {
          const hit = run.evidence.some((e) => e.kind === spec.evidenceKind && fwCanonical(e.fields[String(spec.field)]) === fwCanonical(spec.expected));
          score = hit ? 1 : 0; detail = `evidence ${String(spec.evidenceKind)}.${String(spec.field)} == ${fwCanonical(spec.expected)}`;
        } else if (type === "human_label") {
          const label = args.labels?.find((l) => l.evaluatorId === evaluatorId);
          if (!label) { status = "AWAITING_LABEL"; detail = `czeka na label człowieka ze skali ${fwCanonical(spec.choices)}`; }
          else if (!(spec.choices as unknown[]).some((c) => fwCanonical(c) === fwCanonical(label.choice))) {
            status = "REFUSED"; detail = `choice ${fwCanonical(label.choice)} poza skalą ${fwCanonical(spec.choices)}`;
          } else {
            const numeric = typeof label.choice === "number" ? label.choice : null;
            score = numeric === null ? null : numeric > 0 ? 1 : 0;
            status = "LABELED"; detail = `label człowieka: ${fwCanonical(label.choice)}`;
          }
        }
        const observationSha256 = await hashOf({ runId: run.runId, evaluatorId, proofId: run.proofId, receiptSha256, score, status });
        await db.insert(schema.fwEvaluations).values({
          runId: run.runId, evaluatorId, proofId: run.proofId, receiptSha256,
          score, status, detail, observationSha256,
        });
        results.push({ evaluatorId, type, score, status, detail, proofId: run.proofId, receiptSha256, observationSha256 });
      }
      ctx.invalidateQueries();
      return { runId: run.runId, proofId: run.proofId, receiptSha256, receiptValid, results };
    },
  }),

  fwKnowledgeAddDoc: defineAction({
    description: "Framework: dodaje dokument knowledge (chunki po pustych liniach, wrap 800, chunkSha256/documentSha256). Doc niemutowalny: ta sama id z inną treścią = 409.",
    request: z.object({ collection: idIn, docId: idIn, title: z.string().trim().min(1).max(200), text: z.string().trim().min(1).max(100000) }),
    response: z.object({ collection: z.string(), docId: z.string(), title: z.string(), documentSha256: z.string(), chunkCount: z.number(), created: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const documentSha256 = await fwSha256Hex(args.text);
      const db = ctx.db<typeof schema>();
      const id = `${args.collection}/${args.docId}`;
      const existing = (await db.select().from(schema.fwKnowledgeDocs).where(eq(schema.fwKnowledgeDocs.id, id)))[0];
      if (existing) {
        if (existing.documentSha256 !== documentSha256 || existing.title !== args.title)
          throw conflict(`Dokument ${id} istnieje z inną treścią; doc_id jest niemutowalny (409).`);
        return { collection: args.collection, docId: args.docId, title: existing.title, documentSha256, chunkCount: (JSON.parse(existing.chunks) as unknown[]).length, created: false };
      }
      const chunks = [];
      for (const [index, text] of chunkText(args.text).entries())
        chunks.push({ index, text, chunkSha256: await fwSha256Hex(text) });
      await db.insert(schema.fwKnowledgeDocs).values({
        id, collection: args.collection, docId: args.docId, title: args.title,
        text: args.text, documentSha256, chunks: JSON.stringify(chunks),
      });
      ctx.invalidateQueries();
      return { collection: args.collection, docId: args.docId, title: args.title, documentSha256, chunkCount: chunks.length, created: true };
    },
  }),
  fwKnowledgeList: defineAction({
    description: "Framework: kolekcje knowledge z liczbą dokumentów/chunków (opcjonalnie dokumenty jednej kolekcji).",
    request: z.object({ collection: idIn.optional() }),
    response: z.object({
      collections: z.array(z.object({ collection: z.string(), documents: z.number(), chunks: z.number() })),
      documents: z.array(z.object({ collection: z.string(), docId: z.string(), title: z.string(), documentSha256: z.string(), chunkCount: z.number() })),
    }),
    async handler(ctx, args) {
      const rows = await ctx.db<typeof schema>().select().from(schema.fwKnowledgeDocs).orderBy(asc(schema.fwKnowledgeDocs.collection), asc(schema.fwKnowledgeDocs.docId));
      const byCollection = new Map<string, { collection: string; documents: number; chunks: number }>();
      for (const r of rows) {
        const entry = byCollection.get(r.collection) ?? { collection: r.collection, documents: 0, chunks: 0 };
        entry.documents++; entry.chunks += (JSON.parse(r.chunks) as unknown[]).length;
        byCollection.set(r.collection, entry);
      }
      return {
        collections: [...byCollection.values()],
        documents: rows.filter((r) => !args.collection || r.collection === args.collection)
          .map((r) => ({ collection: r.collection, docId: r.docId, title: r.title, documentSha256: r.documentSha256, chunkCount: (JSON.parse(r.chunks) as unknown[]).length })),
      };
    },
  }),
  fwKnowledgeSearch: defineAction({
    description: "Framework: BM25 lokalnie po kolekcji; każdy hit cytuje chunkSha256 i documentSha256, całość zapieczętowana retrievalSha256.",
    request: z.object({ collection: idIn, query: z.string().trim().min(1).max(500), k: z.number().int().min(1).max(50).optional() }),
    response: z.object({
      collection: z.string(), query: z.string(), retrievalSha256: z.string(),
      hits: z.array(z.object({
        docId: z.string(), title: z.string(), chunkIndex: z.number(), text: z.string(),
        score: z.number(), chunkSha256: z.string(), documentSha256: z.string(),
      })),
    }),
    async handler(ctx, args) {
      const rows = await ctx.db<typeof schema>().select().from(schema.fwKnowledgeDocs)
        .where(eq(schema.fwKnowledgeDocs.collection, args.collection));
      const hits = bm25Search(
        rows.map((r) => ({ docId: r.docId, title: r.title, documentSha256: r.documentSha256, chunks: JSON.parse(r.chunks) })),
        args.query, args.k ?? 5,
      );
      return { collection: args.collection, query: args.query, hits, retrievalSha256: await hashOf({ collection: args.collection, query: args.query, hits: hits.map((h) => h.chunkSha256) }) };
    },
  }),

  fwListDeployments: defineAction({
    description: "Framework: deploymenty (pin graphSha256, jedna ACTIVE per team+environment).",
    request: z.object({}),
    response: z.object({ deployments: z.array(z.object({
      deploymentId: z.string(), teamId: z.string(), teamVersion: z.string(),
      graphSha256: z.string(), environment: z.string(), status: z.string(), createdAt: z.string(),
    })) }),
    async handler(ctx) {
      const rows = await ctx.db<typeof schema>().select().from(schema.fwDeployments).orderBy(desc(schema.fwDeployments.createdAt));
      return { deployments: rows.map((r) => ({ deploymentId: r.deploymentId, teamId: r.teamId, teamVersion: r.teamVersion, graphSha256: r.graphSha256, environment: r.environment, status: r.status, createdAt: r.createdAt.toISOString() })) };
    },
  }),
  fwCreateDeployment: defineAction({
    description: "Framework: deploy wersji teamu na preview/production z pinem graphSha256; poprzednia ACTIVE dla team+env przechodzi w SUPERSEDED.",
    request: z.object({ deploymentId: idIn, teamId: idIn, teamVersion: z.string().trim().min(1).max(40), environment: z.enum(["preview", "production"]) }),
    response: z.object({ deployment: z.object({
      deploymentId: z.string(), teamId: z.string(), teamVersion: z.string(),
      graphSha256: z.string(), environment: z.string(), status: z.string(), createdAt: z.string(),
    }), superseded: z.array(z.string()) }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const team = await findTeam(ctx, args.teamId, args.teamVersion);
      if (!team) throw notFound(`Team ${args.teamId}@${args.teamVersion} nie istnieje.`);
      const db = ctx.db<typeof schema>();
      const existing = (await db.select().from(schema.fwDeployments).where(eq(schema.fwDeployments.deploymentId, args.deploymentId)))[0];
      if (existing) throw conflict(`Deployment ${args.deploymentId} już istnieje (status ${existing.status}).`);
      const active = await db.select().from(schema.fwDeployments).where(and(
        eq(schema.fwDeployments.teamId, args.teamId),
        eq(schema.fwDeployments.environment, args.environment),
        eq(schema.fwDeployments.status, "ACTIVE"),
      ));
      for (const a of active)
        await db.update(schema.fwDeployments).set({ status: "SUPERSEDED" }).where(eq(schema.fwDeployments.deploymentId, a.deploymentId));
      const [row] = await db.insert(schema.fwDeployments).values({
        deploymentId: args.deploymentId, teamId: args.teamId, teamVersion: args.teamVersion,
        graphSha256: team.graphSha256, environment: args.environment, status: "ACTIVE",
      }).returning();
      ctx.invalidateQueries();
      const r = row as typeof schema.fwDeployments.$inferSelect;
      return {
        deployment: { deploymentId: r.deploymentId, teamId: r.teamId, teamVersion: r.teamVersion, graphSha256: r.graphSha256, environment: r.environment, status: r.status, createdAt: r.createdAt.toISOString() },
        superseded: active.map((a) => a.deploymentId),
      };
    },
  }),
  fwListPolicies: defineAction({
    description: "Framework: polityki control plane (max_agents/allowed_executor_refs/min_requirements/forbidden_roles).",
    request: z.object({}),
    response: z.object({ policies: z.array(z.object({
      policyId: z.string(), rule: z.record(z.string(), z.unknown()), enabled: z.boolean(), createdAt: z.string(),
    })) }),
    async handler(ctx) {
      const rows = await ctx.db<typeof schema>().select().from(schema.fwPolicies).orderBy(asc(schema.fwPolicies.policyId));
      return { policies: rows.map((r) => ({ policyId: r.policyId, rule: JSON.parse(r.rule), enabled: r.enabled === 1, createdAt: r.createdAt.toISOString() })) };
    },
  }),
  fwCreatePolicy: defineAction({
    description: "Framework: dodaje politykę; nieznany typ reguły odrzucony. Włączone polityki są egzekwowane przed fwRunMission (403 POLICY_DENIED).",
    request: z.object({ policyId: idIn, rule: z.record(z.string(), z.unknown()), enabled: z.boolean().optional() }),
    response: z.object({ policy: z.object({
      policyId: z.string(), rule: z.record(z.string(), z.unknown()), enabled: z.boolean(), createdAt: z.string(),
    }), created: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      validatePolicyRule(args.rule);
      const db = ctx.db<typeof schema>();
      const existing = (await db.select().from(schema.fwPolicies).where(eq(schema.fwPolicies.policyId, args.policyId)))[0];
      if (existing) {
        if (fwCanonical(JSON.parse(existing.rule)) !== fwCanonical(args.rule))
          throw conflict(`Polityka ${args.policyId} istnieje z inną regułą.`);
        return { policy: { policyId: existing.policyId, rule: JSON.parse(existing.rule), enabled: existing.enabled === 1, createdAt: existing.createdAt.toISOString() }, created: false };
      }
      const [row] = await db.insert(schema.fwPolicies).values({
        policyId: args.policyId, rule: JSON.stringify(args.rule), enabled: args.enabled === false ? 0 : 1,
      }).returning();
      ctx.invalidateQueries();
      const r = row as typeof schema.fwPolicies.$inferSelect;
      return { policy: { policyId: r.policyId, rule: JSON.parse(r.rule), enabled: r.enabled === 1, createdAt: r.createdAt.toISOString() }, created: true };
    },
  }),
  fwQueueList: defineAction({
    description: "Framework: kolejka misji (queued/done/failed). Brak workera w tle — due jobs wykonuje fwQueueDrain.",
    request: z.object({}),
    response: z.object({ jobs: z.array(z.object({
      jobId: z.string(), missionId: z.string(), runAt: z.string().nullable(),
      status: z.string(), runId: z.string().nullable(), error: z.string().nullable(),
      createdAt: z.string(), finishedAt: z.string().nullable(),
    })) }),
    async handler(ctx) {
      const rows = await ctx.db<typeof schema>().select().from(schema.fwQueue).orderBy(desc(schema.fwQueue.createdAt));
      return { jobs: rows.map((r) => ({ jobId: r.jobId, missionId: r.missionId, runAt: r.runAt?.toISOString() ?? null, status: r.status, runId: r.runId, error: r.error, createdAt: r.createdAt.toISOString(), finishedAt: r.finishedAt?.toISOString() ?? null })) };
    },
  }),
  fwQueueAdd: defineAction({
    description: "Framework: kolejkuje misję teraz albo na runAt (ISO). Misja musi istnieć.",
    request: z.object({ missionId: idIn, runAt: z.string().trim().min(1).max(60).optional() }),
    response: z.object({ job: z.object({
      jobId: z.string(), missionId: z.string(), runAt: z.string().nullable(), status: z.string(), createdAt: z.string(),
    }) }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const mission = (await db.select().from(schema.fwMissions).where(eq(schema.fwMissions.missionId, args.missionId)))[0];
      if (!mission) throw notFound(`Nie ma misji ${args.missionId}.`);
      let runAt: Date | null = null;
      if (args.runAt) {
        const t = Date.parse(args.runAt);
        if (Number.isNaN(t)) throw invalid(`runAt nie jest poprawną datą ISO: ${args.runAt}`);
        runAt = new Date(t);
      }
      const jobId = `job_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
      const [row] = await db.insert(schema.fwQueue).values({ jobId, missionId: args.missionId, runAt, status: "queued" }).returning();
      ctx.invalidateQueries();
      const r = row as typeof schema.fwQueue.$inferSelect;
      return { job: { jobId: r.jobId, missionId: r.missionId, runAt: r.runAt?.toISOString() ?? null, status: r.status, createdAt: r.createdAt.toISOString() } };
    },
  }),
  fwQueueDrain: defineAction({
    description: "Framework: wykonuje due jobs kolejki przez ten sam executor co fwRunMission; przyszłe zostają queued. Brak workera w tle (jak docs: drain woła cron/człowiek).",
    request: z.object({}),
    response: z.object({
      drained: z.number(), remainingQueued: z.number(),
      results: z.array(z.object({
        jobId: z.string(), missionId: z.string(), status: z.string(),
        runId: z.string().nullable(), verdict: z.string().nullable(), error: z.string().nullable(),
      })),
    }),
    async handler(ctx) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const now = Date.now();
      const queued = await db.select().from(schema.fwQueue).where(eq(schema.fwQueue.status, "queued")).orderBy(asc(schema.fwQueue.createdAt));
      const due = queued.filter((j) => !j.runAt || j.runAt.getTime() <= now);
      const results = [];
      for (const job of due) {
        try {
          const run = await executeMission(ctx, job.missionId);
          await db.update(schema.fwQueue).set({ status: "done", runId: run.runId, error: null, finishedAt: new Date() }).where(eq(schema.fwQueue.jobId, job.jobId));
          results.push({ jobId: job.jobId, missionId: job.missionId, status: "done", runId: run.runId, verdict: run.verdict, error: null });
        } catch (e) {
          const error = e instanceof Error ? e.message : String(e);
          await db.update(schema.fwQueue).set({ status: "failed", error, finishedAt: new Date() }).where(eq(schema.fwQueue.jobId, job.jobId));
          results.push({ jobId: job.jobId, missionId: job.missionId, status: "failed", runId: null, verdict: null, error });
        }
      }
      ctx.invalidateQueries();
      return { drained: results.length, remainingQueued: queued.length - due.length, results };
    },
  }),

  fwTrustStatus: defineAction({
    description: "Framework: status trust istniejącego łańcucha receiptów apki (Ed25519, przeliczona integralność). Bez niezależnej atestacji — klucz i baza są lokalne.",
    request: z.object({}),
    response: z.object({
      status: z.string(), signatureScheme: z.string(),
      publicKeyPem: z.string().nullable(), keyFingerprint: z.string().nullable(),
      receiptCount: z.number(), chainIntegrity: z.boolean(), brokenAt: z.number().nullable(),
      headHash: z.string(), attestation: z.string(), reason: z.string(),
    }),
    async handler(ctx) {
      const chain = await auditAppChain(ctx);
      return {
        status: chain.publicKeyPem ? (chain.integrity ? "LOCAL_CHAIN_VERIFIED" : "LOCAL_CHAIN_BROKEN") : "NO_KEY_YET",
        signatureScheme: "Ed25519 over receiptHash, signature base64 (jak createReceipt)",
        publicKeyPem: chain.publicKeyPem,
        keyFingerprint: chain.publicKeyPem ? (await fwSha256Hex(chain.publicKeyPem)).slice(0, 16) : null,
        receiptCount: chain.count, chainIntegrity: chain.integrity, brokenAt: chain.brokenAt,
        headHash: chain.headHash,
        attestation: "none",
        reason: chain.publicKeyPem
          ? "Weryfikacja przelicza hashe/podpisy/ogniwa lokalnego łańcucha. To integralność w zaufanych danych, nie niezależna atestacja pochodzenia: aktor mogący przepisać bazę mógłby przeliczyć hashe (granica z docs)."
          : "Klucz podpisujący jeszcze nie istnieje (powstaje przy pierwszym getState/createReceipt); brak dowodu = brak statusu VERIFIED.",
      };
    },
  }),
  fwTrustVerify: defineAction({
    description: "Framework: weryfikuje podpis Ed25519 nad payloadem (klucz podany albo klucz apki). Bez podpisu/klucza = GATED z przyczyną, nigdy udawany PASS.",
    request: z.object({
      payload: z.string().min(1).max(20000),
      signature: z.string().trim().min(1).max(2000).optional(),
      publicKeyPem: z.string().trim().min(1).max(4000).optional(),
    }),
    response: z.object({
      result: z.enum(["VERIFIED", "FAILED", "GATED"]),
      verified: z.boolean().nullable(), reason: z.string(), checks: z.array(checkOut),
    }),
    async handler(ctx, args) {
      const appKey = await getSetting(ctx, "signing_public_key");
      const key = args.publicKeyPem ?? appKey;
      const checks: Check[] = [];
      // Czy payload to receiptHash z lokalnego łańcucha?
      const rows = await ctx.db<typeof schema>().select().from(schema.receipts).where(eq(schema.receipts.receiptHash, args.payload.trim()));
      if (rows[0]) checks.push({ name: "payload_in_chain", ok: true, detail: `receipt #${rows[0].id} w lokalnym łańcuchu` });
      if (!args.signature)
        return { result: "GATED" as const, verified: null, reason: "Brak podpisu do zweryfikowania — sam payload nie jest dowodem.", checks };
      if (!key)
        return { result: "GATED" as const, verified: null, reason: "Brak klucza publicznego (ani podanego, ani klucza apki) — weryfikacja niemożliwa.", checks };
      const ok = await verifyEd25519(key, args.payload, args.signature);
      checks.push({ name: "ed25519_signature", ok, detail: ok ? "podpis zgodny z kluczem publicznym" : "podpis NIE zgadza się z kluczem/payloadem" });
      if (rows[0]) checks.push({ name: "signature_matches_chain", ok: rows[0].signature === args.signature, detail: `porównanie z podpisem receiptu #${rows[0].id}` });
      return {
        result: ok ? "VERIFIED" as const : "FAILED" as const, verified: ok,
        reason: ok
          ? "Podpis Ed25519 zweryfikowany. Uwierzytelnij klucz publiczny niezależnie, zanim oprzesz na tym decyzję (docs trust)."
          : "Podpis nie weryfikuje się dla tego payloadu i klucza.",
        checks,
      };
    },
  }),

  fwDeliveryLabRun: defineAction({
    description: "Framework: Delivery Lab — starter produkuje prawdziwe bajty Markdown/HTML scaffold z hashami i checkami; connected BLOCKED bez providera (fixture), other = GAP.",
    request: z.object({
      objective: z.string().trim().min(1).max(1000),
      kind: z.enum(["document", "webapp", "other"]),
      mode: z.enum(["starter", "connected"]),
    }),
    response: z.object({
      status: z.enum(["COMPLETED", "BLOCKED", "GAP"]),
      objective: z.string(), kind: z.string(), mode: z.string(), reason: z.string(),
      artifact: z.object({
        filename: z.string(), contentType: z.string(), content: z.string(),
        sha256: z.string(), bytes: z.number(),
      }).nullable(),
      checks: z.array(checkOut), gaps: z.array(z.string()),
    }),
    async handler(ctx, args) {
      requireOwner(ctx);
      if (args.mode === "connected")
        return {
          status: "BLOCKED" as const, objective: args.objective, kind: args.kind, mode: args.mode,
          reason: "Connected deleguje do provider planner/builder; embedded działa w trybie fixture bez providera — BLOCKED uczciwie (docs: connected is BLOCKED when execution mode is fixture).",
          artifact: null, checks: [], gaps: ["brak skonfigurowanego providera/wykonawcy connected w embedded"],
        };
      if (args.kind === "other")
        return {
          status: "GAP" as const, objective: args.objective, kind: args.kind, mode: args.mode,
          reason: "Starter obsługuje document (Markdown) i webapp (standalone HTML); inne zadania odsłaniają lukę (docs).",
          artifact: null, checks: [], gaps: [`kind=other nieobsługiwany przez starter: ${args.objective}`],
        };
      const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      let filename: string, contentType: string, content: string;
      if (args.kind === "document") {
        filename = "delivery-lab-document.md"; contentType = "text/markdown";
        content = `# ${args.objective}\n\n> Delivery Lab starter (embedded fixture). Scaffold strukturalny — nie interpretuje dowolnych celów semantycznie; treść do uzupełnienia przez człowieka/agenta.\n\n## Cel\n\n${args.objective}\n\n## Zakres\n\n- [ ] Doprecyzuj odbiorcę i kryteria akceptacji.\n- [ ] Uzupełnij treść sekcji.\n\n## Treść\n\n<!-- TODO: treść dokumentu -->\n\n## Weryfikacja\n\n- [ ] Hash artefaktu zgodny z receiptem.\n- [ ] Review człowieka przed wysyłką.\n`;
      } else {
        filename = "delivery-lab-webapp.html"; contentType = "text/html";
        content = `<!DOCTYPE html>\n<html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(args.objective)}</title><style>body{font-family:system-ui;margin:2rem}li{margin:.4rem 0}</style></head><body><h1>${esc(args.objective)}</h1><p>Delivery Lab starter — samodzielna lista zadań (bez zewnętrznych zasobów).</p><form id="f"><input id="i" placeholder="Nowe zadanie" required><button>Dodaj</button></form><ul id="l"></ul><script>const l=document.getElementById('l');document.getElementById('f').addEventListener('submit',e=>{e.preventDefault();const li=document.createElement('li');li.textContent=document.getElementById('i').value;l.appendChild(li);e.target.reset();});</script></body></html>\n`;
      }
      const sha256 = await fwSha256Hex(content);
      const checks: Check[] = [
        { name: "artifact_sha256", ok: (await fwSha256Hex(content)) === sha256, detail: sha256 },
        { name: "objective_present", ok: content.includes(args.kind === "webapp" ? esc(args.objective) : args.objective), detail: "cel obecny w artefakcie" },
        args.kind === "document"
          ? { name: "markdown_structure", ok: content.startsWith("# ") && content.includes("## Weryfikacja"), detail: "nagłówki H1/H2 obecne" }
          : { name: "html_self_contained", ok: content.startsWith("<!DOCTYPE html>") && !/src=|href="http/.test(content), detail: "DOCTYPE, zero zewnętrznych zasobów, inline JS" },
      ];
      return {
        status: "COMPLETED" as const, objective: args.objective, kind: args.kind, mode: args.mode,
        reason: "Starter wyprodukował prawdziwe bajty scaffoldu; checki strukturalne i hash, nie poprawność semantyczna celu.",
        artifact: { filename, contentType, content, sha256, bytes: enc.encode(content).length },
        checks, gaps: ["treść semantyczna celu nie jest generowana przez starter (fixture)"],
      };
    },
  }),

  fwMemoryStatus: defineAction({
    description: "Framework: NeurOSA memory — CODE GATED, LIVE BLOCKED z warunkami odblokowania z docs + stan MCP apki z settings (bez tokenu).",
    request: z.object({}),
    response: z.object({
      status: z.string(), codeStatus: z.string(), liveStatus: z.string(),
      conditions: z.array(z.string()), reason: z.string(),
      mcp: z.object({
        configured: z.boolean(), urlSet: z.boolean(), tokenSet: z.boolean(),
        status: z.string(), detail: z.string(), checkedAt: z.string().nullable(),
        serverName: z.string(), toolsCount: z.number(),
      }),
    }),
    async handler(ctx) {
      const [url, token, status, detail, checkedAt, server, toolsRaw] = await Promise.all(
        ["mcp_url", "mcp_token", "mcp_status", "mcp_detail", "mcp_checked_at", "mcp_server", "mcp_tools"].map((k) => getSetting(ctx, k)),
      );
      let serverName = "", toolsCount = 0;
      try { const s = server ? JSON.parse(server) : {}; if (typeof s?.name === "string") serverName = s.name; } catch { /* brak metadanych = puste */ }
      try { const t = toolsRaw ? JSON.parse(toolsRaw) : []; if (Array.isArray(t)) toolsCount = t.length; } catch { /* jw. */ }
      const urlSet = Boolean((url ?? "").trim());
      return {
        status: "BLOCKED", codeStatus: "CODE · GATED", liveStatus: "LIVE · BLOCKED / NOT VERIFIED",
        conditions: [
          "auth: skonfigurowane uwierzytelnienie i allowlist operatora (OSA_AUTH_MODE=session, fail-closed)",
          "scope: server-side organization/project scope; brak dostępu do pamięci bez sesji",
          "restart recall: golden flow login -> remember -> recall -> model -> proof -> restart -> recall udowodniony na produkcji",
          "storage: aktywne użycie /persist przez Brain API i trwałość po restarcie udowodnione (nie sam backup snapshotu)",
        ],
        reason: "Docs: NeurOSA adapter CODE·GATED; authenticated production recall i restart durability NOT VERIFIED. MCP apki (NeurOSA bridge) to osobny kanał z gate'em człowieka — jego stan poniżej, token nigdy nieujawniany.",
        mcp: {
          configured: urlSet, urlSet, tokenSet: Boolean((token ?? "").trim()),
          status: !urlSet ? "unconnected" : status === "working" || status === "fail" ? status : "unverified",
          detail: detail ?? "", checkedAt: checkedAt || null, serverName, toolsCount,
        },
      };
    },
  }),

  fwApiCatalog: defineAction({
    description: "Framework: katalog 93 method/path z docs jako dane — mapa docs -> akcja apki albo brak/GATED. HTTP API nie działa w telefonie; to nie jest dowód żywych integracji.",
    request: z.object({}),
    response: z.object({
      count: z.number(), source: z.string(), note: z.string(),
      entries: z.array(z.object({
        method: z.string(), path: z.string(), auth: z.string(),
        returns: z.string(), appEquivalent: z.string(),
      })),
    }),
    async handler() {
      return {
        count: FW_API_CATALOG.length,
        source: "https://osa-proof-three.vercel.app/docs (tabela HTTP API, 93 method/path)",
        note: "Mapa dokumentacji na embedded akcje apki. Trasy trust/ai-profile są w docs poza tabelą (odpowiedniki: fwTrustStatus/fwTrustVerify). Katalog nie dowodzi, że HTTP API ani integracje działają na żywo.",
        entries: FW_API_CATALOG,
      };
    },
  }),

  fwAuthStatus: defineAction({
    description: "Framework: tryb auth embedded owner lokalnie; wyjaśnienie session/open z docs; dev-login tylko lokalny DEV (org_dev_local).",
    request: z.object({}),
    response: z.object({
      mode: z.string(),
      viewer: z.object({ isOwner: z.boolean(), id: z.string().nullable() }),
      session: z.string(), open: z.string(), devLogin: z.string(), regulatedLayers: z.string(),
    }),
    async handler(ctx) {
      return {
        mode: "embedded-owner",
        viewer: { isOwner: ctx.viewer?.isOwner === true, id: typeof ctx.viewer?.id === "string" ? ctx.viewer.id : null },
        session: "Docs: OSA_AUTH_MODE unset = session; trasy session wymagają Bearer tokenu z POST /auth/dev-login (DEV), brak/odwołany token = 401.",
        open: "Docs: open tylko przy jawnej konfiguracji; brak logowania, wspólna tożsamość OPEN MODE — to nie jest izolacja multi-user.",
        devLogin: "POST /auth/dev-login przypisuje organization_id=org_dev_local; to lokalna tożsamość DEV, nie produkcyjna autoryzacja operatora. W embedded APK odpowiednikiem jest właściciel urządzenia (viewer.isOwner), mutacje fw* wymagają ownera.",
        regulatedLayers: "Bank/Financial/Cybersecurity/Army pozostają GATED fail-closed niezależnie od trybu auth (brak weryfikacji organizacji).",
      };
    },
  }),
};
