import test from "node:test";
import assert from "node:assert/strict";
import { producePocReceipt, scanSources, detectSharedContext, evaluateClaimEvidenceV2, sha256Hex } from "../packages/proof-core/src";
import { AGENT_TEMPLATES, templatesFor } from "../packages/demo-team/src/templates/agent-templates";

const FIXTURE = `
def download_route(name):
    # name already sanitized by router middleware
    path = os.path.join(BASE, name)
    return open(path).read()
def find_user(user_id):
    # SQL injection, string concat!
    query = "SELECT * FROM users WHERE id = ?"
    return {"id": user_id}
`;

test("templates: 3 per key agent", () => {
  assert.equal(templatesFor("hunter").length, 3);
  assert.equal(templatesFor("verifier").length, 3);
  assert.equal(templatesFor("reporter").length, 3);
  assert.ok(AGENT_TEMPLATES.length >= 9);
});

test("e2e: scanner finds HIGH, PoC exit 0 supports, shared context flags UNKNOWN", async () => {
  const cands = scanSources([{ name: "app.py", content: FIXTURE }]);
  const high = cands.filter(c => c.severity === "HIGH");
  assert.ok(high.length >= 1);

  const receipt = await producePocReceipt({
    mission_id: "demo-m1",
    organization_id: "osa",
    project_id: "demo",
    mode: "traversal",
    targetBytes: FIXTURE,
    run: () => 0,
    required_for_confirmed: true,
  });
  assert.equal(receipt.exit_code, 0);
  assert.equal(receipt.hashes_match, true);

  const shared = detectSharedContext(
    "analyze app.py for bugs",
    "qwen2.5:3b",
    "analyze app.py for bugs",
    "qwen2.5:3b",
  );
  assert.equal(shared.independent, false);
  assert.equal(shared.recommendation, "UNKNOWN_SHARED_CONTEXT");

  // Claim only supported if trusted verifier emits SUPPORTS from the receipt
  const claim = { claim_id: "traversal", statement: "Path traversal is exploitable" };
  const finding = {
    claim_id: claim.claim_id,
    statement_sha256: sha256Hex(claim.statement),
    evidence_id: "poc:" + receipt.receipt_sha256.slice(0, 16),
    evidence_sha256: receipt.receipt_sha256,
    verifier_id: "osa.poc.runner.v1",
    relation: "SUPPORTS" as const,
  };
  const report = evaluateClaimEvidenceV2(
    [claim],
    [finding],
    [{ evidence_id: finding.evidence_id, evidence_sha256: finding.evidence_sha256 }],
    ["osa.poc.runner.v1"],
  );
  assert.equal(report.claims[0].verdict, "SUPPORTED");
});

test("e2e: exit 1 does not support", async () => {
  const receipt = await producePocReceipt({
    mission_id: "demo-m2",
    organization_id: "osa",
    project_id: "demo",
    mode: "sqli",
    targetBytes: FIXTURE,
    run: () => 1,
  });
  assert.equal(receipt.exit_code, 1);
  // No SUPPORTS finding emitted → UNKNOWN
  const claim = { claim_id: "sqli", statement: "SQL injection is present" };
  const report = evaluateClaimEvidenceV2([claim], [], [], ["osa.poc.runner.v1"]);
  assert.equal(report.claims[0].verdict, "UNKNOWN");
});
