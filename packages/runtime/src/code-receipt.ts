import { createPublicKey } from "node:crypto";
import type { AgentIdentityV1 } from "../../contracts/src/trust";
import {
  assertCodeActionReceipt, assertCodeDecisionTrace, assertCodeReceiptResult,
  normalizeCodeModel, normalizeCodeRepo, parseCodeTaskRequest, validateCodeBudget,
  type CodeActionKind, type CodeActionReceipt, type CodeDecisionTrace,
  type CodeReceiptResult, type CodeReceiptVerification, type CodeTaskRequest,
} from "../../contracts/src/code";
import type { CanonicalSigner } from "../../identity/src/agent-crypto";
import { digest } from "../../proof-core/src/canonical";
import { createActionReceiptV1, verifyActionReceiptV1 } from "./trust";

export interface CodeReceiptBundle {
  receipt: CodeActionReceipt;
  receiptHash: string;
  receiptResult: CodeReceiptResult;
  decisionTrace: CodeDecisionTrace;
  decisionTraceHash: string;
  verification: CodeReceiptVerification;
}
export interface CodeReceiptExpectedBinding {
  taskId: string;
  repo: string;
  model: string;
  budget: number;
  actorId: string;
  action: CodeActionKind;
  status?: CodeReceiptResult["status"];
  runtimeId?: string;
  executionId?: string;
  operationId?: string;
}
export interface CreateCodeActionReceiptInput {
  request: CodeTaskRequest;
  taskId: string;
  status: CodeReceiptResult["status"];
  decisionTrace: CodeDecisionTrace;
  /** All fields below are supplied by the trusted host/session, not request JSON. */
  actorId: string;
  authority: Record<string, unknown>;
  policy: Record<string, unknown>;
  issuer: AgentIdentityV1;
  runtimeId: string;
  runId: string;
  executionId: string;
  operationId: string;
  parentReceiptDigest?: string;
}
export interface VerifyCodeActionReceiptInput {
  bundle: unknown;
  /** Expected original request and authority come from trusted saved context. */
  request: CodeTaskRequest;
  authority: Record<string, unknown>;
  policy: Record<string, unknown>;
  expected: CodeReceiptExpectedBinding;
  /** Claimed identity can establish signature integrity, never issuer trust. */
  issuer?: AgentIdentityV1;
  /** A key/identity obtained independently, outside the untrusted bundle. */
  trustedIssuer?: AgentIdentityV1;
}
export interface CodeReceiptVerificationResult extends CodeReceiptVerification { errors: string[] }

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error("CODE_RECEIPT_OBJECT_REQUIRED");
  return value as Record<string, unknown>;
}
function authorityPayload(actorId: string, authority: Record<string, unknown>) {
  if (typeof actorId !== "string" || !actorId.trim() || actorId.length > 200) throw new Error("CODE_RECEIPT_ACTOR_REQUIRED");
  return { schema: "osa.code_authority.v1", actorId, context: record(authority) };
}
function policyPayload(policy: Record<string, unknown>) {
  return { schema: "osa.code_policy.v1", policy: record(policy) };
}
/** Domain-separated request binding, reusing the canonical digest implementation. */
export function codeActionRequestPayload(action: CodeActionKind, request: CodeTaskRequest) {
  return { schema: "osa.code_action_request.v1", action, request: parseCodeTaskRequest(request) };
}
function identityValid(identity: AgentIdentityV1 | undefined): identity is AgentIdentityV1 {
  try {
    return !!identity && identity.schema === "osa.agent_identity.v1" && identity.status === "ACTIVE" &&
      typeof identity.ai_id === "string" && typeof identity.key_id === "string" &&
      createPublicKey(identity.public_key_pem).asymmetricKeyType === "ed25519";
  } catch { return false; }
}
function decisionAgrees(result: CodeReceiptResult, trace: CodeDecisionTrace): boolean {
  if (result.status === "APPROVAL_REQUIRED")
    return trace.decision === "APPROVAL_REQUIRED" && trace.steps.some(step => step.result === "APPROVAL_REQUIRED");
  if (result.status === "BLOCKED")
    return trace.decision === "BLOCKED" && trace.steps.some(step => step.result === "DENY" || step.result === "UNKNOWN");
  if (result.status === "QUEUED") {
    const required = ["AUTHENTICATION", "REPOSITORY_ACCESS", "MODEL", "BUDGET", "EXECUTOR", "SIGNER"];
    return result.budget === 0 && trace.action === "TASK_CREATE" && trace.decision === "ALLOW" &&
      trace.steps.every(step => step.result === "ALLOW") && required.every(gate => trace.steps.some(step => step.gate === gate));
  }
  // Later execution state is not itself proof of a successful action.
  return true;
}

/**
 * Signs an action already authorized/observed by the caller. This function does
 * not enqueue, run, approve or certify execution. It reuses ActionReceiptV1.
 */
export function createCodeActionReceipt(input: CreateCodeActionReceiptInput, signer: CanonicalSigner): CodeReceiptBundle {
  const request = parseCodeTaskRequest(input.request);
  assertCodeDecisionTrace(input.decisionTrace);
  const decisionTrace = structuredClone(input.decisionTrace);
  if (decisionTrace.actorId !== input.actorId) throw new Error("CODE_RECEIPT_ACTOR_MISMATCH");
  if (!identityValid(input.issuer) || signer.key_id !== input.issuer.key_id) throw new Error("CODE_RECEIPT_SIGNER_UNAVAILABLE");
  const decisionTraceHash = digest(decisionTrace);
  const receiptResult: CodeReceiptResult = {
    taskId: input.taskId, repo: request.repo, model: request.model, budget: request.budget,
    status: input.status, decisionTraceHash,
  };
  assertCodeReceiptResult(receiptResult);
  if (!decisionAgrees(receiptResult, decisionTrace)) throw new Error("CODE_RECEIPT_DECISION_MISMATCH");
  const receipt = createActionReceiptV1({
    agent_ai_id: input.issuer.ai_id,
    runtime_id: input.runtimeId,
    run_id: input.runId,
    execution_id: input.executionId,
    operation_id: input.operationId,
    ...(input.parentReceiptDigest ? { parent_receipt_digest: input.parentReceiptDigest } : {}),
    authority_digest: digest(authorityPayload(input.actorId, input.authority)),
    policy_digest: digest(policyPayload(input.policy)),
    input: request,
    request: codeActionRequestPayload(decisionTrace.action, request),
    result: receiptResult,
    evidence_refs: [{ evidence_id: input.operationId + ":decision-trace", evidence_sha256: decisionTraceHash }],
    timestamp: decisionTrace.createdAt,
  }, signer);
  assertCodeActionReceipt(receipt);
  if (!verifyActionReceiptV1(receipt, input.issuer).ok) throw new Error("CODE_RECEIPT_SIGNING_FAILED");
  return {
    receipt, receiptHash: receipt.receipt_digest, receiptResult, decisionTrace, decisionTraceHash,
    verification: { integrity: "PASS", provenance: "UNKNOWN" },
  };
}

/**
 * Verifies hashes, Ed25519 and caller-pinned binding. Claimed verification flags
 * in a received object are ignored. Without an independently trusted issuer,
 * provenance stays UNKNOWN even if the claimed signature is mathematically valid.
 */
export function verifyCodeActionReceipt(input: VerifyCodeActionReceiptInput): CodeReceiptVerificationResult {
  const integrityErrors: string[] = [];
  const bindingErrors: string[] = [];
  try {
    const bundle = record(input.bundle);
    assertCodeActionReceipt(bundle.receipt);
    assertCodeDecisionTrace(bundle.decisionTrace);
    assertCodeReceiptResult(bundle.receiptResult);
    const receipt = bundle.receipt;
    const trace = bundle.decisionTrace;
    const result = bundle.receiptResult;
    if (bundle.receiptHash !== receipt.receipt_digest) integrityErrors.push("CODE_RECEIPT_HASH_MISMATCH");
    const traceHash = digest(trace);
    if (traceHash !== bundle.decisionTraceHash || traceHash !== result.decisionTraceHash)
      integrityErrors.push("CODE_RECEIPT_TRACE_MISMATCH");
    if (digest(result) !== receipt.result_digest) integrityErrors.push("CODE_RECEIPT_RESULT_MISMATCH");
    if (receipt.timestamp !== trace.createdAt) integrityErrors.push("CODE_RECEIPT_TIMESTAMP_MISMATCH");
    const traceRef = receipt.evidence_refs.find(item => item.evidence_id === receipt.operation_id + ":decision-trace");
    if (!traceRef || traceRef.evidence_sha256 !== traceHash) integrityErrors.push("CODE_RECEIPT_TRACE_EVIDENCE_MISMATCH");
    if (!decisionAgrees(result, trace)) integrityErrors.push("CODE_RECEIPT_DECISION_MISMATCH");

    const { signature: _signature, receipt_digest: _claimed, ...body } = receipt;
    if (digest(body) !== receipt.receipt_digest) integrityErrors.push("CODE_RECEIPT_CONTENT_MISMATCH");
    const claimedIssuer = input.issuer ?? input.trustedIssuer;
    if (claimedIssuer && (!identityValid(claimedIssuer) || !verifyActionReceiptV1(receipt, claimedIssuer).ok))
      integrityErrors.push("CODE_RECEIPT_SIGNATURE_INVALID");

    const expected = input.expected;
    const request = parseCodeTaskRequest(input.request);
    const expectedRepo = normalizeCodeRepo(expected.repo);
    const expectedModel = normalizeCodeModel(expected.model);
    const expectedBudget = validateCodeBudget(expected.budget);
    if (result.taskId !== expected.taskId || result.repo !== expectedRepo || result.model !== expectedModel ||
        result.budget !== expectedBudget || trace.actorId !== expected.actorId || trace.action !== expected.action ||
        (expected.status !== undefined && result.status !== expected.status))
      bindingErrors.push("CODE_RECEIPT_EXPECTED_BINDING_MISMATCH");
    if (request.repo !== result.repo || request.model !== result.model || request.budget !== result.budget ||
        receipt.input_digest !== digest(request) ||
        receipt.request_digest !== digest(codeActionRequestPayload(expected.action, request)))
      bindingErrors.push("CODE_RECEIPT_REQUEST_MISMATCH");
    if (receipt.authority_digest !== digest(authorityPayload(expected.actorId, input.authority)))
      bindingErrors.push("CODE_RECEIPT_AUTHORITY_MISMATCH");
    if (receipt.policy_digest !== digest(policyPayload(input.policy))) bindingErrors.push("CODE_RECEIPT_POLICY_MISMATCH");
    if ((expected.runtimeId !== undefined && receipt.runtime_id !== expected.runtimeId) ||
        (expected.executionId !== undefined && receipt.execution_id !== expected.executionId) ||
        (expected.operationId !== undefined && receipt.operation_id !== expected.operationId))
      bindingErrors.push("CODE_RECEIPT_EXECUTION_BINDING_MISMATCH");

    if (input.trustedIssuer && (!identityValid(input.trustedIssuer) || !verifyActionReceiptV1(receipt, input.trustedIssuer).ok))
      bindingErrors.push("CODE_RECEIPT_TRUSTED_ISSUER_MISMATCH");
    const integrity = integrityErrors.length ? "FAIL" : claimedIssuer ? "PASS" : "UNKNOWN";
    const provenance = integrityErrors.length || bindingErrors.length ? "FAIL" : input.trustedIssuer ? "PASS" : "UNKNOWN";
    return { integrity, provenance, errors: [...new Set([...integrityErrors, ...bindingErrors])] };
  } catch {
    return { integrity: "FAIL", provenance: "FAIL", errors: ["CODE_RECEIPT_INVALID"] };
  }
}
