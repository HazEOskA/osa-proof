// OSA CodeSpace etap B — tożsamość workspace nad istniejącym WorkspaceProvider.
// Nie jest drugim runtime: deleguje exec/writeFile/stop do handle providera
// (docker.ts / remote.ts / durable-executor), dodaje tożsamość, lifecycle,
// checkpoint/restore i Human Gate.
import { createHash, randomUUID } from "node:crypto";

export type LifecycleState = "CREATED" | "RUNNING" | "STOPPED" | "CHECKPOINTED" | "FAILED";

export interface ResourceLimits { cpu: number; memoryMb: number; diskMb: number; pids: number; timeoutMs: number; }

export interface PersonalWorkspace {
  workspace_id: string;
  agent_instance_id: string;
  owner_id: string;
  project_id: string;
  repository_ref: string;
  base_commit_sha: string;
  branch_ref: string;
  executor_ref: string;
  resource_limits: ResourceLimits;
  capability_scope: string[];
  lifecycle_state: LifecycleState;
  evidence_refs: string[];
  created_at: string;
  updated_at: string;
}

export interface Checkpoint {
  checkpoint_id: string;
  workspace_id: string;
  snapshot_sha256: string;
  files: Record<string, string>;
  created_at: string;
}

const TRANSITIONS: Record<LifecycleState, LifecycleState[]> = {
  CREATED: ["RUNNING", "FAILED"],
  RUNNING: ["STOPPED", "CHECKPOINTED", "FAILED"],
  STOPPED: ["RUNNING", "CHECKPOINTED", "FAILED"],
  CHECKPOINTED: ["RUNNING", "STOPPED", "FAILED"],
  FAILED: ["CREATED"],
};

export function createPersonalWorkspace(input: Omit<PersonalWorkspace, "workspace_id" | "lifecycle_state" | "evidence_refs" | "created_at" | "updated_at"> & { workspace_id?: string }): PersonalWorkspace {
  for (const k of ["agent_instance_id", "owner_id", "project_id", "repository_ref", "base_commit_sha", "branch_ref", "executor_ref"] as const) {
    if (!input[k]?.trim()) throw new Error(`workspace field required: ${k}`);
  }
  if (!/^[0-9a-f]{7,64}$/i.test(input.base_commit_sha)) throw new Error("base_commit_sha must be a git sha");
  const now = new Date().toISOString();
  return { ...input, workspace_id: input.workspace_id ?? `ws_${randomUUID()}`, lifecycle_state: "CREATED", evidence_refs: [], created_at: now, updated_at: now };
}

export function transition(ws: PersonalWorkspace, next: LifecycleState): PersonalWorkspace {
  if (!TRANSITIONS[ws.lifecycle_state].includes(next)) {
    throw new Error(`invalid lifecycle transition ${ws.lifecycle_state} -> ${next}`);
  }
  return { ...ws, lifecycle_state: next, updated_at: new Date().toISOString() };
}

export function hasCapability(ws: PersonalWorkspace, capability: string): boolean {
  return ws.capability_scope.includes(capability);
}

export function assertCapability(ws: PersonalWorkspace, capability: string): void {
  if (!hasCapability(ws, capability)) throw new Error(`CAPABILITY_DENIED: ${capability} not in scope of ${ws.workspace_id}`);
}

export function snapshotHash(files: Record<string, string>): string {
  const h = createHash("sha256");
  for (const path of Object.keys(files).sort()) {
    assertSafePath(path);
    h.update(path); h.update("\0"); h.update(files[path]); h.update("\0");
  }
  return h.digest("hex");
}

export function assertSafePath(path: string): void {
  if (path.startsWith("/") || path.split("/").includes("..") || path.includes("\\") || path.includes("\0")) {
    throw new Error(`PATH_ESCAPE_DENIED: ${path}`);
  }
}

export function makeCheckpoint(ws: PersonalWorkspace, files: Record<string, string>): Checkpoint {
  return {
    checkpoint_id: `ckpt_${randomUUID()}`,
    workspace_id: ws.workspace_id,
    snapshot_sha256: snapshotHash(files),
    files: { ...files },
    created_at: new Date().toISOString(),
  };
}

export function verifyCheckpoint(ckpt: Checkpoint): boolean {
  return snapshotHash(ckpt.files) === ckpt.snapshot_sha256;
}

/** Human Gate: operacje wykonawcze wymagają jawnej zgody człowieka. */
export interface GateRequest { action: string; workspace_id: string; scope: string; }
export function assertHumanGate(req: GateRequest, gateApproved: boolean): void {
  if (!gateApproved) throw new Error(`HUMAN_GATE_REQUIRED: ${req.action} on ${req.workspace_id} (${req.scope})`);
}
