/**
 * Canonical Code API boundary. This file is dependency-free so another server
 * can vendor it byte-for-byte; it creates no queue, executor or credential store.
 * Validation establishes shape only, never execution, signatures or issuer trust.
 */
export const CODE_CONTRACT_VERSION = "1.0.0" as const;
export const CODE_CACHE_TTL_SECONDS = 60 as const;
export const CODE_DEFAULT_PAGE_SIZE = 30 as const;
export const CODE_MAX_PAGE_SIZE = 100 as const;
export const CODE_MAX_PROMPT_CHARS = 8000 as const;

export const CODE_MODEL_IDS = [
  "auto", "osa-auto", "opencode",
  "nvidia/nemotron-3.5-lightning-free", "google/gemini-3-pro-preview",
] as const;
export type CodeModelId = typeof CODE_MODEL_IDS[number];
/** Aliases select a requested target; they do not prove availability or price. */
export const CODE_MODEL_ALIASES: Readonly<Record<string, CodeModelId>> = Object.freeze({
  auto: "auto",
  "osa auto": "osa-auto",
  "osa-auto": "osa-auto",
  osa_auto: "osa-auto",
  opencode: "opencode",
  nemotron: "nvidia/nemotron-3.5-lightning-free",
  "nvidia/nemotron-3.5-lightning-free": "nvidia/nemotron-3.5-lightning-free",
  gemini: "google/gemini-3-pro-preview",
  "gemini 3 pro preview": "google/gemini-3-pro-preview",
  "gemini-3-pro-preview": "google/gemini-3-pro-preview",
  "google/gemini-3-pro-preview": "google/gemini-3-pro-preview",
});

export type CodeVerificationStatus = "PASS" | "FAIL" | "UNKNOWN";
export type CodeCheckStatus = CodeVerificationStatus | "PENDING";
export interface CodeChecks {
  status: CodeCheckStatus;
  /** Null when the check count could not be established. Zero is not PASS. */
  total: number | null;
  url: string | null;
}
export interface CodeAuthor { name: string; login: string | null; avatarUrl: string | null }
export interface CodeCommit {
  sha: string;
  message: string;
  author: CodeAuthor;
  date: string;
  checks: CodeChecks;
}
export interface CodeRepo {
  owner: string;
  name: string;
  private: boolean;
  defaultBranch: string;
  openPRs: number | null;
  lastCommit: CodeCommit | null;
  checks: CodeChecks;
  description: string | null;
  language: string | null;
}
export interface CodeLabel { name: string; color: string }
export interface CodeIssue {
  id: number;
  number: number;
  title: string;
  status: "OPEN" | "CLOSED";
  labels: CodeLabel[];
  url: string;
  updatedAt: string;
  author: CodeAuthor | null;
  createdAt: string | null;
  body: string | null;
  comments: number | null;
  /** Issues without executable checks report UNKNOWN, not synthetic PASS. */
  checks: CodeChecks;
}
export interface CodePullRequest extends Omit<CodeIssue, "status"> {
  status: "OPEN" | "CLOSED" | "MERGED";
  draft: boolean;
  headSha: string;
}
export interface CodePagination { page: number; per_page: number }
export interface CodePaginationHeaders {
  "X-Page": string;
  "X-Per-Page": string;
  "X-Has-Next": "true" | "false" | "unknown";
  Link?: string;
}

export interface CodeTaskRequest {
  repo: string;
  prompt: string;
  model: CodeModelId;
  /** Requested maximum spend in USD. Zero does not certify a free provider. */
  budget: number;
}
export type CodeTaskState = "QUEUED" | "RUNNING" | "DONE" | "FAILED" | "UNKNOWN" | "CANCELLED";
export type CodeActionKind = "TASK_CREATE" | "PR_PROPOSE" | "MERGE_PROPOSE";
export type CodeDecisionGate = "AUTHENTICATION" | "REPOSITORY_ACCESS" | "MODEL" | "BUDGET" | "EXECUTOR" | "SIGNER" | "HUMAN_APPROVAL";
export interface CodeDecisionStep {
  gate: CodeDecisionGate;
  result: "ALLOW" | "DENY" | "UNKNOWN" | "APPROVAL_REQUIRED";
  reason: string;
}
export interface CodeDecisionTrace {
  schema: "osa.code_decision_trace.v1";
  action: CodeActionKind;
  /** Taken from the authenticated server session, never from POST input. */
  actorId: string;
  decision: "ALLOW" | "APPROVAL_REQUIRED" | "BLOCKED";
  steps: CodeDecisionStep[];
  createdAt: string;
}
/**
 * Structurally identical to the existing ActionReceiptV1. The runtime owns
 * canonical hashing, Ed25519 signing and verification; no crypto is reimplemented
 * here. Extra fields must not be inserted into the signed receipt.
 */
export interface CodeActionReceipt {
  schema: "osa.action_receipt.v1";
  agent_ai_id: string;
  runtime_id: string;
  run_id: string;
  execution_id: string;
  operation_id: string;
  parent_receipt_digest?: string;
  authority_digest: string;
  policy_digest: string;
  input_digest: string;
  request_digest: string;
  result_digest: string;
  evidence_refs: Array<{ evidence_id: string; evidence_sha256: string }>;
  timestamp: string;
  receipt_digest: string;
  signature: { alg: "Ed25519"; key_id: string; value: string };
}
export type CodeReceipt = CodeActionReceipt;
/** This object is hashed as ActionReceiptV1.result_digest, including the trace. */
export interface CodeReceiptResult {
  taskId: string;
  repo: string;
  model: CodeModelId;
  budget: number;
  status: CodeTaskState | "APPROVAL_REQUIRED" | "BLOCKED";
  decisionTraceHash: string;
}
export interface CodeReceiptVerification {
  /** Digests and signature verified using the claimed key. */
  integrity: CodeVerificationStatus;
  /** Independently pinned issuer key and expected binding verified. */
  provenance: CodeVerificationStatus;
}
interface CodeTaskIdentity {
  taskId: string;
  repo: string;
  model: CodeModelId;
  budget: number;
}
export interface CodeAcceptedTask extends CodeTaskIdentity {
  status: "QUEUED";
  receipt: CodeActionReceipt;
  receiptHash: string;
  receiptResult: CodeReceiptResult;
  decisionTrace: CodeDecisionTrace;
  decisionTraceHash: string;
  verification: CodeReceiptVerification;
}
/** Null receipt fields are only for legacy reads and require explicit UNKNOWN. */
export interface CodeTask extends CodeTaskIdentity {
  status: CodeTaskState;
  receipt: CodeActionReceipt | null;
  receiptHash: string | null;
  receiptResult: CodeReceiptResult | null;
  decisionTrace: CodeDecisionTrace | null;
  decisionTraceHash: string | null;
  verification: CodeReceiptVerification;
}
export type CodeErrorStatus = "UNKNOWN" | "APPROVAL_REQUIRED" | "BLOCKED";
export interface CodeApiError {
  error: { code: string; message: string };
  status: CodeErrorStatus;
  /** Seconds until caller-controlled retry, or null if upstream did not say. */
  retryAfter: number | null;
}
export const CODE_HTTP_ERROR_STATUS = {
  UNAUTHENTICATED: 401,
  SCOPE_DENIED: 403,
  REPOSITORY_NOT_FOUND_OR_PRIVATE: 404,
  APPROVAL_REQUIRED: 409,
  RATE_LIMITED: 429,
  EXECUTOR_UNAVAILABLE: 503,
  SIGNER_UNAVAILABLE: 503,
} as const;

export class CodeContractError extends Error {
  constructor(readonly code: string, readonly field: string) {
    // Do not echo rejected values: callers sometimes submit credentials.
    super(code + ": " + field);
    this.name = "CodeContractError";
  }
}
function invalid(code: string, field: string): never { throw new CodeContractError(code, field); }
function object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return invalid("CODE_INVALID_OBJECT", field);
  return value as Record<string, unknown>;
}
function onlyKeys(value: Record<string, unknown>, keys: readonly string[], field: string): void {
  if (Object.keys(value).some(key => !keys.includes(key))) invalid("CODE_UNKNOWN_FIELD", field);
}
function string(value: unknown, field: string, max = 500): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) return invalid("CODE_INVALID_STRING", field);
  return value;
}
function hash(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) return invalid("CODE_INVALID_HASH", field);
  return value;
}
function timestamp(value: unknown, field: string): string {
  const text = string(value, field, 40);
  const parsed = Date.parse(text);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(text) ||
      !Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 19) !== text.slice(0, 19))
    return invalid("CODE_INVALID_TIMESTAMP", field);
  return text;
}
export function normalizeCodeModel(value: unknown): CodeModelId {
  if (typeof value !== "string") return invalid("CODE_MODEL_NOT_ALLOWED", "model");
  const key = value.trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(CODE_MODEL_ALIASES, key)) return invalid("CODE_MODEL_NOT_ALLOWED", "model");
  return CODE_MODEL_ALIASES[key];
}
export function normalizeCodeRepo(value: unknown): string {
  if (typeof value !== "string") return invalid("CODE_INVALID_REPOSITORY", "repo");
  const repo = value.trim();
  const parts = repo.split("/");
  if (parts.length !== 2 || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(parts[0]) ||
      !/^[A-Za-z0-9_.-]{1,100}$/.test(parts[1]) || [".", ".."].includes(parts[1]))
    return invalid("CODE_INVALID_REPOSITORY", "repo");
  return repo;
}
export function validateCodeBudget(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER)
    return invalid("CODE_INVALID_BUDGET", "budget");
  return Object.is(value, -0) ? 0 : value;
}
/** A request cannot grant itself approval by supplying an approved flag. */
export function parseCodeTaskRequest(value: unknown): CodeTaskRequest {
  const body = object(value, "request");
  onlyKeys(body, ["repo", "prompt", "model", "budget"], "request");
  return {
    repo: normalizeCodeRepo(body.repo),
    prompt: string(body.prompt, "prompt", CODE_MAX_PROMPT_CHARS).trim(),
    model: normalizeCodeModel(body.model),
    budget: body.budget === undefined ? 0 : validateCodeBudget(body.budget),
  };
}
/** A guard predicate, not an approval store or authorization engine. */
export function requiresCodeBudgetApproval(budget: unknown): boolean { return validateCodeBudget(budget) > 0; }
export function parseCodePagination(value: URLSearchParams | Record<string, unknown>): CodePagination {
  function read(name: string, fallback: number, max: number): number {
    const raw = value instanceof URLSearchParams ? value.get(name) : value[name];
    if (value instanceof URLSearchParams && value.getAll(name).length > 1) return invalid("CODE_INVALID_PAGINATION", name);
    if (raw === undefined || raw === null) return fallback;
    if (!(typeof raw === "number" && Number.isSafeInteger(raw)) &&
        !(typeof raw === "string" && /^[1-9]\d*$/.test(raw))) return invalid("CODE_INVALID_PAGINATION", name);
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) return invalid("CODE_INVALID_PAGINATION", name);
    return parsed;
  }
  return { page: read("page", 1, Number.MAX_SAFE_INTEGER), per_page: read("per_page", CODE_DEFAULT_PAGE_SIZE, CODE_MAX_PAGE_SIZE) };
}
/** Format Retry-After only when actual upstream evidence supplies a delay. */
export function codeRetryAfterSeconds(value: string | null, nowMs: number = Date.now()): number | null {
  if (value === null || !value.trim() || !Number.isFinite(nowMs)) return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) {
    const seconds = Number(text);
    return Number.isSafeInteger(seconds) ? seconds : null;
  }
  // HTTP-date, not Date.parse's permissive treatment of bare numbers.
  if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d\d [A-Z][a-z]{2} \d{4} \d\d:\d\d:\d\d GMT$/.test(text)) return null;
  const at = Date.parse(text);
  return Number.isFinite(at) ? Math.max(0, Math.ceil((at - nowMs) / 1000)) : null;
}

const TASK_STATES: readonly CodeTaskState[] = ["QUEUED", "RUNNING", "DONE", "FAILED", "UNKNOWN", "CANCELLED"];
const TRACE_GATES: readonly CodeDecisionGate[] = ["AUTHENTICATION", "REPOSITORY_ACCESS", "MODEL", "BUDGET", "EXECUTOR", "SIGNER", "HUMAN_APPROVAL"];
const VERIFICATION_STATES: readonly CodeVerificationStatus[] = ["PASS", "FAIL", "UNKNOWN"];
function member(value: unknown, values: readonly string[], field: string): void {
  if (typeof value !== "string" || !values.includes(value)) invalid("CODE_INVALID_ENUM", field);
}
/** Only structural validation. A caller must separately verify canonical hashes. */
export function assertCodeDecisionTrace(value: unknown): asserts value is CodeDecisionTrace {
  const trace = object(value, "decisionTrace");
  onlyKeys(trace, ["schema", "action", "actorId", "decision", "steps", "createdAt"], "decisionTrace");
  if (trace.schema !== "osa.code_decision_trace.v1") invalid("CODE_INVALID_SCHEMA", "decisionTrace.schema");
  member(trace.action, ["TASK_CREATE", "PR_PROPOSE", "MERGE_PROPOSE"], "decisionTrace.action");
  string(trace.actorId, "decisionTrace.actorId", 200);
  member(trace.decision, ["ALLOW", "APPROVAL_REQUIRED", "BLOCKED"], "decisionTrace.decision");
  timestamp(trace.createdAt, "decisionTrace.createdAt");
  if (!Array.isArray(trace.steps) || trace.steps.length < 1 || trace.steps.length > 32) invalid("CODE_INVALID_TRACE", "decisionTrace.steps");
  for (const raw of trace.steps as unknown[]) {
    const step = object(raw, "decisionTrace.step");
    onlyKeys(step, ["gate", "result", "reason"], "decisionTrace.step");
    member(step.gate, TRACE_GATES, "decisionTrace.step.gate");
    member(step.result, ["ALLOW", "DENY", "UNKNOWN", "APPROVAL_REQUIRED"], "decisionTrace.step.result");
    string(step.reason, "decisionTrace.step.reason", 500);
  }
}
/** Checks a wire-format signature, NOT its mathematical validity or trust. */
export function assertCodeActionReceipt(value: unknown): asserts value is CodeActionReceipt {
  const receipt = object(value, "receipt");
  onlyKeys(receipt, ["schema", "agent_ai_id", "runtime_id", "run_id", "execution_id", "operation_id",
    "parent_receipt_digest", "authority_digest", "policy_digest", "input_digest", "request_digest",
    "result_digest", "evidence_refs", "timestamp", "receipt_digest", "signature"], "receipt");
  if (receipt.schema !== "osa.action_receipt.v1") invalid("CODE_INVALID_SCHEMA", "receipt.schema");
  for (const field of ["agent_ai_id", "runtime_id", "run_id", "execution_id", "operation_id"])
    string(receipt[field], "receipt." + field, 500);
  for (const field of ["authority_digest", "policy_digest", "input_digest", "request_digest", "result_digest", "receipt_digest"])
    hash(receipt[field], "receipt." + field);
  if (receipt.parent_receipt_digest !== undefined) hash(receipt.parent_receipt_digest, "receipt.parent_receipt_digest");
  timestamp(receipt.timestamp, "receipt.timestamp");
  if (!Array.isArray(receipt.evidence_refs) || receipt.evidence_refs.length > 1000) invalid("CODE_INVALID_EVIDENCE", "receipt.evidence_refs");
  for (const raw of receipt.evidence_refs as unknown[]) {
    const ref = object(raw, "receipt.evidence_ref");
    onlyKeys(ref, ["evidence_id", "evidence_sha256"], "receipt.evidence_ref");
    string(ref.evidence_id, "receipt.evidence_ref.evidence_id", 500);
    hash(ref.evidence_sha256, "receipt.evidence_ref.evidence_sha256");
  }
  const signature = object(receipt.signature, "receipt.signature");
  onlyKeys(signature, ["alg", "key_id", "value"], "receipt.signature");
  if (signature.alg !== "Ed25519") invalid("CODE_SIGNED_RECEIPT_REQUIRED", "receipt.signature.alg");
  string(signature.key_id, "receipt.signature.key_id", 200);
  if (typeof signature.value !== "string" || !/^[A-Za-z0-9_-]{85}[AQgw]$/.test(signature.value))
    invalid("CODE_INVALID_SIGNATURE", "receipt.signature.value");
}
function assertTaskIdentity(task: Record<string, unknown>, prefix: string): void {
  const id = string(task.taskId, prefix + ".taskId", 200);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) invalid("CODE_INVALID_TASK_ID", prefix + ".taskId");
  if (normalizeCodeRepo(task.repo) !== task.repo) invalid("CODE_INVALID_REPOSITORY", prefix + ".repo");
  if (!CODE_MODEL_IDS.includes(task.model as CodeModelId)) invalid("CODE_MODEL_NOT_ALLOWED", prefix + ".model");
  validateCodeBudget(task.budget);
}
export function assertCodeReceiptResult(value: unknown): asserts value is CodeReceiptResult {
  const result = object(value, "receiptResult");
  onlyKeys(result, ["taskId", "repo", "model", "budget", "status", "decisionTraceHash"], "receiptResult");
  assertTaskIdentity(result, "receiptResult");
  member(result.status, [...TASK_STATES, "APPROVAL_REQUIRED", "BLOCKED"], "receiptResult.status");
  hash(result.decisionTraceHash, "receiptResult.decisionTraceHash");
}
export function assertCodeTask(value: unknown, accepted = false): asserts value is CodeTask {
  const task = object(value, "task");
  onlyKeys(task, ["taskId", "repo", "model", "budget", "status", "receipt", "receiptHash", "receiptResult",
    "decisionTrace", "decisionTraceHash", "verification"], "task");
  assertTaskIdentity(task, "task");
  member(task.status, TASK_STATES, "task.status");
  if (accepted && task.status !== "QUEUED") invalid("CODE_TASK_NOT_ACCEPTED", "task.status");
  if (accepted && requiresCodeBudgetApproval(task.budget)) invalid("APPROVAL_REQUIRED", "task.budget");
  const verification = object(task.verification, "task.verification");
  onlyKeys(verification, ["integrity", "provenance"], "task.verification");
  member(verification.integrity, VERIFICATION_STATES, "task.verification.integrity");
  member(verification.provenance, VERIFICATION_STATES, "task.verification.provenance");
  if (task.receipt === null) {
    if (accepted) invalid("CODE_SIGNED_RECEIPT_REQUIRED", "task.receipt");
    if (task.receiptHash !== null || task.receiptResult !== null || task.decisionTrace !== null || task.decisionTraceHash !== null ||
        verification.integrity !== "UNKNOWN" || verification.provenance !== "UNKNOWN")
      invalid("CODE_LEGACY_RECEIPT_UNKNOWN_REQUIRED", "task.receipt");
    return;
  }
  assertCodeActionReceipt(task.receipt);
  assertCodeDecisionTrace(task.decisionTrace);
  hash(task.receiptHash, "task.receiptHash");
  hash(task.decisionTraceHash, "task.decisionTraceHash");
  if (task.receiptHash !== task.receipt.receipt_digest) invalid("CODE_RECEIPT_BINDING_MISMATCH", "task.receiptHash");
  assertCodeReceiptResult(task.receiptResult);
  const result = task.receiptResult;
  // The result records the signed action, which can precede today's GET status.
  for (const field of ["taskId", "repo", "model", "budget", "decisionTraceHash"] as const)
    if (result[field] !== task[field]) invalid("CODE_RECEIPT_BINDING_MISMATCH", "task.receiptResult." + field);
  if (accepted && (result.status !== "QUEUED" || task.decisionTrace.action !== "TASK_CREATE" ||
      task.decisionTrace.decision !== "ALLOW" || verification.integrity !== "PASS"))
    invalid("CODE_TASK_NOT_ACCEPTED", "task.receiptResult");
  if (verification.provenance === "PASS" && verification.integrity !== "PASS")
    invalid("CODE_PROVENANCE_WITHOUT_INTEGRITY", "task.verification");
}
export function assertCodeAcceptedTask(value: unknown): asserts value is CodeAcceptedTask { assertCodeTask(value, true); }

/** JSON Schema source used to generate the checked-in OpenAPI contract. */
type CodeSchema = Record<string, unknown>;
const ref = (name: string): CodeSchema => ({ $ref: "#/components/schemas/" + name });
const nullable = (schema: CodeSchema): CodeSchema => ({ anyOf: [schema, { type: "null" }] });
const textSchema = (maxLength = 500): CodeSchema => ({ type: "string", minLength: 1, maxLength });
const hashSchema: CodeSchema = { type: "string", pattern: "^[a-f0-9]{64}$" };
const timestampSchema: CodeSchema = { type: "string", format: "date-time", pattern: "^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(?:\\.\\d{1,3})?Z$" };
const strictObject = (properties: Record<string, CodeSchema>, required = Object.keys(properties)): CodeSchema =>
  ({ type: "object", properties, required, additionalProperties: false });
const repoSchema: CodeSchema = {
  type: "string",
  pattern: "^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/(?!\\.{1,2}$)[A-Za-z0-9_.-]{1,100}$",
};
const budgetSchema: CodeSchema = {
  type: "number", minimum: 0, maximum: Number.MAX_SAFE_INTEGER, default: 0,
  description: "Requested spend limit in USD; every positive value requires human approval before enqueue. Zero is not evidence that a provider is free.",
};
const modelInputPattern = "^\\s*(?:" + Object.keys(CODE_MODEL_ALIASES).map(alias =>
  alias.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/[a-z]/g, char => "[" + char + char.toUpperCase() + "]")).join("|") + ")\\s*$";
const verificationSchema = strictObject({
  integrity: { type: "string", enum: VERIFICATION_STATES },
  provenance: { type: "string", enum: VERIFICATION_STATES },
});
const taskProperties: Record<string, CodeSchema> = {
  taskId: { type: "string", minLength: 1, maxLength: 200, pattern: "^[A-Za-z0-9_-]+$" },
  repo: repoSchema,
  model: ref("CodeModel"),
  budget: budgetSchema,
  status: { type: "string", enum: TASK_STATES },
  receipt: nullable(ref("CodeActionReceipt")),
  receiptHash: nullable(hashSchema),
  receiptResult: nullable(ref("CodeReceiptResult")),
  decisionTrace: nullable(ref("CodeDecisionTrace")),
  decisionTraceHash: nullable(hashSchema),
  verification: ref("CodeReceiptVerification"),
};
export const CODE_SCHEMAS: Readonly<Record<string, CodeSchema>> = {
  CodeModel: { type: "string", enum: CODE_MODEL_IDS, description: "Requested target only; availability and cost are separately checked by the executing server." },
  CodeChecks: {
    ...strictObject({
      status: { type: "string", enum: ["PASS", "FAIL", "PENDING", "UNKNOWN"] },
      total: nullable({ type: "integer", minimum: 0 }),
      url: nullable({ type: "string", format: "uri" }),
    }),
    description: "UNKNOWN when absent, unavailable or not applicable. A successful empty check list is not PASS.",
    allOf: [{ if: { properties: { status: { const: "PASS" } } }, then: { properties: { total: { type: "integer", minimum: 1 } } } }],
  },
  CodeAuthor: strictObject({ name: textSchema(), login: nullable(textSchema()), avatarUrl: nullable({ type: "string", format: "uri" }) }),
  CodeCommit: strictObject({
    sha: { type: "string", pattern: "^(?:[a-f0-9]{40}|[a-f0-9]{64})$" }, message: textSchema(65536),
    author: ref("CodeAuthor"), date: timestampSchema, checks: ref("CodeChecks"),
  }),
  CodeRepo: strictObject({
    owner: textSchema(39), name: textSchema(100), private: { type: "boolean" }, defaultBranch: textSchema(255),
    openPRs: nullable({ type: "integer", minimum: 0 }), lastCommit: nullable(ref("CodeCommit")), checks: ref("CodeChecks"),
    description: nullable({ type: "string", maxLength: 65536 }), language: nullable(textSchema()),
  }),
  CodeLabel: strictObject({ name: textSchema(), color: { type: "string", pattern: "^[a-fA-F0-9]{6}$" } }),
  CodeIssue: strictObject({
    id: { type: "integer", minimum: 1 }, number: { type: "integer", minimum: 1 }, title: textSchema(4096),
    status: { type: "string", enum: ["OPEN", "CLOSED"] }, labels: { type: "array", items: ref("CodeLabel") },
    url: { type: "string", format: "uri" }, updatedAt: timestampSchema, checks: ref("CodeChecks"),
    author: nullable(ref("CodeAuthor")), createdAt: nullable(timestampSchema),
    body: nullable({ type: "string", maxLength: 262144 }), comments: nullable({ type: "integer", minimum: 0 }),
  }),
  CodePullRequest: strictObject({
    id: { type: "integer", minimum: 1 }, number: { type: "integer", minimum: 1 }, title: textSchema(4096),
    status: { type: "string", enum: ["OPEN", "CLOSED", "MERGED"] }, labels: { type: "array", items: ref("CodeLabel") },
    url: { type: "string", format: "uri" }, updatedAt: timestampSchema, checks: ref("CodeChecks"),
    author: nullable(ref("CodeAuthor")), createdAt: nullable(timestampSchema),
    body: nullable({ type: "string", maxLength: 262144 }), comments: nullable({ type: "integer", minimum: 0 }),
    draft: { type: "boolean" }, headSha: { type: "string", pattern: "^(?:[a-f0-9]{40}|[a-f0-9]{64})$" },
  }),
  CodeTaskRequest: strictObject({
    repo: { ...repoSchema, pattern: "^\\s*" + String(repoSchema.pattern).slice(1, -1).replace("(?!\\.{1,2}$)", "(?!\\.{1,2}\\s*$)") + "\\s*$" },
    prompt: { type: "string", minLength: 1, maxLength: CODE_MAX_PROMPT_CHARS, pattern: "\\S" },
    model: { type: "string", pattern: modelInputPattern,
      description: "Alias matching is case-insensitive after trimming. The server persists the canonical CodeModel identifier.",
      "x-osa-normalization": { trim: true, case: "lower", aliases: CODE_MODEL_ALIASES } },
    budget: budgetSchema,
  }, ["repo", "prompt", "model"]),
  CodeDecisionStep: strictObject({
    gate: { type: "string", enum: TRACE_GATES },
    result: { type: "string", enum: ["ALLOW", "DENY", "UNKNOWN", "APPROVAL_REQUIRED"] }, reason: textSchema(),
  }),
  CodeDecisionTrace: strictObject({
    schema: { const: "osa.code_decision_trace.v1" },
    action: { type: "string", enum: ["TASK_CREATE", "PR_PROPOSE", "MERGE_PROPOSE"] },
    actorId: textSchema(200), decision: { type: "string", enum: ["ALLOW", "APPROVAL_REQUIRED", "BLOCKED"] },
    steps: { type: "array", minItems: 1, maxItems: 32, items: ref("CodeDecisionStep") }, createdAt: timestampSchema,
  }),
  CodeActionReceipt: strictObject({
    schema: { const: "osa.action_receipt.v1" },
    agent_ai_id: textSchema(), runtime_id: textSchema(), run_id: textSchema(), execution_id: textSchema(), operation_id: textSchema(),
    parent_receipt_digest: hashSchema, authority_digest: hashSchema, policy_digest: hashSchema,
    input_digest: hashSchema, request_digest: hashSchema, result_digest: hashSchema,
    evidence_refs: { type: "array", maxItems: 1000, items: strictObject({ evidence_id: textSchema(), evidence_sha256: hashSchema }) },
    timestamp: timestampSchema, receipt_digest: hashSchema,
    signature: strictObject({ alg: { const: "Ed25519" }, key_id: textSchema(200), value: { type: "string", pattern: "^[A-Za-z0-9_-]{85}[AQgw]$" } }),
  }, ["schema", "agent_ai_id", "runtime_id", "run_id", "execution_id", "operation_id", "authority_digest", "policy_digest",
    "input_digest", "request_digest", "result_digest", "evidence_refs", "timestamp", "receipt_digest", "signature"]),
  CodeReceiptResult: strictObject({
    taskId: taskProperties.taskId, repo: repoSchema, model: ref("CodeModel"), budget: budgetSchema,
    status: { type: "string", enum: [...TASK_STATES, "APPROVAL_REQUIRED", "BLOCKED"] }, decisionTraceHash: hashSchema,
  }),
  CodeReceiptVerification: {
    ...verificationSchema,
    description: "PASS integrity requires actual digest/signature verification; PASS provenance additionally requires an independently trusted issuer key and expected binding. Schema validation proves neither.",
    allOf: [{ if: { properties: { provenance: { const: "PASS" } } }, then: { properties: { integrity: { const: "PASS" } } } }],
  },
  CodeTask: {
    ...strictObject(taskProperties),
    description: "Existing runtime projection. ReceiptResult records the signed action; it may precede the current GET status. Null receipt fields are legacy-only and both verification statuses must be UNKNOWN.",
    allOf: [{
      if: { properties: { receipt: { type: "null" } } },
      then: { properties: {
        receiptHash: { type: "null" }, receiptResult: { type: "null" }, decisionTrace: { type: "null" },
        decisionTraceHash: { type: "null" },
        verification: { properties: { integrity: { const: "UNKNOWN" }, provenance: { const: "UNKNOWN" } } },
      } },
      else: { properties: {
        receiptHash: hashSchema, receiptResult: ref("CodeReceiptResult"), decisionTrace: ref("CodeDecisionTrace"), decisionTraceHash: hashSchema,
      } },
    }],
  },
  CodeAcceptedTask: {
    ...strictObject({
      ...taskProperties, budget: { ...budgetSchema, const: 0 }, status: { const: "QUEUED" }, receipt: ref("CodeActionReceipt"), receiptHash: hashSchema,
      receiptResult: { allOf: [ref("CodeReceiptResult"), { properties: { status: { const: "QUEUED" } } }] },
      decisionTrace: { allOf: [ref("CodeDecisionTrace"), { properties: { action: { const: "TASK_CREATE" }, decision: { const: "ALLOW" } } }] },
      decisionTraceHash: hashSchema,
      verification: { allOf: [ref("CodeReceiptVerification"), { properties: { integrity: { const: "PASS" } } }] },
    }),
    description: "202 only after durable runtime acceptance and a real Ed25519 receipt. Missing executor or signer returns 503, never an unsigned queued placeholder.",
  },
  CodeApiError: strictObject({
    error: strictObject({ code: { type: "string", pattern: "^[A-Z][A-Z0-9_]*$" }, message: textSchema(2000) }),
    status: { type: "string", enum: ["UNKNOWN", "APPROVAL_REQUIRED", "BLOCKED"] },
    retryAfter: nullable({ type: "integer", minimum: 0 }),
  }),
};

function codeErrorResponse(description: string): Record<string, unknown> {
  return {
    description,
    headers: {
      "Retry-After": { description: "Only when supplied by upstream; seconds. No automatic retry.", schema: { type: "integer", minimum: 0 } },
      "Cache-Control": { schema: { type: "string", const: "no-store" } },
    },
    content: { "application/json": { schema: ref("CodeApiError") } },
  };
}
const commonErrorResponses = {
  "400": codeErrorResponse("Malformed input, repository or pagination."),
  "401": codeErrorResponse("An authenticated server session is required."),
  "403": codeErrorResponse("Session scope or GitHub permission denied."),
  "404": codeErrorResponse("Not found or private; do not reveal private resource existence."),
  "429": codeErrorResponse("GitHub rate limit. Body status UNKNOWN, retryAfter mirrors Retry-After or is null. Do not retry automatically."),
  "502": codeErrorResponse("Upstream error; no successful state could be established."),
  "503": codeErrorResponse("Required server-side credential, executor or signer is unavailable."),
};
const pageParameters = [
  { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER, default: 1 } },
  { name: "per_page", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: CODE_MAX_PAGE_SIZE, default: CODE_DEFAULT_PAGE_SIZE } },
];
const repoParameters = [
  { name: "owner", in: "path", required: true, schema: textSchema(39) },
  { name: "repo", in: "path", required: true, schema: textSchema(100) },
];
const stateParameter = { name: "state", in: "query", required: false, schema: { type: "string", enum: ["open", "closed", "all"], default: "open" } };
function codeListOperation(operationId: string, schemaName: string, description: string, parameters: unknown[]) {
  return {
    operationId, summary: description, parameters,
    "x-osa-auth": "PUBLIC_REPOSITORIES_ANONYMOUS_PRIVATE_REPOSITORIES_SERVER_OAUTH",
    "x-osa-cache-seconds": CODE_CACHE_TTL_SECONDS,
    "x-osa-cache-scope": "Public namespace or authenticated identity plus OAuth grant, repository, endpoint, ref, page and filters. Authorize before private cache lookup.",
    "x-osa-automatic-retry": false,
    responses: {
      "200": {
        description: "Raw array from server-side GitHub API. Never return credentials. UNKNOWN check state when unavailable.",
        headers: {
          Link: { description: "Relative same-origin links for next/prev pages when known.", schema: { type: "string" } },
          "X-Page": { schema: { type: "integer", minimum: 1 } },
          "X-Per-Page": { schema: { type: "integer", minimum: 1, maximum: CODE_MAX_PAGE_SIZE } },
          "X-Has-Next": { schema: { type: "string", enum: ["true", "false", "unknown"] } },
          "Cache-Control": { description: "Private responses must be no-store; the 60 second cache belongs to the authorized server adapter.", schema: { type: "string" } },
        },
        content: { "application/json": { schema: { type: "array", items: ref(schemaName) } } },
      },
      ...commonErrorResponses,
      "504": codeErrorResponse("GITHUB_TIMEOUT: the upstream read timed out. Body status UNKNOWN; retry only on explicit user action."),
    },
  };
}
/** Deterministic contract document. It is an API specification, not deployment evidence. */
export function buildCodeOpenApiDocument(): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema",
    info: {
      title: "OSA Proof Code contract",
      version: CODE_CONTRACT_VERSION,
      description: "Canonical repository/frontend boundary. Implementation lives in the coding-agent-platform server adapters using its existing OAuth/session/task runtime. A schema or test does not establish deployed WORKING. Mutations never merge automatically.",
    },
    servers: [{ url: "/" }],
    "x-osa-implementation-status": "CONTRACT_ONLY_VERIFY_ADAPTER_AND_DEPLOYMENT_SEPARATELY",
    "x-osa-secrets": "OAuth tokens, model credentials and signing private keys stay server-side; never in DTOs, browser bundles, APKs or logs.",
    "x-osa-session": "The adapter's existing authenticated server session. This contract does not create another login or approval system.",
    paths: {
      "/api/code/repos": {
        get: codeListOperation("listCodeRepositories", "CodeRepo", "List repositories visible to this request.", [
          { name: "owner", in: "query", required: false, schema: textSchema(39),
            description: "Public owner to list; anonymous requests require this or a server-configured public default. Authenticated listing may use the caller's existing GitHub grant." },
          ...pageParameters,
        ]),
      },
      "/api/code/repos/{owner}/{repo}/commits": {
        get: codeListOperation("listCodeCommits", "CodeCommit", "Read public commits anonymously, or private commits through the caller's server-side GitHub OAuth grant.", [
          ...repoParameters, ...pageParameters, { name: "ref", in: "query", required: false, schema: textSchema(255) },
        ]),
      },
      "/api/code/repos/{owner}/{repo}/issues": {
        get: codeListOperation("listCodeIssues", "CodeIssue", "List issues, excluding pull request records returned by GitHub's issues API.", [
          ...repoParameters, ...pageParameters, stateParameter,
        ]),
      },
      "/api/code/repos/{owner}/{repo}/pulls": {
        get: codeListOperation("listCodePullRequests", "CodePullRequest", "List pull requests and check summaries. No merge mutation is provided.", [
          ...repoParameters, ...pageParameters, stateParameter,
        ]),
      },
      "/api/code/tasks": {
        post: {
          operationId: "createCodeTask",
          summary: "Submit to the existing durable task runtime after authorization, cost and signer checks.",
          "x-osa-auth": "EXISTING_SERVER_SESSION_REQUIRED",
          "x-osa-human-approval": "Every positive budget returns 409 APPROVAL_REQUIRED before enqueue. Request flags cannot grant approval. Zero budget still requires confirmed cost policy.",
          "x-osa-mutations": "Use the adapter's existing same-origin/CSRF guard. No merge, deploy or publish authority is implied.",
          requestBody: { required: true, content: { "application/json": { schema: ref("CodeTaskRequest") } } },
          responses: {
            "202": {
              description: "Durably accepted. Signed action receipt binds request, result and decision trace. Do not return this for an in-memory placeholder or a missing executor.",
              headers: { "Cache-Control": { schema: { type: "string", const: "no-store" } } },
              content: { "application/json": { schema: ref("CodeAcceptedTask") } },
            },
            ...commonErrorResponses,
            "409": codeErrorResponse("APPROVAL_REQUIRED: positive budget needs a human-bound decision; no task or provider execution has started."),
            "413": codeErrorResponse("CODE_REQUEST_TOO_LARGE: the request body exceeds the 64 KiB byte limit. Reading is stopped before admission."),
            "415": codeErrorResponse("CODE_JSON_REQUIRED: the request must use application/json."),
          },
        },
      },
      "/api/code/tasks/{id}": {
        get: {
          operationId: "getCodeTask",
          summary: "Read a task through existing session, tenant and ownership checks.",
          "x-osa-auth": "EXISTING_SERVER_SESSION_REQUIRED",
          parameters: [{ name: "id", in: "path", required: true, schema: taskProperties.taskId }],
          responses: {
            "200": {
              description: "Projection of existing runtime evidence. UNKNOWN remains UNKNOWN; DONE is not a substitute for receipt verification.",
              headers: { "Cache-Control": { schema: { type: "string", const: "no-store" } } },
              content: { "application/json": { schema: ref("CodeTask") } },
            },
            ...commonErrorResponses,
            "409": codeErrorResponse("CODE_TASK_UNATTESTED: this owned legacy task has no verifiable Code budget or signed receipt. Body status UNKNOWN; do not fabricate budget zero or a Code execution state."),
          },
        },
      },
    },
    components: { schemas: CODE_SCHEMAS },
  };
}
