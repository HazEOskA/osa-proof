import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { assertCodeAcceptedTask, type CodeDecisionTrace, type CodeTaskRequest } from "../packages/contracts/src/code";
import type { AgentIdentityV1 } from "../packages/contracts/src/trust";
import { createAgentIdentityV1, createAgentKeyPair, signerFromPrivateKey } from "../packages/identity/src/agent-crypto";
import { canonicalJson, digest } from "../packages/proof-core/src/canonical";
import { verifyActionReceiptV1 } from "../packages/runtime/src/trust";
import { createCodeActionReceipt, verifyCodeActionReceipt, type CodeReceiptBundle, type CreateCodeActionReceiptInput } from "../packages/runtime/src/code-receipt";

function fixture() {
  const key = createAgentKeyPair();
  const issuer = createAgentIdentityV1({
    ai_id: "@ai:code.example.test", agent_id: "code-api", controller: "@ai:owner.example.test",
    key_id: key.key_id, public_key_pem: key.public_key_pem, created_at: "2026-12-19T12:00:00.000Z",
  });
  const signer = signerFromPrivateKey(key.private_key_pem, key.key_id);
  const request: CodeTaskRequest = { repo: "HazEOskA/osa-proof", prompt: "Prepare a reviewed Code contract.", model: "auto", budget: 0 };
  const trace: CodeDecisionTrace = {
    schema: "osa.code_decision_trace.v1", action: "TASK_CREATE", actorId: "github_123", decision: "ALLOW",
    steps: ["AUTHENTICATION", "REPOSITORY_ACCESS", "MODEL", "BUDGET", "EXECUTOR", "SIGNER"].map(gate =>
      ({ gate: gate as CodeDecisionTrace["steps"][number]["gate"], result: "ALLOW" as const, reason: "CONTRACT_TEST_EVIDENCE_ONLY" })),
    createdAt: "2026-12-19T12:00:00.000Z",
  };
  const options: CreateCodeActionReceiptInput = {
    request, taskId: "task_receipt_1", status: "QUEUED", decisionTrace: trace, actorId: trace.actorId,
    authority: { organizationId: "org_test", projectId: "project_test", permissions: ["code.tasks.create"] },
    policy: { maxSpendUsd: 0, merge: "HUMAN_ONLY", evidence: "SYNTHETIC_TEST_NO_EXECUTION" },
    issuer, runtimeId: "code_api_test", runId: "run_test", executionId: "exec_test", operationId: "op_test",
  };
  const bundle = createCodeActionReceipt(options, signer);
  const verification = {
    bundle, request, authority: options.authority, policy: options.policy, issuer,
    expected: { taskId: options.taskId, repo: request.repo, model: request.model, budget: request.budget,
      actorId: trace.actorId, action: trace.action, status: options.status,
      runtimeId: options.runtimeId, executionId: options.executionId, operationId: options.operationId },
  };
  return { key, issuer, signer, request, trace, options, bundle, verification };
}
test("Code action uses existing Ed25519 receipt, canonical result and decision trace", () => {
  const f = fixture();
  assert.equal(verifyActionReceiptV1(f.bundle.receipt, f.issuer).ok, true);
  assert.equal(f.bundle.receiptHash, f.bundle.receipt.receipt_digest);
  assert.equal(f.bundle.decisionTraceHash, digest(f.trace));
  assert.equal(f.bundle.receipt.result_digest, digest(f.bundle.receiptResult));
  assert.equal(f.bundle.receipt.input_digest, digest(f.request));
  assert.deepEqual(verifyCodeActionReceipt(f.verification), { integrity: "PASS", provenance: "UNKNOWN", errors: [] });
  assert.deepEqual(verifyCodeActionReceipt({ ...f.verification, trustedIssuer: f.issuer }),
    { integrity: "PASS", provenance: "PASS", errors: [] });
  assert.doesNotThrow(() => assertCodeAcceptedTask({
    taskId: f.options.taskId, repo: f.request.repo, model: f.request.model, budget: 0, status: "QUEUED", ...f.bundle,
  }));
  assert.ok(!JSON.stringify(f.bundle).includes(f.key.private_key_pem));
});
test("Changing trace, result, repository, receipt or signature is detected", () => {
  const f = fixture();
  const changes: Array<(bundle: CodeReceiptBundle) => void> = [
    b => { b.decisionTrace.steps[0].reason = "tampered"; },
    b => { b.decisionTrace.actorId = "github_attacker"; },
    b => { b.receiptResult.repo = "other/private"; },
    b => { b.receiptResult.model = "opencode"; },
    b => { b.receiptResult.budget = 1; },
    b => { b.receiptResult.taskId = "another_task"; },
    b => { b.receipt.result_digest = "0".repeat(64); },
    b => { b.receipt.signature.value = "A".repeat(86); },
    b => { b.receiptHash = "0".repeat(64); },
    b => { b.receipt.evidence_refs[0].evidence_sha256 = "0".repeat(64); },
  ];
  for (const change of changes) {
    const bundle = structuredClone(f.bundle);
    change(bundle);
    const result = verifyCodeActionReceipt({ ...f.verification, bundle, trustedIssuer: f.issuer });
    assert.equal(result.integrity, "FAIL");
    assert.equal(result.provenance, "FAIL");
  }
});
test("Recomputing unkeyed hashes after tampering cannot bypass the issuer signature", () => {
  const f = fixture();
  const bundle = structuredClone(f.bundle);
  bundle.decisionTrace.steps[0].reason = "forged authorization";
  bundle.decisionTraceHash = digest(bundle.decisionTrace);
  bundle.receiptResult.decisionTraceHash = bundle.decisionTraceHash;
  bundle.receipt.result_digest = digest(bundle.receiptResult);
  bundle.receipt.evidence_refs[0].evidence_sha256 = bundle.decisionTraceHash;
  const { signature: _signature, receipt_digest: _old, ...base } = bundle.receipt;
  bundle.receipt.receipt_digest = digest(base);
  bundle.receiptHash = bundle.receipt.receipt_digest;
  const result = verifyCodeActionReceipt({ ...f.verification, bundle, trustedIssuer: f.issuer });
  assert.equal(result.integrity, "FAIL");
  assert.ok(result.errors.includes("CODE_RECEIPT_SIGNATURE_INVALID"));
});
test("Expected task, actor, scope, prompt and policy are independently bound", () => {
  const f = fixture();
  const changes = [
    { expected: { ...f.verification.expected, repo: "other/private" } },
    { expected: { ...f.verification.expected, actorId: "github_other" } },
    { expected: { ...f.verification.expected, taskId: "task_other" } },
    { expected: { ...f.verification.expected, model: "opencode" } },
    { expected: { ...f.verification.expected, budget: 1 } },
    { expected: { ...f.verification.expected, executionId: "another_exec" } },
    { request: { ...f.request, prompt: "A different instruction." } },
    { authority: { organizationId: "org_other", projectId: "project_test", permissions: ["code.tasks.create"] } },
    { policy: { maxSpendUsd: 999, merge: "AUTOMATIC" } },
  ];
  for (const change of changes) {
    const result = verifyCodeActionReceipt({ ...f.verification, ...change, trustedIssuer: f.issuer });
    assert.equal(result.integrity, "PASS", "signature remains valid but does not authorize another binding");
    assert.equal(result.provenance, "FAIL");
  }
});
test("A self-asserted or substituted issuer cannot become trusted", () => {
  const f = fixture();
  const other = fixture();
  const wrongKey: AgentIdentityV1 = { ...f.issuer, key_id: other.issuer.key_id, public_key_pem: other.issuer.public_key_pem };
  assert.equal(verifyCodeActionReceipt({ ...f.verification, issuer: wrongKey }).integrity, "FAIL");
  const wrongTrusted = verifyCodeActionReceipt({ ...f.verification, trustedIssuer: wrongKey });
  assert.equal(wrongTrusted.integrity, "PASS");
  assert.equal(wrongTrusted.provenance, "FAIL");
  assert.equal(verifyCodeActionReceipt({ ...f.verification, issuer: undefined }).integrity, "UNKNOWN");
  assert.equal(verifyCodeActionReceipt({ ...f.verification, issuer: undefined }).provenance, "UNKNOWN");
  assert.equal(verifyCodeActionReceipt({ ...f.verification, issuer: undefined, trustedIssuer: f.issuer }).provenance, "PASS");
  const flags = { ...f.bundle, verification: { integrity: "PASS", provenance: "PASS" } };
  assert.equal(verifyCodeActionReceipt({ ...f.verification, bundle: flags }).provenance, "UNKNOWN", "received verification flags have no authority");
});
test("Receipt creation fails closed on actor, signer, budget or gate disagreement", () => {
  const f = fixture();
  assert.throws(() => createCodeActionReceipt({ ...f.options, actorId: "another_actor" }, f.signer), /ACTOR_MISMATCH/);
  assert.throws(() => createCodeActionReceipt(f.options, { ...f.signer, key_id: "another_key" }), /SIGNER_UNAVAILABLE/);
  assert.throws(() => createCodeActionReceipt(f.options, {
    key_id: f.signer.key_id, sign: () => ({ alg: "Ed25519", key_id: f.signer.key_id, value: "A".repeat(86) }),
  }), /SIGNING_FAILED/);
  assert.throws(() => createCodeActionReceipt({ ...f.options, request: { ...f.request, budget: 1 } }, f.signer), /DECISION_MISMATCH/);
  const missingGate = { ...f.trace, steps: f.trace.steps.filter(step => step.gate !== "EXECUTOR") };
  assert.throws(() => createCodeActionReceipt({ ...f.options, decisionTrace: missingGate }, f.signer), /DECISION_MISMATCH/);
  assert.throws(() => createCodeActionReceipt({ ...f.options, issuer: { ...f.issuer, status: "REVOKED" } }, f.signer), /SIGNER_UNAVAILABLE/);
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ type: "spki", format: "pem" }).toString();
  assert.throws(() => createCodeActionReceipt({ ...f.options, issuer: { ...f.issuer, public_key_pem: rsa } }, f.signer), /SIGNER_UNAVAILABLE/);
});
test("Blocked and approval-required decisions can be signed without creating a queued task", () => {
  const f = fixture();
  const trace: CodeDecisionTrace = { ...f.trace, decision: "APPROVAL_REQUIRED",
    steps: [{ gate: "BUDGET", result: "APPROVAL_REQUIRED", reason: "POSITIVE_BUDGET_REQUIRES_HUMAN" }] };
  const options: CreateCodeActionReceiptInput = {
    ...f.options, status: "APPROVAL_REQUIRED", request: { ...f.request, budget: 0.01 }, decisionTrace: trace,
  };
  const bundle = createCodeActionReceipt(options, f.signer);
  assert.equal(bundle.receiptResult.status, "APPROVAL_REQUIRED");
  assert.deepEqual(verifyCodeActionReceipt({
    ...f.verification, bundle, request: options.request, trustedIssuer: f.issuer,
    expected: { ...f.verification.expected, budget: 0.01, status: "APPROVAL_REQUIRED" },
  }), { integrity: "PASS", provenance: "PASS", errors: [] });
  assert.throws(() => assertCodeAcceptedTask({ ...bundle, taskId: f.options.taskId, repo: f.request.repo, model: f.request.model, budget: 0.01, status: "QUEUED" }));
});
test("Canonical hashing agrees with independent SHA-256 over stable serialized payload", () => {
  const f = fixture();
  const expected = createHash("sha256").update(canonicalJson(f.bundle.receiptResult), "utf8").digest("hex");
  assert.equal(f.bundle.receipt.result_digest, expected);
  const reverse = Object.fromEntries(Object.entries(f.bundle.receiptResult).reverse());
  assert.equal(digest(reverse), expected);
});
test("Public golden fixture verifies across consumers without distributing a private key", () => {
  const contents = readFileSync("docs/api/code.receipt.fixture.json", "utf8");
  const f = JSON.parse(contents);
  assert.equal(f.scope, "SYNTHETIC_OFFLINE_NO_EXECUTION");
  assert.equal(contents.includes("PRIVATE KEY"), false);
  assert.equal(verifyActionReceiptV1(f.bundle.receipt, f.issuer).ok, true);
  assert.deepEqual(verifyCodeActionReceipt({
    bundle: f.bundle, request: f.request, authority: f.authority, policy: f.policy,
    expected: f.expected, issuer: f.issuer, trustedIssuer: f.issuer,
  }), { integrity: "PASS", provenance: "PASS", errors: [] });
  assert.equal(verifyCodeActionReceipt({
    bundle: f.bundle, request: f.request, authority: f.authority, policy: f.policy,
    expected: f.expected, issuer: f.issuer,
  }).provenance, "UNKNOWN");
});
