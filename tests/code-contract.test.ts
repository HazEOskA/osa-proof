import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CODE_CACHE_TTL_SECONDS, CODE_HTTP_ERROR_STATUS, CODE_MODEL_ALIASES, CODE_MODEL_IDS, CODE_SCHEMAS,
  assertCodeAcceptedTask, assertCodeActionReceipt, assertCodeDecisionTrace, assertCodeTask,
  buildCodeOpenApiDocument, codeRetryAfterSeconds, normalizeCodeModel, normalizeCodeRepo,
  parseCodePagination, parseCodeTaskRequest, requiresCodeBudgetApproval,
  type CodeAcceptedTask, type CodeActionReceipt,
} from "../packages/contracts/src";

const request = { repo: "HazEOskA/osa-proof", prompt: "Read the Code integration.", model: "Auto" };
const sha = "a".repeat(64);
const otherSha = "b".repeat(64);
// Wire-shape fixture only. Cryptographic tests use actual signing keys separately.
function accepted(): CodeAcceptedTask {
  return {
    taskId: "task_contract_1", repo: request.repo, model: "auto", budget: 0, status: "QUEUED",
    receipt: {
      schema: "osa.action_receipt.v1", agent_ai_id: "@ai:example.test", runtime_id: "runtime_contract",
      run_id: "run_contract", execution_id: "exec_contract", operation_id: "op_contract",
      authority_digest: sha, policy_digest: sha, input_digest: sha, request_digest: sha, result_digest: sha,
      evidence_refs: [], timestamp: "2026-12-19T12:00:00.000Z", receipt_digest: sha,
      signature: { alg: "Ed25519", key_id: "key_contract", value: "A".repeat(86) },
    },
    receiptHash: sha,
    receiptResult: { taskId: "task_contract_1", repo: request.repo, model: "auto", budget: 0, status: "QUEUED", decisionTraceHash: sha },
    decisionTrace: {
      schema: "osa.code_decision_trace.v1", action: "TASK_CREATE", actorId: "github_123", decision: "ALLOW",
      steps: [{ gate: "EXECUTOR", result: "ALLOW", reason: "DURABLE_ACCEPTANCE_CONFIRMED" }], createdAt: "2026-12-19T12:00:00.000Z",
    },
    decisionTraceHash: sha, verification: { integrity: "PASS", provenance: "UNKNOWN" },
  };
}
test("Code request normalizes known aliases without changing provider identity or price", () => {
  assert.deepEqual(parseCodeTaskRequest({ ...request, repo: " HazEOskA/osa-proof ", model: " OSA Auto " }),
    { repo: "HazEOskA/osa-proof", prompt: request.prompt, model: "osa-auto", budget: 0 });
  for (const [alias, canonical] of Object.entries(CODE_MODEL_ALIASES)) assert.equal(normalizeCodeModel(alias.toUpperCase()), canonical);
  for (const canonical of CODE_MODEL_IDS) assert.equal(normalizeCodeModel(canonical), canonical);
  for (const unknown of ["claude", "gpt-4o", "nvidia/nemotron-3.5-lightning-30b-a3b", "constructor", "__proto__", null])
    assert.throws(() => normalizeCodeModel(unknown), /CODE_MODEL_NOT_ALLOWED/);
});
test("Code input rejects authority, secret and execution flags instead of forwarding them", () => {
  for (const field of ["approved", "approval", "token", "apiKey", "githubToken", "organization_id", "actorId", "executor", "__proto__"]) {
    const body = JSON.parse(JSON.stringify({ ...request, [field]: "do-not-echo-this-secret" }));
    assert.throws(() => parseCodeTaskRequest(body), error =>
      error instanceof Error && error.message.includes("CODE_UNKNOWN_FIELD") && !error.message.includes("do-not-echo-this-secret"));
  }
  assert.throws(() => parseCodeTaskRequest(Object.create(request)), /CODE_INVALID_OBJECT/);
  for (const body of [null, [], "request", { ...request, prompt: " \n " }, { ...request, prompt: "a".repeat(8001) }])
    assert.throws(() => parseCodeTaskRequest(body));
});
test("Code repository boundary rejects URLs, credentials, path traversal and query injection", () => {
  assert.equal(normalizeCodeRepo("HazEOskA/osa-proof"), "HazEOskA/osa-proof");
  assert.equal(normalizeCodeRepo("a/.github"), "a/.github");
  for (const repo of ["https://github.com/a/b", "git@github.com:a/b", "a/..", "a/.", "../x", "a/b/c",
    "a/b?token=secret", "a/b#ref", "a/%2e%2e", "a/b\\c", "-owner/repo", "owner-/repo"])
    assert.throws(() => normalizeCodeRepo(repo), /CODE_INVALID_REPOSITORY/);
});
test("Every finite positive requested budget requires approval; zero grants no cost attestation", () => {
  assert.equal(requiresCodeBudgetApproval(0), false);
  assert.equal(requiresCodeBudgetApproval(-0), false);
  for (const budget of [Number.MIN_VALUE, 0.000001, 1, 100000]) {
    assert.equal(parseCodeTaskRequest({ ...request, budget }).budget, budget);
    assert.equal(requiresCodeBudgetApproval(budget), true);
  }
  for (const budget of [-1, NaN, Infinity, -Infinity, "0", true, null, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => parseCodeTaskRequest({ ...request, budget }), /CODE_INVALID_BUDGET/);
  assert.equal(CODE_HTTP_ERROR_STATUS.APPROVAL_REQUIRED, 409);
});
test("Code pagination is bounded and duplicate query values cannot alter its meaning", () => {
  assert.deepEqual(parseCodePagination(new URLSearchParams()), { page: 1, per_page: 30 });
  assert.deepEqual(parseCodePagination(new URLSearchParams("page=2&per_page=100&ref=main")), { page: 2, per_page: 100 });
  assert.deepEqual(parseCodePagination({ page: 3, per_page: 1 }), { page: 3, per_page: 1 });
  for (const query of ["page=0", "page=-1", "page=1.5", "page=1e2", "page=", "page=01",
    "page=1&page=2", "per_page=101", "per_page=0", "per_page=30&per_page=30", "page=9007199254740992"])
    assert.throws(() => parseCodePagination(new URLSearchParams(query)), /CODE_INVALID_PAGINATION/, query);
});
test("Rate limit delay preserves supplied Retry-After without manufacturing retries", () => {
  const now = Date.parse("2026-12-19T12:00:00.000Z");
  assert.equal(codeRetryAfterSeconds("120", now), 120);
  assert.equal(codeRetryAfterSeconds("0", now), 0);
  assert.equal(codeRetryAfterSeconds("2026", now), 2026);
  assert.equal(codeRetryAfterSeconds("Sat, 19 Dec 2026 12:01:00 GMT", now), 60);
  assert.equal(codeRetryAfterSeconds("Sat, 19 Dec 2026 11:59:00 GMT", now), 0);
  for (const bad of [null, "", "-1", "1.5", "tomorrow", "999999999999999999999999"])
    assert.equal(codeRetryAfterSeconds(bad, now), null);
});
test("Accepted task requires signed wire receipt and binds the returned identifiers", () => {
  assert.doesNotThrow(() => assertCodeAcceptedTask(accepted()));
  for (const change of [
    { receipt: null }, { receiptHash: otherSha }, { decisionTraceHash: otherSha }, { status: "DONE" },
    { verification: { integrity: "UNKNOWN", provenance: "UNKNOWN" } },
    { receiptResult: { ...accepted().receiptResult, repo: "other/private" } },
    { receiptResult: { ...accepted().receiptResult, budget: 1 } },
    { receiptResult: { ...accepted().receiptResult, status: "RUNNING" } },
    { budget: 1, receiptResult: { ...accepted().receiptResult, budget: 1 } },
  ]) assert.throws(() => assertCodeAcceptedTask({ ...accepted(), ...change }));
  const later = { ...accepted(), status: "RUNNING" };
  assert.doesNotThrow(() => assertCodeTask(later), "GET can retain a valid creation receipt without pretending it attests to later execution");
});
test("Legacy unsigned task reads are explicitly UNKNOWN; never accepted as new QUEUED", () => {
  const legacy = { ...accepted(), receipt: null, receiptHash: null, receiptResult: null, decisionTrace: null,
    decisionTraceHash: null, verification: { integrity: "UNKNOWN", provenance: "UNKNOWN" } };
  assert.doesNotThrow(() => assertCodeTask(legacy));
  assert.throws(() => assertCodeAcceptedTask(legacy), /CODE_SIGNED_RECEIPT_REQUIRED/);
  assert.throws(() => assertCodeTask({ ...legacy, verification: { integrity: "PASS", provenance: "UNKNOWN" } }), /UNKNOWN_REQUIRED/);
  assert.throws(() => assertCodeTask({ ...accepted(), verification: { integrity: "FAIL", provenance: "PASS" } }), /CODE_PROVENANCE_WITHOUT_INTEGRITY/);
});
test("Receipt validation is explicitly structural and rejects malformed signature encodings", () => {
  assert.doesNotThrow(() => assertCodeActionReceipt(accepted().receipt), "wire validation does not assert cryptographic authenticity");
  for (const signature of [
    { ...accepted().receipt.signature, alg: "HS256" },
    { ...accepted().receipt.signature, value: "A".repeat(85) },
    { ...accepted().receipt.signature, value: "A".repeat(85) + "B" },
    { ...accepted().receipt.signature, value: "A".repeat(86) + "==" },
  ]) assert.throws(() => assertCodeActionReceipt({ ...accepted().receipt, signature }));
  assert.throws(() => assertCodeActionReceipt({ ...accepted().receipt, private_key_pem: "secret" }), /CODE_UNKNOWN_FIELD/);
  const signature: CodeActionReceipt["signature"] = accepted().receipt.signature;
  assert.equal(signature.alg, "Ed25519");
});
test("Decision traces reject unknown authority fields and invalid calendar dates", () => {
  assert.doesNotThrow(() => assertCodeDecisionTrace(accepted().decisionTrace));
  assert.throws(() => assertCodeDecisionTrace({ ...accepted().decisionTrace, accessToken: "secret" }), /CODE_UNKNOWN_FIELD/);
  assert.throws(() => assertCodeDecisionTrace({ ...accepted().decisionTrace, createdAt: "2026-02-31T12:00:00.000Z" }), /CODE_INVALID_TIMESTAMP/);
  assert.throws(() => assertCodeDecisionTrace({ ...accepted().decisionTrace, steps: [] }), /CODE_INVALID_TRACE/);
});
test("OpenAPI mirrors canonical types, aliases, raw arrays and operational gates", () => {
  const document = buildCodeOpenApiDocument() as { paths: Record<string, any>; components: { schemas: Record<string, any> } };
  assert.deepEqual(JSON.parse(readFileSync("docs/api/code.openapi.json", "utf8")), document, "checked-in OpenAPI must match canonical generator");
  assert.equal(Object.keys(document.paths).length, 6);
  for (const path of ["/api/code/repos", "/api/code/repos/{owner}/{repo}/commits", "/api/code/repos/{owner}/{repo}/issues", "/api/code/repos/{owner}/{repo}/pulls"]) {
    const operation = document.paths[path].get;
    assert.equal(operation.responses["200"].content["application/json"].schema.type, "array");
    assert.equal(operation["x-osa-cache-seconds"], CODE_CACHE_TTL_SECONDS);
    assert.equal(operation["x-osa-automatic-retry"], false);
    assert.ok(operation.responses["429"]);
    assert.deepEqual(operation.responses["200"].headers["X-Has-Next"].schema.enum, ["true", "false", "unknown"]);
  }
  const post = document.paths["/api/code/tasks"].post;
  assert.ok(post.responses["401"] && post.responses["403"] && post.responses["409"] && post.responses["503"]);
  assert.equal(post.responses["202"].content["application/json"].schema.$ref, "#/components/schemas/CodeAcceptedTask");
  assert.equal(document.paths["/api/code/repos/{owner}/{repo}/pulls"].post, undefined, "contract exposes no merge action");
  assert.deepEqual(document.components.schemas.CodeModel.enum, CODE_MODEL_IDS);
  const modelPattern = new RegExp(document.components.schemas.CodeTaskRequest.properties.model.pattern);
  for (const alias of Object.keys(CODE_MODEL_ALIASES)) assert.equal(modelPattern.test(" " + alias.toUpperCase() + " "), true);
  assert.equal(modelPattern.test("nvidia/nemotron-3.5-lightning-30b-a3b"), false);
  const repoPattern = new RegExp(document.components.schemas.CodeTaskRequest.properties.repo.pattern);
  assert.equal(repoPattern.test(" HazEOskA/osa-proof "), true);
  assert.equal(repoPattern.test(" a/.. "), false);
  for (const name of ["CodeIssue", "CodePullRequest"])
    for (const preserved of ["author", "createdAt", "body", "comments"]) assert.ok(document.components.schemas[name].required.includes(preserved));
  assert.equal((CODE_SCHEMAS.CodeTaskRequest as any).additionalProperties, false);
});
