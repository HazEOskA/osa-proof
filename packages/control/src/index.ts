import { Mission, TeamGraph } from "../../contracts/src";
import { CanonicalizationError, digest } from "../../proof-core/src";
import { validateTeamGraph } from "../../team-graph/src";

// Control plane for OSA: deployments of Team Graph versions, policies checked before a deployment runs,
// organizations, secret status and the permission table. State is process memory, like runs; every record
// that matters is content-addressed so a copy can be checked against its digest.

export class ControlError extends Error {
  constructor(message: string, readonly code: "invalid" | "not_found" | "conflict" | "forbidden" = "invalid") {
    super(message);
    this.name = "ControlError";
  }
}

const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
function requireId(value: unknown, field: string): string {
  if (typeof value !== "string" || !ID.test(value)) throw new ControlError(`${field} must match ${ID.source}`);
  return value;
}
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

// ── Deployments ─────────────────────────────────────────────────────────────────────────────────────────
// A deployment pins one Team Graph version to an environment. Only one deployment per team and environment
// is ACTIVE; deploying again supersedes it, rollback reactivates the one it replaced. Runs through a
// deployment always use the pinned graph, whatever the mission says.

export const ENVIRONMENTS = ["preview", "production"] as const;
export type Environment = (typeof ENVIRONMENTS)[number];
export type DeploymentStatus = "ACTIVE" | "SUPERSEDED" | "ROLLED_BACK";

export interface Deployment {
  deployment_id: string;
  team_id: string;
  team_version: string;
  environment: Environment;
  graph_sha256: string;
  status: DeploymentStatus;
  replaces: string | null;
  note: string;
  created_at: string;
  graph: TeamGraph;
}

export function verifyDeployment(deployment: Deployment): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  let sha: string | null = null;
  try { sha = digest(deployment.graph); } catch { sha = null; }
  if (sha !== deployment.graph_sha256) errors.push("graph does not match graph_sha256");
  if (deployment.graph.team_id !== deployment.team_id || deployment.graph.version !== deployment.team_version) errors.push("graph is not the deployed team version");
  return { ok: errors.length === 0, errors };
}

export class DeploymentStore {
  private readonly deployments: Deployment[] = [];
  constructor(private readonly clock: () => Date = () => new Date()) {}

  deploy(params: { team: TeamGraph; environment: string; note?: string }): Deployment {
    const environment = params.environment as Environment;
    if (!ENVIRONMENTS.includes(environment)) throw new ControlError(`environment must be one of ${ENVIRONMENTS.join(", ")}`);
    try { validateTeamGraph(params.team); } catch (error) { throw new ControlError(error instanceof Error ? error.message : String(error)); }
    let graphSha: string;
    try { graphSha = digest(params.team); } catch (error) {
      if (error instanceof CanonicalizationError) throw new ControlError(error.message);
      throw error;
    }
    const current = this.active(params.team.team_id, environment);
    if (current && current.graph_sha256 === graphSha) throw new ControlError(`this exact graph is already active in ${environment}`, "conflict");
    const createdAt = this.clock().toISOString();
    const deploymentId = `dep_${digest({ graphSha, environment, createdAt, n: this.deployments.length }).slice(0, 20)}`;
    if (current) this.setStatus(current.deployment_id, "SUPERSEDED");
    const deployment = deepFreeze<Deployment>({
      deployment_id: deploymentId, team_id: params.team.team_id, team_version: params.team.version, environment,
      graph_sha256: graphSha, status: "ACTIVE", replaces: current?.deployment_id ?? null, note: String(params.note ?? ""),
      created_at: createdAt, graph: structuredClone(params.team),
    });
    this.deployments.push(deployment);
    return structuredClone(deployment);
  }

  // Reactivates the deployment the active one replaced.
  rollback(teamId: string, environment: string): Deployment {
    const current = this.active(teamId, environment as Environment);
    if (!current) throw new ControlError(`no active deployment of ${teamId} in ${environment}`, "not_found");
    if (!current.replaces) throw new ControlError(`${current.deployment_id} has nothing to roll back to`, "conflict");
    this.setStatus(current.deployment_id, "ROLLED_BACK");
    this.setStatus(current.replaces, "ACTIVE");
    return this.get(current.replaces);
  }

  // Deploys the exact graph of a preview deployment to production.
  promote(deploymentId: string, note?: string): Deployment {
    const source = this.get(deploymentId);
    if (source.environment !== "preview") throw new ControlError("only preview deployments can be promoted", "conflict");
    return this.deploy({ team: source.graph, environment: "production", note: note ?? `promoted from ${deploymentId}` });
  }

  get(deploymentId: string): Deployment {
    const found = this.deployments.find((d) => d.deployment_id === deploymentId);
    if (!found) throw new ControlError(`deployment not found: ${deploymentId}`, "not_found");
    return structuredClone(found);
  }

  active(teamId: string, environment: Environment): Deployment | undefined {
    const found = this.deployments.find((d) => d.team_id === teamId && d.environment === environment && d.status === "ACTIVE");
    return found ? structuredClone(found) : undefined;
  }

  list(): Deployment[] {
    return this.deployments.map((d) => structuredClone(d)).reverse();
  }

  private setStatus(deploymentId: string, status: DeploymentStatus): void {
    const index = this.deployments.findIndex((d) => d.deployment_id === deploymentId);
    const next = deepFreeze({ ...structuredClone(this.deployments[index]), status });
    this.deployments[index] = next;
  }
}

// ── Policies ────────────────────────────────────────────────────────────────────────────────────────────
// Declarative rules evaluated against a Team Graph and a mission before a deployment runs it. Unknown rule
// types are refused when the policy is added. Any enabled policy that fails blocks the run (fail closed).

export type PolicyRule =
  | { type: "max_agents"; max: number }
  | { type: "allowed_executor_refs"; refs: string[] }
  | { type: "min_requirements"; min: number }
  | { type: "forbidden_roles"; roles: string[] };

export interface PolicyInput { policy_id: string; description?: string; rule: PolicyRule; enabled?: boolean }
export interface Policy { policy_id: string; description: string; rule: PolicyRule; enabled: boolean; policy_sha256: string }
export interface PolicyDecision { policy_id: string; policy_sha256: string; ok: boolean; reason: string }
export interface PolicyEvaluation { allowed: boolean; decisions: PolicyDecision[]; evaluation_sha256: string }

function validateRule(rule: PolicyRule): void {
  if (!rule || typeof rule !== "object") throw new ControlError("rule is required");
  switch (rule.type) {
    case "max_agents": if (!Number.isInteger(rule.max) || rule.max < 1) throw new ControlError("max_agents.max must be a positive integer"); return;
    case "min_requirements": if (!Number.isInteger(rule.min) || rule.min < 1) throw new ControlError("min_requirements.min must be a positive integer"); return;
    case "allowed_executor_refs":
      if (!Array.isArray(rule.refs) || rule.refs.length === 0 || rule.refs.some((r) => typeof r !== "string" || !r)) throw new ControlError("allowed_executor_refs.refs must list executor refs");
      return;
    case "forbidden_roles":
      if (!Array.isArray(rule.roles) || rule.roles.length === 0 || rule.roles.some((r) => typeof r !== "string" || !r)) throw new ControlError("forbidden_roles.roles must list roles");
      return;
    default: throw new ControlError(`unknown policy rule type: ${(rule as { type?: unknown }).type}`);
  }
}

function decide(rule: PolicyRule, graph: TeamGraph, mission?: Mission): { ok: boolean; reason: string } {
  switch (rule.type) {
    case "max_agents": return graph.agents.length <= rule.max
      ? { ok: true, reason: `${graph.agents.length} agents ≤ ${rule.max}` } : { ok: false, reason: `${graph.agents.length} agents > ${rule.max}` };
    case "allowed_executor_refs": {
      const bad = graph.agents.filter((a) => !rule.refs.includes(a.executor_ref)).map((a) => `${a.agent_id}:${a.executor_ref}`);
      return bad.length ? { ok: false, reason: `executor refs not allowed: ${bad.join(", ")}` } : { ok: true, reason: "every executor ref is allowed" };
    }
    case "forbidden_roles": {
      const bad = graph.agents.filter((a) => rule.roles.includes(a.role)).map((a) => `${a.agent_id}:${a.role}`);
      return bad.length ? { ok: false, reason: `forbidden roles: ${bad.join(", ")}` } : { ok: true, reason: "no forbidden role" };
    }
    case "min_requirements": {
      if (!mission) return { ok: false, reason: "no mission to check requirements against" };
      const n = mission.requirements.length;
      return n >= rule.min ? { ok: true, reason: `${n} requirements ≥ ${rule.min}` } : { ok: false, reason: `${n} requirements < ${rule.min}` };
    }
  }
}

export class PolicyStore {
  private readonly policies = new Map<string, Policy>();

  add(input: PolicyInput): Policy {
    const policyId = requireId(input?.policy_id, "policy_id");
    validateRule(input.rule);
    const body = { policy_id: policyId, description: String(input.description ?? ""), rule: structuredClone(input.rule), enabled: input.enabled !== false };
    const policy = deepFreeze<Policy>({ ...body, policy_sha256: digest(body) });
    const existing = this.policies.get(policyId);
    if (existing && existing.policy_sha256 !== policy.policy_sha256) throw new ControlError(`policy ${policyId} exists with different content; remove it first`, "conflict");
    this.policies.set(policyId, policy);
    return structuredClone(policy);
  }

  remove(policyId: string): void {
    if (!this.policies.delete(policyId)) throw new ControlError(`policy not found: ${policyId}`, "not_found");
  }

  list(): Policy[] {
    return [...this.policies.values()].map((p) => structuredClone(p)).sort((a, b) => (a.policy_id < b.policy_id ? -1 : 1));
  }

  evaluate(graph: TeamGraph, mission?: Mission): PolicyEvaluation {
    const decisions = this.list().filter((p) => p.enabled).map((p) => ({ policy_id: p.policy_id, policy_sha256: p.policy_sha256, ...decide(p.rule, graph, mission) }));
    const body = { graph_sha256: digest(graph), mission_id: mission?.mission_id ?? null, decisions };
    return { allowed: decisions.every((d) => d.ok), decisions, evaluation_sha256: digest(body) };
  }
}

// ── Organizations ───────────────────────────────────────────────────────────────────────────────────────
export interface OrganizationRecord { organization_id: string; name: string; source: "registered" | "observed"; projects: string[] }

export class OrganizationStore {
  private readonly registered = new Map<string, { name: string; projects: Set<string> }>();

  register(params: { organization_id: string; name: string; projects?: string[] }): OrganizationRecord {
    const id = requireId(params?.organization_id, "organization_id");
    if (typeof params.name !== "string" || !params.name.trim()) throw new ControlError("name is required");
    if (this.registered.has(id)) throw new ControlError(`organization already registered: ${id}`, "conflict");
    const projects = new Set((params.projects ?? []).map((p) => requireId(p, "projects[]")));
    this.registered.set(id, { name: params.name.trim(), projects });
    return { organization_id: id, name: params.name.trim(), source: "registered", projects: [...projects].sort() };
  }

  // Registered organizations plus every organization and project seen in teams, missions and runs.
  list(observed: Array<{ organization_id: string; project_id: string }>): OrganizationRecord[] {
    const all = new Map<string, OrganizationRecord>();
    for (const [id, org] of this.registered) all.set(id, { organization_id: id, name: org.name, source: "registered", projects: [...org.projects] });
    for (const o of observed) {
      const record = all.get(o.organization_id) ?? { organization_id: o.organization_id, name: o.organization_id, source: "observed" as const, projects: [] };
      if (!record.projects.includes(o.project_id)) record.projects.push(o.project_id);
      all.set(o.organization_id, record);
    }
    return [...all.values()].map((r) => ({ ...r, projects: [...r.projects].sort() })).sort((a, b) => (a.organization_id < b.organization_id ? -1 : 1));
  }
}

// ── Secrets ─────────────────────────────────────────────────────────────────────────────────────────────
// Only names and whether they are set. Never a value, a length, a prefix or a hash of a value.
export const KNOWN_SECRETS: ReadonlyArray<{ name: string; used_by: string }> = [
  { name: "ANTHROPIC_API_KEY", used_by: "llm-gateway (OSA_PROVIDER=anthropic)" },
  { name: "OPENAI_API_KEY", used_by: "llm-gateway (OSA_PROVIDER=openai)" },
  { name: "CURSOR_API_KEY", used_by: "coding host cursor (no agent session)" },
];
export function secretStatus(env: Record<string, string | undefined>): Array<{ name: string; set: boolean; used_by: string }> {
  return KNOWN_SECRETS.map((s) => ({ name: s.name, set: typeof env[s.name] === "string" && env[s.name]!.length > 0, used_by: s.used_by }));
}

// ── Permissions ─────────────────────────────────────────────────────────────────────────────────────────
// What the API enforces today, route by route. "session" means a DEV session is required when
// OSA_AUTH_MODE=session; tests/control.test.ts checks every "session" row returns 401 without a token.
export interface PermissionRow { permission: string; method: string; path: string; enforced: "session" | "public" }
// Canonical HTTP route inventory for API docs and route-auth regression tests.
// The handler remains the runtime authority: these rows document behavior, not grant authorization.
// "session" requires a bearer in OSA_AUTH_MODE=session, while open mode uses an implicit shared identity.
// "public" means no blanket login in session mode; a configured private NeurOSA adapter may impose further gates.
// Route inventory is scoped to main's router and its NVIDIA/Web3 delegated handlers, not deployed release aliases.
export const PERMISSIONS: ReadonlyArray<PermissionRow> = [
  { permission: "http.get.durable.status", method: "GET", path: "/durable/status", enforced: "session" },
  { permission: "http.post.durable.jobs", method: "POST", path: "/durable/jobs", enforced: "session" },
  { permission: "http.get.durable.job", method: "GET", path: "/durable/jobs/:id", enforced: "session" },
  { permission: "http.post.durable.cancel", method: "POST", path: "/durable/jobs/:id/cancel", enforced: "session" },
  { permission: "http.get.chat.delivery.status", method: "GET", path: "/chat/delivery/status", enforced: "session" },
  { permission: "http.post.chat.delivery", method: "POST", path: "/chat/delivery", enforced: "session" },
  { permission: "http.get.auth.providers", method: "GET", path: "/auth/providers", enforced: "public" },
  { permission: "http.post.auth.dev-login", method: "POST", path: "/auth/dev-login", enforced: "public" },
  { permission: "http.get.session", method: "GET", path: "/session", enforced: "session" },
  { permission: "http.post.session.logout", method: "POST", path: "/session/logout", enforced: "session" },
  { permission: "http.get.build.status", method: "GET", path: "/build/status", enforced: "public" },
  { permission: "http.get.build.workspace", method: "GET", path: "/build/workspace", enforced: "session" },
  { permission: "workspace.write", method: "POST", path: "/build/workspace", enforced: "session" },
  { permission: "layers.read", method: "GET", path: "/layers", enforced: "public" },
  { permission: "http.get.layers.id", method: "GET", path: "/layers/:id", enforced: "public" },
  { permission: "http.post.layers.id.enter", method: "POST", path: "/layers/:id/enter", enforced: "public" },
  { permission: "intelligence.read", method: "GET", path: "/intelligence", enforced: "public" },
  { permission: "http.get.intelligence.id", method: "GET", path: "/intelligence/:id", enforced: "public" },
  { permission: "teams.write", method: "POST", path: "/teams", enforced: "session" },
  { permission: "teams.read", method: "GET", path: "/teams/:id?version=", enforced: "session" },
  { permission: "missions.write", method: "POST", path: "/missions", enforced: "session" },
  { permission: "http.get.missions.id", method: "GET", path: "/missions/:id", enforced: "session" },
  { permission: "http.get.missions.id.timeline", method: "GET", path: "/missions/:id/timeline", enforced: "session" },
  { permission: "http.get.missions.id.run", method: "GET", path: "/missions/:id/run", enforced: "session" },
  { permission: "http.get.missions.id.receipt", method: "GET", path: "/missions/:id/receipt", enforced: "session" },
  { permission: "http.get.missions.id.plan", method: "GET", path: "/missions/:id/plan", enforced: "session" },
  { permission: "http.post.missions.id.plan", method: "POST", path: "/missions/:id/plan", enforced: "session" },
  { permission: "http.post.missions.id.cancel", method: "POST", path: "/missions/:id/cancel", enforced: "session" },
  { permission: "missions.run", method: "POST", path: "/missions/:id/run", enforced: "session" },
  { permission: "runs.read", method: "GET", path: "/runs/:id", enforced: "session" },
  { permission: "http.get.runs.id.events", method: "GET", path: "/runs/:id/events", enforced: "session" },
  { permission: "http.get.runs.id.evidence", method: "GET", path: "/runs/:id/evidence", enforced: "session" },
  { permission: "http.get.runs.id.proof", method: "GET", path: "/runs/:id/proof", enforced: "session" },
  { permission: "http.get.runs.id.evaluations", method: "GET", path: "/runs/:id/evaluations", enforced: "session" },
  { permission: "evaluations.write", method: "POST", path: "/runs/:id/evaluations", enforced: "session" },
  { permission: "http.post.runs.id.labels", method: "POST", path: "/runs/:id/labels", enforced: "session" },
  { permission: "http.get.evaluators", method: "GET", path: "/evaluators", enforced: "public" },
  { permission: "evaluators.write", method: "POST", path: "/evaluators", enforced: "session" },
  { permission: "http.get.evaluators.id", method: "GET", path: "/evaluators/:id", enforced: "public" },
  { permission: "http.get.datasets", method: "GET", path: "/datasets", enforced: "public" },
  { permission: "datasets.write", method: "POST", path: "/datasets", enforced: "session" },
  { permission: "http.get.datasets.id.as_of", method: "GET", path: "/datasets/:id?as_of=", enforced: "public" },
  { permission: "http.get.datasets.id.versions", method: "GET", path: "/datasets/:id/versions", enforced: "public" },
  { permission: "http.post.datasets.id.versions", method: "POST", path: "/datasets/:id/versions", enforced: "session" },
  { permission: "http.get.datasets.id.verify.as_of", method: "GET", path: "/datasets/:id/verify?as_of=", enforced: "public" },
  { permission: "http.put.datasets.id.tags.tag", method: "PUT", path: "/datasets/:id/tags/:tag", enforced: "session" },
  { permission: "http.get.deployments", method: "GET", path: "/deployments", enforced: "public" },
  { permission: "deployments.write", method: "POST", path: "/deployments", enforced: "session" },
  { permission: "http.get.deployments.id", method: "GET", path: "/deployments/:id", enforced: "session" },
  { permission: "http.post.deployments.id.promote", method: "POST", path: "/deployments/:id/promote", enforced: "session" },
  { permission: "http.post.deployments.rollback", method: "POST", path: "/deployments/rollback", enforced: "session" },
  { permission: "deployments.run", method: "POST", path: "/deployments/:id/run", enforced: "session" },
  { permission: "http.get.policies", method: "GET", path: "/policies", enforced: "public" },
  { permission: "policies.write", method: "POST", path: "/policies", enforced: "session" },
  { permission: "http.post.policies.evaluate", method: "POST", path: "/policies/evaluate", enforced: "session" },
  { permission: "http.delete.policies.id", method: "DELETE", path: "/policies/:id", enforced: "session" },
  { permission: "http.get.experiments", method: "GET", path: "/experiments", enforced: "public" },
  { permission: "experiments.run", method: "POST", path: "/experiments", enforced: "session" },
  { permission: "http.get.experiments.id", method: "GET", path: "/experiments/:id", enforced: "public" },
  { permission: "http.get.experiments.compare.a.&b", method: "GET", path: "/experiments/compare?a=&b=", enforced: "public" },
  { permission: "http.get.queue", method: "GET", path: "/queue", enforced: "public" },
  { permission: "queue.write", method: "POST", path: "/queue", enforced: "session" },
  { permission: "queue.drain", method: "POST", path: "/queue/drain", enforced: "session" },
  { permission: "http.delete.queue.id", method: "DELETE", path: "/queue/:id", enforced: "session" },
  { permission: "http.get.knowledge", method: "GET", path: "/knowledge", enforced: "public" },
  { permission: "http.get.knowledge.collection", method: "GET", path: "/knowledge/:collection", enforced: "public" },
  { permission: "http.post.knowledge.collection.search", method: "POST", path: "/knowledge/:collection/search", enforced: "public" },
  { permission: "http.post.knowledge.collection.documents", method: "POST", path: "/knowledge/:collection/documents", enforced: "session" },
  { permission: "http.get.knowledge.collection.documents.id", method: "GET", path: "/knowledge/:collection/documents/:id", enforced: "public" },
  { permission: "http.get.organizations", method: "GET", path: "/organizations", enforced: "session" },
  { permission: "organizations.write", method: "POST", path: "/organizations", enforced: "session" },
  { permission: "secrets.read", method: "GET", path: "/secrets", enforced: "session" },
  { permission: "http.get.permissions", method: "GET", path: "/permissions", enforced: "public" },
  { permission: "http.get.templates.delivery-lab", method: "GET", path: "/templates/delivery-lab", enforced: "session" },
  { permission: "http.post.templates.delivery-lab.runs", method: "POST", path: "/templates/delivery-lab/runs", enforced: "session" },
  { permission: "http.get.templates.delivery-lab.missions.id", method: "GET", path: "/templates/delivery-lab/missions/:id", enforced: "session" },
  { permission: "http.get.web3.status", method: "GET", path: "/web3/status", enforced: "session" },
  { permission: "web3.monitor", method: "POST", path: "/web3/observe", enforced: "session" },
  { permission: "web3.read", method: "GET", path: "/web3/missions/:id", enforced: "session" },
  { permission: "http.post.web3.intents.preview", method: "POST", path: "/web3/intents/preview", enforced: "session" },
  { permission: "http.get.memory.status", method: "GET", path: "/memory/status", enforced: "public" },
  { permission: "http.post.memory.diagnostic", method: "POST", path: "/memory/diagnostic", enforced: "session" },
  { permission: "http.post.memory.remember", method: "POST", path: "/memory/remember", enforced: "session" },
  { permission: "http.post.memory.recall", method: "POST", path: "/memory/recall", enforced: "session" },
  { permission: "http.get.memory.receipts.id", method: "GET", path: "/memory/receipts/:id", enforced: "session" },
  { permission: "http.post.unified.execute", method: "POST", path: "/unified/execute", enforced: "session" },
  { permission: "http.post.unified.verify", method: "POST", path: "/unified/verify", enforced: "session" },
  { permission: "http.post.trace-probe", method: "POST", path: "/trace-probe", enforced: "session" },
  { permission: "http.get.nvidia.status", method: "GET", path: "/nvidia/status", enforced: "session" },
  { permission: "http.post.nvidia.chat", method: "POST", path: "/nvidia/chat", enforced: "session" },
  { permission: "http.post.nvidia.fleet-chat", method: "POST", path: "/nvidia/fleet-chat", enforced: "session" },
  { permission: "http.get.platform.status", method: "GET", path: "/platform/status", enforced: "session" },
  { permission: "http.post.platform.deployments.review", method: "POST", path: "/platform/deployments/review", enforced: "session" },
];

// ── Queue and scheduler ─────────────────────────────────────────────────────────────────────────────────
// Missions queued to run now or at run_at. There is no background worker in a serverless function, so due
// jobs run when POST /queue/drain is called (a cron can call it). Each finished job keeps its run_id and
// verdict, so it points at a sealed receipt.
export type JobStatus = "QUEUED" | "RUNNING" | "DONE" | "FAILED" | "UNKNOWN";
export interface Job {
  job_id: string; mission_id: string; deployment_id: string | null; run_at: string; created_at: string;
  status: JobStatus; run_id: string | null; verdict: string | null; error: string | null;
}

export class JobQueue {
  protected readonly jobs: Job[] = [];
  constructor(protected readonly clock: () => Date = () => new Date()) {}

  enqueue(params: { mission_id: string; run_at?: string; deployment_id?: string }): Job {
    if (typeof params?.mission_id !== "string" || !params.mission_id) throw new ControlError("mission_id is required");
    const now = this.clock();
    let runAt = now;
    if (params.run_at !== undefined) {
      runAt = new Date(params.run_at);
      if (Number.isNaN(runAt.getTime())) throw new ControlError("run_at must be an ISO timestamp");
    }
    const job: Job = {
      job_id: `job_${digest({ m: params.mission_id, d: params.deployment_id ?? null, at: runAt.toISOString(), c: now.toISOString(), n: this.jobs.length }).slice(0, 16)}`,
      mission_id: params.mission_id, deployment_id: params.deployment_id ?? null, run_at: runAt.toISOString(), created_at: now.toISOString(),
      status: "QUEUED", run_id: null, verdict: null, error: null,
    };
    this.jobs.push(job);
    return structuredClone(job);
  }

  // Due jobs in run_at order, marked RUNNING so a second drain does not pick them up.
  takeDue(max = 10): Job[] {
    const now = this.clock().getTime();
    const due = this.jobs.filter((j) => j.status === "QUEUED" && new Date(j.run_at).getTime() <= now)
      .sort((a, b) => (a.run_at < b.run_at ? -1 : a.run_at > b.run_at ? 1 : 0)).slice(0, Math.max(1, Math.min(max, 50)));
    for (const j of due) j.status = "RUNNING";
    return due.map((j) => structuredClone(j));
  }

  finish(jobId: string, outcome: { run_id: string; verdict: string } | { error: string }): Job {
    const job = this.jobs.find((j) => j.job_id === jobId);
    if (!job) throw new ControlError(`job not found: ${jobId}`, "not_found");
    if ("error" in outcome) { job.status = "FAILED"; job.error = outcome.error; } else { job.status = "DONE"; job.run_id = outcome.run_id; job.verdict = outcome.verdict; }
    return structuredClone(job);
  }

  cancel(jobId: string): Job {
    const index = this.jobs.findIndex((j) => j.job_id === jobId);
    if (index < 0) throw new ControlError(`job not found: ${jobId}`, "not_found");
    if (this.jobs[index].status !== "QUEUED") throw new ControlError(`only QUEUED jobs can be cancelled; ${jobId} is ${this.jobs[index].status}`, "conflict");
    const [job] = this.jobs.splice(index, 1);
    return structuredClone(job);
  }

  list(): Job[] {
    return this.jobs.map((j) => structuredClone(j)).reverse();
  }
}
