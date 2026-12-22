// OSA CodeSpace etap D — Proof Engine.
// Append-only dziennik zdarzeń workspace z hash-chainem (tamper-evident).
// Sekrety są redagowane PRZED zapisem i hashem — nigdy nie trafiają do logu.
// Receipt: wyłącznie referencja do istniejącego systemu OSA Proof;
// silnik niczego nie wystawia i nie wymyśla receiptów.
import { createHash } from "node:crypto";
import { assertSafePath } from "./identity";

export type ProofEventType =
  | "workspace.created" | "workspace.started" | "workspace.stopped"
  | "file.changed"
  | "command.started" | "command.completed"
  | "build.completed" | "test.completed"
  | "checkpoint.created" | "verification.completed"
  | "approval.required" | "approval.granted"
  | "pr.prepared";

export const PROOF_EVENT_TYPES: readonly ProofEventType[] = [
  "workspace.created", "workspace.started", "workspace.stopped",
  "file.changed", "command.started", "command.completed",
  "build.completed", "test.completed", "checkpoint.created",
  "verification.completed", "approval.required", "approval.granted",
  "pr.prepared",
];

export interface ProofEvent {
  seq: number;
  type: ProofEventType;
  workspace_id: string;
  agent_instance_id: string;
  actor_id: string;
  at: string;
  payload: Record<string, unknown>;
  prev_hash: string;
  event_hash: string;
}

export const GENESIS_HASH = "0".repeat(64);

// --- Redakcja sekretów -----------------------------------------------------
// Kolejność ma znaczenie: najpierw bloki kluczy i znane prefiksy tokenów,
// potem pary klucz=wartość. Hash snapshotu (goły hex) celowo NIE jest
// redagowany — to dowód, nie sekret.
const REDACTIONS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED:private-key]"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [REDACTED]"],
  [/\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/g, "[REDACTED:token]"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED:jwt]"],
  [/((?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|authorization)\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi, "$1[REDACTED]"],
  [/([A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)[A-Z0-9_]*\s*=\s*)(\S+)/g, "$1[REDACTED]"],
];

export function redactSecrets(text: string): string {
  let out = text;
  for (const [re, sub] of REDACTIONS) out = out.replace(re, sub);
  return out;
}

const SECRET_KEY = /(password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|authorization|credential)/i;

export function redactValue(value: unknown): unknown {
  if (typeof value === "string") return redactSecrets(value);
  if (Array.isArray(value)) return value.map(redactValue);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY.test(k) && typeof v === "string" && v ? "[REDACTED]" : redactValue(v);
    }
    return out;
  }
  return value;
}

// --- Receipt: tylko ref do istniejącego systemu ---------------------------
const RECEIPT_REF = /^(rcp_[0-9a-f]{8,64}|receipt:[A-Za-z0-9][A-Za-z0-9_-]{2,}|#\d+)$/;
export function assertReceiptRef(ref: string | undefined): string {
  if (!ref || !RECEIPT_REF.test(ref.trim())) {
    throw new Error("RECEIPT_REF_REQUIRED: podaj referencję do istniejącego receiptu OSA Proof (silnik nie wystawia receiptów)");
  }
  return ref.trim();
}

// --- Hash-chain -------------------------------------------------------------
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

export function hashEvent(e: Omit<ProofEvent, "event_hash">): string {
  return createHash("sha256").update(e.prev_hash).update("\0").update(canonical(e)).digest("hex");
}

function validatePayload(type: ProofEventType, p: Record<string, unknown>): void {
  const need = (cond: boolean, msg: string) => { if (!cond) throw new Error(`PROOF_EVENT_INVALID ${type}: ${msg}`); };
  switch (type) {
    case "file.changed":
      need(typeof p.path === "string" && !!p.path, "path required");
      assertSafePath(p.path as string);
      break;
    case "command.started":
      need(typeof p.command === "string" && !!p.command, "command required");
      break;
    case "command.completed":
      need(typeof p.command === "string" && !!p.command, "command required");
      need(Number.isInteger(p.exit_code), "exit_code (integer) required");
      break;
    case "build.completed":
    case "test.completed":
      need(["PASS", "FAIL", "BLOCKED"].includes(String(p.status)), "status PASS|FAIL|BLOCKED required");
      need(Number.isInteger(p.exit_code), "exit_code (integer) required");
      break;
    case "checkpoint.created":
      need(/^[0-9a-f]{64}$/.test(String(p.snapshot_sha256)), "snapshot_sha256 (64 hex) required");
      break;
    case "verification.completed":
      need(["PASS", "FAIL", "BLOCKED"].includes(String(p.verdict)), "verdict PASS|FAIL|BLOCKED required");
      need(/^[0-9a-f]{64}$/.test(String(p.snapshot_sha256)), "snapshot_sha256 (64 hex) required");
      break;
    case "approval.granted":
      need(typeof p.approver_id === "string" && !!p.approver_id, "approver_id required");
      need(p.approver_kind === "human", "approver_kind must be human");
      break;
    case "pr.prepared":
      need(/^[0-9a-f]{7,64}$/i.test(String(p.base_commit_sha)), "base_commit_sha required");
      need(/^[0-9a-f]{64}$/.test(String(p.snapshot_sha256)), "snapshot_sha256 (64 hex) required");
      assertReceiptRef(p.receipt_ref as string | undefined);
      break;
    default:
      break;
  }
}

export class ProofEngine {
  readonly workspace_id: string;
  readonly agent_instance_id: string;
  #events: ProofEvent[] = [];

  constructor(workspace_id: string, agent_instance_id: string) {
    if (!workspace_id?.trim() || !agent_instance_id?.trim()) throw new Error("workspace_id and agent_instance_id required");
    this.workspace_id = workspace_id;
    this.agent_instance_id = agent_instance_id;
  }

  record(type: ProofEventType, payload: Record<string, unknown> = {}, actor_id = this.agent_instance_id): ProofEvent {
    if (!PROOF_EVENT_TYPES.includes(type)) throw new Error(`PROOF_EVENT_UNKNOWN: ${type}`);
    validatePayload(type, payload);
    // Agent nie zatwierdza własnego wyniku — także na poziomie dziennika.
    if (type === "approval.granted" && payload.approver_id === this.agent_instance_id) {
      throw new Error("SELF_APPROVAL_DENIED: agent cannot approve its own result");
    }
    const prev = this.#events[this.#events.length - 1];
    const base: Omit<ProofEvent, "event_hash"> = {
      seq: this.#events.length + 1,
      type,
      workspace_id: this.workspace_id,
      agent_instance_id: this.agent_instance_id,
      actor_id,
      at: new Date().toISOString(),
      payload: redactValue(payload) as Record<string, unknown>,
      prev_hash: prev ? prev.event_hash : GENESIS_HASH,
    };
    const event: ProofEvent = { ...base, event_hash: hashEvent(base) };
    this.#events.push(event);
    return structuredClone(event);
  }

  /** Kopia — mutacja zwróconej listy nie rusza dziennika. */
  events(): ProofEvent[] {
    return structuredClone(this.#events);
  }

  headHash(): string {
    return this.#events[this.#events.length - 1]?.event_hash ?? GENESIS_HASH;
  }

  verify(): boolean {
    return verifyChain(this.#events);
  }
}

/** Weryfikacja łańcucha: ciągłość seq, linki prev_hash i przeliczenie hashy. */
export function verifyChain(events: ProofEvent[]): boolean {
  let prev = GENESIS_HASH;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.seq !== i + 1 || e.prev_hash !== prev) return false;
    const { event_hash, ...rest } = e;
    if (hashEvent(rest) !== event_hash) return false;
    prev = event_hash;
  }
  return true;
}
