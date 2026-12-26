// GENERATED from packages/agent-registry/src/agent-dna.ts — nie edytuj ręcznie.
// OSA Order — Agent DNA v1 (shared: client APK + server + scripts).
// Pure, dependency-free, no network, no LLM. CLAIM ≠ PROOF:
// - A template is NOT an authorization. An instance starts with zero grants.
// - Only a human (via OSA Gate) can grant permissions. An agent can never
//   expand its own (or another agent's) permissions.
// - Model text / template fields can never approve a Human Gate.
// - Memory/project isolation here is LOGICAL (namespace + policy checks),
//   not tenant isolation. Embedded owner runtime has no tenant boundary.
// - Export/import is versioned JSON and rejects secret-bearing fields.

export const AGENT_DNA_FORMAT = "osa-agent-dna" as const;
export const AGENT_DNA_FORMAT_VERSION = 1 as const;

export type AgentKind = "AGENT" | "SERVICE" | "IDENTITY_SYSTEM";
export type MascotState =
  | "idle" | "thinking" | "planning" | "searching"
  | "working" | "analyzing" | "verifying" | "blocked" | "stopped";

export interface AvatarSlot {
  /** Existing bundled asset key, e.g. "mascot-idle", "cli-ghost-artwork". */
  asset: string;
  /**
   * Slot Osa fills with the original Order artwork. Until then the UI must
   * show `asset` (existing artwork) — never a generated substitute.
   */
  graphic_slot: string;
  /** True once Osa supplied the original graphic for this slot. */
  graphic_provided: boolean;
}

export interface MemoryPolicy {
  /** "isolated": own namespace only. "shared-read": + shared_namespaces read. */
  mode: "isolated" | "shared-read" | "none";
  shared_namespaces: string[];
  retention: "session" | "project" | "persistent";
  /** Writing shared memory always needs an explicit human grant. */
  write_requires_grant: boolean;
}

export interface ApprovalPolicy {
  human_gate: "every_stage" | "mutations" | "none";
  /** Who may approve. Model/agent approval is never accepted. */
  approver: "human";
  stop_anytime: boolean;
}

export interface ProofPolicy {
  receipt_per_stage: boolean;
  hash_chain: boolean;
  anchor: "none" | "optional" | "required";
}

export interface RecoveryPolicy {
  on_blocked: "halt" | "skip_with_receipt";
  on_failure: "halt" | "retry_once" | "rollback";
  max_retries: number;
}

export interface HandoffContract {
  /** Artifact types this member accepts as input. */
  consumes: string[];
  /** Artifact types this member produces as output. */
  produces: string[];
  /** Template ids it may hand off to; empty = any non-ecosystem member. */
  allowed_next: string[];
}

export interface TutorialStep {
  id: string;
  title: string;
  body: string;
  /** Optional UI view the step points at (navigation only, no execution). */
  view?: string;
}

export interface AgentDNA {
  template_id: string;
  version: string; // semver-ish "1.0.0"
  kind: AgentKind;
  name: string;
  description: string;
  role: string;
  system_prompt: string;
  lore: string;
  personality: string[];
  avatar: AvatarSlot;
  mascot_states: Partial<Record<MascotState, string>>; // state -> asset key
  capabilities: string[];
  /** Permissions the instance needs; NOT granted by the template itself. */
  required_permissions: string[];
  forbidden_actions: string[];
  /**
   * Existing executor: "actions:<name>" (server/src/actions.ts),
   * "adapter:<name>" (service adapter), "client:<name>" (in-APK core),
   * or null for ecosystem entries (never executable).
   */
  executor_ref: string | null;
  /** Services are reached only through an adapter, never as free agents. */
  adapter: boolean;
  /** Honest availability. "gated" => stage is BLOCKED, never fake-PASS. */
  executor_availability: "available" | "gated" | "none";
  model_ref: string | null;
  memory_policy: MemoryPolicy;
  project_scope: string[]; // project ids, or ["*"] only if human grants it
  approval_policy: ApprovalPolicy;
  proof_policy: ProofPolicy;
  tutorial_steps: TutorialStep[];
  handoff_contract: HandoffContract;
  recovery_policy: RecoveryPolicy;
}

// ---------------------------------------------------------------- validation

const SECRET_KEY = /(secret|token|api[_-]?key|password|passwd|private[_-]?key|credential|bearer|session[_-]?key)/i;

/** Deep-scan for secret-bearing KEYS (values like "never expose secrets" pass). */
export function findSecretFields(value: unknown, path = "$"): string[] {
  const hits: string[] = [];
  if (Array.isArray(value)) {
    value.forEach((v, i) => hits.push(...findSecretFields(v, `${path}[${i}]`)));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY.test(k)) hits.push(`${path}.${k}`);
      hits.push(...findSecretFields(v, `${path}.${k}`));
    }
  }
  return hits;
}

const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isStrArr = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

export interface ValidationResult { ok: boolean; errors: string[] }

export function validateAgentDNA(input: unknown): ValidationResult {
  const errors: string[] = [];
  const secrets = findSecretFields(input);
  if (secrets.length) errors.push(`secret fields forbidden: ${secrets.join(", ")}`);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: [...errors, "template must be an object"] };
  }
  const d = input as Record<string, any>;
  if (!isStr(d.template_id) || !/^[a-z0-9][a-z0-9-]*$/.test(d.template_id))
    errors.push("template_id: required, lowercase slug");
  if (!isStr(d.version) || !/^\d+\.\d+\.\d+$/.test(d.version))
    errors.push("version: required semver x.y.z");
  if (!["AGENT", "SERVICE", "IDENTITY_SYSTEM"].includes(d.kind))
    errors.push("kind: AGENT|SERVICE|IDENTITY_SYSTEM");
  for (const f of ["name", "description", "role", "system_prompt", "lore"] as const)
    if (!isStr(d[f])) errors.push(`${f}: required non-empty string`);
  for (const f of ["personality", "capabilities", "required_permissions", "forbidden_actions", "project_scope"] as const)
    if (!isStrArr(d[f])) errors.push(`${f}: required string[]`);
  if (!d.avatar || !isStr(d.avatar.asset) || !isStr(d.avatar.graphic_slot)
      || typeof d.avatar.graphic_provided !== "boolean")
    errors.push("avatar: {asset, graphic_slot, graphic_provided} required");
  if (!d.mascot_states || typeof d.mascot_states !== "object" || Array.isArray(d.mascot_states)
      || !Object.values(d.mascot_states).every((v) => typeof v === "string"))
    errors.push("mascot_states: record state->asset required");
  if (d.kind === "IDENTITY_SYSTEM") {
    if (d.executor_ref !== null) errors.push("ecosystem: executor_ref must be null (never executable)");
    if (d.executor_availability !== "none") errors.push("ecosystem: executor_availability must be 'none'");
  } else {
    if (!isStr(d.executor_ref) || !/^(actions|adapter|client):[A-Za-z0-9_-]+$/.test(d.executor_ref))
      errors.push("executor_ref: actions:<name>|adapter:<name>|client:<name> required");
    if (!["available", "gated"].includes(d.executor_availability))
      errors.push("executor_availability: available|gated");
  }
  if (d.kind === "SERVICE" && d.adapter !== true)
    errors.push("service: adapter must be true");
  if (typeof d.adapter !== "boolean") errors.push("adapter: boolean required");
  if (d.model_ref !== null && !isStr(d.model_ref)) errors.push("model_ref: string|null");
  const mp = d.memory_policy;
  if (!mp || !["isolated", "shared-read", "none"].includes(mp.mode)
      || !isStrArr(mp.shared_namespaces)
      || !["session", "project", "persistent"].includes(mp.retention)
      || typeof mp.write_requires_grant !== "boolean")
    errors.push("memory_policy: invalid");
  const ap = d.approval_policy;
  if (!ap || !["every_stage", "mutations", "none"].includes(ap.human_gate)
      || ap.approver !== "human" || typeof ap.stop_anytime !== "boolean")
    errors.push("approval_policy: invalid (approver must be human)");
  const pp = d.proof_policy;
  if (!pp || typeof pp.receipt_per_stage !== "boolean" || typeof pp.hash_chain !== "boolean"
      || !["none", "optional", "required"].includes(pp.anchor))
    errors.push("proof_policy: invalid");
  if (!Array.isArray(d.tutorial_steps)
      || !d.tutorial_steps.every((s: any) => s && isStr(s.id) && isStr(s.title) && isStr(s.body)))
    errors.push("tutorial_steps: [{id,title,body}] required");
  const hc = d.handoff_contract;
  if (!hc || !isStrArr(hc.consumes) || !isStrArr(hc.produces) || !isStrArr(hc.allowed_next))
    errors.push("handoff_contract: {consumes,produces,allowed_next} string[] required");
  const rp = d.recovery_policy;
  if (!rp || !["halt", "skip_with_receipt"].includes(rp.on_blocked)
      || !["halt", "retry_once", "rollback"].includes(rp.on_failure)
      || typeof rp.max_retries !== "number" || rp.max_retries < 0 || rp.max_retries > 3)
    errors.push("recovery_policy: invalid");
  // A permission cannot be both required and forbidden.
  if (isStrArr(d.required_permissions) && isStrArr(d.forbidden_actions)) {
    const clash = d.required_permissions.filter((p: string) => d.forbidden_actions.includes(p));
    if (clash.length) errors.push(`required∩forbidden: ${clash.join(", ")}`);
  }
  return { ok: errors.length === 0, errors };
}

export function assertAgentDNA(input: unknown): AgentDNA {
  const r = validateAgentDNA(input);
  if (!r.ok) throw new Error(`invalid AgentDNA: ${r.errors.join("; ")}`);
  return structuredClone(input) as AgentDNA;
}

// ------------------------------------------------------------ export / import

export interface AgentDNAEnvelope {
  format: typeof AGENT_DNA_FORMAT;
  format_version: number;
  exported_at: string;
  template: AgentDNA;
}

export function exportTemplate(dna: AgentDNA, now = new Date()): string {
  const clean = assertAgentDNA(dna); // also rejects secret fields
  const env: AgentDNAEnvelope = {
    format: AGENT_DNA_FORMAT,
    format_version: AGENT_DNA_FORMAT_VERSION,
    exported_at: now.toISOString(),
    template: clean,
  };
  return JSON.stringify(env, null, 2);
}

export function importTemplate(json: string): AgentDNA {
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { throw new Error("import: not JSON"); }
  const secrets = findSecretFields(parsed);
  if (secrets.length) throw new Error(`import: secret fields forbidden: ${secrets.join(", ")}`);
  const env = parsed as Partial<AgentDNAEnvelope>;
  if (env.format !== AGENT_DNA_FORMAT) throw new Error("import: unknown format");
  if (typeof env.format_version !== "number" || env.format_version > AGENT_DNA_FORMAT_VERSION)
    throw new Error(`import: unsupported format_version ${String(env.format_version)}`);
  return assertAgentDNA(env.template);
}

// -------------------------------------------------------------- instantiation

export interface PermissionGrant {
  permission: string;
  granted_by: "human";
  granted_at: string;
  scope: string; // project id or "*"
}

export interface AgentInstance {
  instance_id: string;
  /** Stable identity; survives model changes. Unique per instantiation. */
  identity_id: string;
  template_id: string;
  template_version: string;
  kind: AgentKind;
  name: string;
  model_ref: string | null;
  model_history: { model_ref: string | null; at: string }[];
  /** Starts EMPTY. Template ≠ authorization; grants are separate, human-only. */
  grants: PermissionGrant[];
  project_scope: string[];
  memory_namespace: string;
  status: "idle" | "running" | "blocked" | "stopped";
  created_at: string;
}

let counter = 0;
function uniqueId(prefix: string): string {
  counter += 1;
  const rand = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}-${counter.toString(36)}`;
}

export function instantiate(
  dna: AgentDNA,
  opts: { name?: string; projectScope?: string[]; now?: Date } = {},
): AgentInstance {
  const clean = assertAgentDNA(dna);
  if (clean.kind === "IDENTITY_SYSTEM")
    throw new Error(`ecosystem template ${clean.template_id} is not instantiable as an executor`);
  const now = (opts.now ?? new Date()).toISOString();
  const instance_id = uniqueId("inst");
  const project_scope = opts.projectScope ?? [...clean.project_scope];
  return {
    instance_id,
    identity_id: uniqueId("id"),
    template_id: clean.template_id,
    template_version: clean.version,
    kind: clean.kind,
    name: opts.name ?? clean.name,
    model_ref: clean.model_ref,
    model_history: [{ model_ref: clean.model_ref, at: now }],
    grants: [],
    project_scope,
    memory_namespace: `${project_scope[0] ?? "default"}:${instance_id}`,
    status: "idle",
    created_at: now,
  };
}

/** Model swap keeps identity, grants, memory namespace and history. */
export function changeModel(inst: AgentInstance, modelRef: string | null, now = new Date()): AgentInstance {
  return {
    ...structuredClone(inst),
    model_ref: modelRef,
    model_history: [...inst.model_history, { model_ref: modelRef, at: now.toISOString() }],
  };
}

// --------------------------------------------------------------- authorization

export type GrantRequester = { type: "human" } | { type: "AGENT"; instance_id: string };

export interface Decision { ok: boolean; reason: string }

/** Agents can never grant/expand permissions — theirs or anyone's. */
export function grantPermission(
  inst: AgentInstance, dna: AgentDNA, permission: string,
  requester: GrantRequester, scope = "*", now = new Date(),
): { instance: AgentInstance; decision: Decision } {
  if (requester.type !== "human")
    return { instance: inst, decision: { ok: false, reason: "DENIED: only a human via OSA Gate grants permissions; agents cannot expand permissions" } };
  if (dna.forbidden_actions.includes(permission))
    return { instance: inst, decision: { ok: false, reason: `DENIED: ${permission} is forbidden by template ${dna.template_id}` } };
  if (inst.grants.some((g) => g.permission === permission && g.scope === scope))
    return { instance: inst, decision: { ok: true, reason: "already granted" } };
  const next = structuredClone(inst);
  next.grants.push({ permission, granted_by: "human", granted_at: now.toISOString(), scope });
  return { instance: next, decision: { ok: true, reason: "granted by human" } };
}

export function revokePermission(inst: AgentInstance, permission: string): AgentInstance {
  const next = structuredClone(inst);
  next.grants = next.grants.filter((g) => g.permission !== permission);
  return next;
}

export function canPerform(inst: AgentInstance, dna: AgentDNA, permission: string, project?: string): Decision {
  if (dna.forbidden_actions.includes(permission))
    return { ok: false, reason: `DENIED: ${permission} forbidden by template` };
  const grant = inst.grants.find((g) => g.permission === permission
    && (g.scope === "*" || !project || g.scope === project));
  if (!grant)
    return { ok: false, reason: `DENIED: no human grant for ${permission} (template ≠ authorization)` };
  return { ok: true, reason: "granted" };
}

/** Logical isolation: own namespace, or declared shared namespace (read). */
export function canAccessMemory(
  inst: AgentInstance, dna: AgentDNA, namespace: string, mode: "read" | "write",
): Decision {
  if (dna.memory_policy.mode === "none") return { ok: false, reason: "DENIED: memory_policy none" };
  if (namespace === inst.memory_namespace) return { ok: true, reason: "own namespace" };
  if (mode === "read" && dna.memory_policy.mode === "shared-read"
      && dna.memory_policy.shared_namespaces.includes(namespace)
      && inst.grants.some((g) => g.permission === "memory:shared-read"))
    return { ok: true, reason: "shared-read with grant" };
  return { ok: false, reason: `DENIED: namespace ${namespace} isolated from ${inst.instance_id}` };
}

export function canAccessProject(inst: AgentInstance, project: string): Decision {
  if (inst.project_scope.includes("*") && inst.grants.some((g) => g.permission === "project:*"))
    return { ok: true, reason: "wildcard project grant" };
  if (inst.project_scope.includes(project)) return { ok: true, reason: "in project scope" };
  return { ok: false, reason: `DENIED: project ${project} outside instance scope` };
}

// ------------------------------------------------------------- team assembly

export interface OrderMember { dna: AgentDNA; instance: AgentInstance }
export interface HandoffEdge { from: string; to: string } // instance_ids

export type StageStatus = "READY" | "BLOCKED";
export interface OrderStage {
  index: number;
  instance_id: string;
  template_id: string;
  kind: AgentKind;
  executor_ref: string | null;
  status: StageStatus;
  blocked_reason?: string;
  required_permissions: string[];
  consumes: string[];
  produces: string[];
}

export interface AssembledOrder {
  ok: boolean;
  errors: string[];
  /** Linear execution order (Team Graph semantics: no cycles, no branches). */
  stages: OrderStage[];
}

/**
 * Validate + order a team. Handoff graph must be a single linear chain
 * covering every member (like packages/team-graph validateTeamGraph):
 * no cycles, indegree ≤ 1, outdegree ≤ 1, handoff artifact types must match,
 * ecosystem entries are never stages, unavailable executor => BLOCKED stage.
 */
export function assembleOrder(
  members: OrderMember[],
  edges: HandoffEdge[],
  opts: { availableExecutors?: ReadonlySet<string> } = {},
): AssembledOrder {
  const errors: string[] = [];
  const byId = new Map<string, OrderMember>();
  for (const m of members) {
    const v = validateAgentDNA(m.dna);
    if (!v.ok) errors.push(`${m.dna?.template_id ?? "?"}: ${v.errors.join("; ")}`);
    if (m.dna.kind === "IDENTITY_SYSTEM")
      errors.push(`${m.dna.template_id}: ecosystem entry cannot be a mission stage`);
    if (m.instance.template_id !== m.dna.template_id)
      errors.push(`${m.instance.instance_id}: instance/template mismatch`);
    if (byId.has(m.instance.instance_id)) errors.push(`duplicate instance ${m.instance.instance_id}`);
    byId.set(m.instance.instance_id, m);
  }
  if (members.length === 0) errors.push("empty team");
  const out = new Map<string, string>(), into = new Map<string, string>();
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) { errors.push(`edge ${e.from}->${e.to}: unknown instance`); continue; }
    if (e.from === e.to) errors.push(`self-handoff ${e.from}`);
    if (out.has(e.from)) errors.push(`${e.from}: branching handoff (linear order required)`);
    if (into.has(e.to)) errors.push(`${e.to}: merging handoff (linear order required)`);
    out.set(e.from, e.to); into.set(e.to, e.from);
    const a = byId.get(e.from)!.dna, b = byId.get(e.to)!.dna;
    if (a.handoff_contract.allowed_next.length && !a.handoff_contract.allowed_next.includes(b.template_id))
      errors.push(`handoff ${a.template_id}->${b.template_id}: not in allowed_next`);
    const shared = a.handoff_contract.produces.filter((p) => b.handoff_contract.consumes.includes(p));
    if (a.handoff_contract.produces.length && b.handoff_contract.consumes.length && shared.length === 0)
      errors.push(`handoff ${a.template_id}->${b.template_id}: no shared artifact type`);
  }
  // Linear chain covering all members: exactly one head, walk visits everyone.
  const heads = members.map((m) => m.instance.instance_id).filter((id) => !into.has(id));
  if (members.length > 1 && heads.length !== 1)
    errors.push(`expected exactly one chain head, got ${heads.length} (cycle or disconnected)`);
  const order: string[] = [];
  let cur: string | undefined = heads[0];
  const seen = new Set<string>();
  while (cur) {
    if (seen.has(cur)) { errors.push("handoff cycle detected"); break; }
    seen.add(cur); order.push(cur); cur = out.get(cur);
  }
  if (order.length !== members.length)
    errors.push(`chain covers ${order.length}/${members.length} members (cycle or disconnected)`);

  const stages: OrderStage[] = order.map((id, index) => {
    const { dna } = byId.get(id)!;
    let status: StageStatus = "READY";
    let blocked_reason: string | undefined;
    if (!dna.executor_ref) { status = "BLOCKED"; blocked_reason = "no executor_ref"; }
    else if (dna.executor_availability !== "available") {
      status = "BLOCKED";
      blocked_reason = `executor ${dna.executor_ref} is ${dna.executor_availability} (GATED)`;
    } else if (opts.availableExecutors && !opts.availableExecutors.has(dna.executor_ref)) {
      status = "BLOCKED";
      blocked_reason = `executor ${dna.executor_ref} unavailable in this runtime`;
    }
    return {
      index, instance_id: id, template_id: dna.template_id, kind: dna.kind,
      executor_ref: dna.executor_ref, status, blocked_reason,
      required_permissions: [...dna.required_permissions],
      consumes: [...dna.handoff_contract.consumes],
      produces: [...dna.handoff_contract.produces],
    };
  });
  return { ok: errors.length === 0, errors, stages };
}

/** Convenience: chain members in the given order. */
export function chainEdges(members: OrderMember[]): HandoffEdge[] {
  return members.slice(1).map((m, i) => ({
    from: members[i].instance.instance_id, to: m.instance.instance_id,
  }));
}

// ------------------------------------------------------------------- mission

export interface StageReceipt {
  index: number;
  instance_id: string;
  template_id: string;
  executor_ref: string | null;
  gate_approved: boolean;
  input_hash: string;
  output_hash: string;
  prev_hash: string;
  receipt_hash: string;
  at: string;
}

export type MissionStatus = "DONE" | "BLOCKED" | "DENIED" | "STOPPED" | "FAILED" | "INVALID";
export interface MissionResult {
  status: MissionStatus;
  reason: string;
  outputs: unknown[];
  receipts: StageReceipt[];
  stopped_at?: number;
}

export class OrderRunController {
  private stopped = false;
  stop(): void { this.stopped = true; }
  get isStopped(): boolean { return this.stopped; }
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const stable = (v: unknown): string => JSON.stringify(v ?? null);

export async function hashStageReceipt(r: Omit<StageReceipt, "receipt_hash">): Promise<string> {
  return sha256([r.prev_hash, r.index, r.instance_id, r.template_id,
    r.executor_ref ?? "", r.gate_approved, r.input_hash, r.output_hash].join("|"));
}

/** Independent verification: recompute every hash + chain linkage. */
export async function verifyReceiptChain(receipts: StageReceipt[]): Promise<Decision> {
  let prev = "GENESIS";
  for (const [i, r] of receipts.entries()) {
    if (r.index !== i) return { ok: false, reason: `receipt ${i}: index mismatch` };
    if (r.prev_hash !== prev) return { ok: false, reason: `receipt ${i}: prev_hash break` };
    if (!r.gate_approved) return { ok: false, reason: `receipt ${i}: no Human Gate approval` };
    const { receipt_hash, ...rest } = r;
    if ((await hashStageReceipt(rest)) !== receipt_hash)
      return { ok: false, reason: `receipt ${i}: hash mismatch (tampered)` };
    prev = receipt_hash;
  }
  return { ok: true, reason: `${receipts.length} receipts verified` };
}

export interface MissionHooks {
  /** Human Gate. Called before EVERY stage; false/missing => DENIED, no run. */
  gateApproved: (stage: OrderStage) => boolean | Promise<boolean>;
  /** Executes one stage. Only called after gate + grants + executor checks. */
  execute: (stage: OrderStage, input: unknown) => Promise<unknown> | unknown;
  controller?: OrderRunController;
  now?: () => Date;
}

/**
 * Run an assembled order linearly. Per stage, in order:
 * STOP check -> BLOCKED executor check -> Human Gate -> grant check ->
 * execute -> hash-chained receipt. Any refusal halts; nothing is faked.
 */
export async function runOrderMission(
  order: AssembledOrder, members: OrderMember[], input: unknown, hooks: MissionHooks,
): Promise<MissionResult> {
  if (!order.ok)
    return { status: "INVALID", reason: order.errors.join("; "), outputs: [], receipts: [] };
  const byId = new Map(members.map((m) => [m.instance.instance_id, m]));
  const outputs: unknown[] = [];
  const receipts: StageReceipt[] = [];
  let current: unknown = input;
  let prev = "GENESIS";
  for (const stage of order.stages) {
    if (hooks.controller?.isStopped)
      return { status: "STOPPED", reason: `STOP before stage ${stage.index} (${stage.template_id})`, outputs, receipts, stopped_at: stage.index };
    if (stage.status === "BLOCKED")
      return { status: "BLOCKED", reason: `stage ${stage.index} ${stage.template_id}: ${stage.blocked_reason}`, outputs, receipts, stopped_at: stage.index };
    const approved = await hooks.gateApproved(stage);
    if (!approved)
      return { status: "DENIED", reason: `Human Gate refused stage ${stage.index} (${stage.template_id})`, outputs, receipts, stopped_at: stage.index };
    const member = byId.get(stage.instance_id)!;
    for (const perm of stage.required_permissions) {
      const d = canPerform(member.instance, member.dna, perm);
      if (!d.ok)
        return { status: "DENIED", reason: `stage ${stage.index} ${stage.template_id}: ${d.reason}`, outputs, receipts, stopped_at: stage.index };
    }
    let output: unknown;
    try {
      output = await hooks.execute(stage, current);
    } catch (e) {
      return { status: "FAILED", reason: `stage ${stage.index} ${stage.template_id}: ${e instanceof Error ? e.message : String(e)}`, outputs, receipts, stopped_at: stage.index };
    }
    const base: Omit<StageReceipt, "receipt_hash"> = {
      index: stage.index, instance_id: stage.instance_id, template_id: stage.template_id,
      executor_ref: stage.executor_ref, gate_approved: true,
      input_hash: await sha256(stable(current)), output_hash: await sha256(stable(output)),
      prev_hash: prev, at: (hooks.now?.() ?? new Date()).toISOString(),
    };
    const receipt: StageReceipt = { ...base, receipt_hash: await hashStageReceipt(base) };
    receipts.push(receipt); outputs.push(output);
    prev = receipt.receipt_hash; current = output;
  }
  return { status: "DONE", reason: `${order.stages.length} stages, ${receipts.length} receipts`, outputs, receipts };
}
