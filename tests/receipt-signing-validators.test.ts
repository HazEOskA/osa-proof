import assert from "node:assert/strict";
import test from "node:test";
import { Mission, TeamGraph } from "../packages/contracts/src";
import {
  attachReceiptAnchor, sha256Tool, uuidTool, validateSha256Claim, validateUuidClaim, verifyProofReceipt,
} from "../packages/proof-core/src";
import { createAgentKeyPair, receiptSignerFromEnv, receiptSignerFromPrivateKey } from "../packages/identity/src/agent-crypto";
import { ExecutorRegistry, OsaRuntime } from "../packages/runtime/src";

const graph: TeamGraph = {
  organization_id: "org_sign", project_id: "project_sign", team_id: "team_sign", version: "1",
  agents: [{ agent_id: "builder", role: "builder", executor_ref: "builder.v1" }], edges: [],
};
const mission: Mission = {
  organization_id: "org_sign", project_id: "project_sign", mission_id: "mission_sign",
  team_id: "team_sign", team_version: "1", objective: "sign the receipt", entry_agent_id: "builder",
  input: {}, requirements: [{
    requirement_id: "status", type: "evidence_field_equals", evidence_kind: "artifact",
    agent_id: "builder", field: "status", expected: "built",
  }],
};
function registry(): ExecutorRegistry {
  const reg = new ExecutorRegistry();
  reg.register("builder.v1", () => ({ output: { ok: true }, evidence: [{ kind: "artifact", data: { status: "built" } }] }));
  return reg;
}
let counter = 0;
function runtime(signer?: ReturnType<typeof receiptSignerFromPrivateKey>): OsaRuntime {
  return new OsaRuntime(registry(), {
    clock: () => new Date("2026-12-12T00:00:00.000Z"),
    createExecutionId: () => `exec_sign_${++counter}`,
    receiptSigner: signer,
  });
}
function check(proof: Parameters<typeof verifyProofReceipt>[0]["receipt"], run: Awaited<ReturnType<OsaRuntime["run"]>>) {
  return verifyProofReceipt({ receipt: proof, evidence: run.evidence, observations: run.observations, final_output: run.final_output, tool_calls: run.tool_calls });
}

test("signed receipt: SIGNED only with real Ed25519 signature, tamper rejected", async () => {
  const keys = createAgentKeyPair();
  const run = await runtime(receiptSignerFromPrivateKey(keys.private_key_pem)).run(graph, mission);
  assert.equal(run.proof.signature_status, "SIGNED");
  assert.equal(run.proof.signature_key_id, keys.key_id);
  assert.equal(run.proof.anchor_status, "NOT_ANCHORED");
  assert.deepEqual(check(run.proof, run), { ok: true, errors: [] });
  const tampered = { ...run.proof, signature: { ...run.proof.signature!, value: "A".repeat(86) } };
  assert.equal(check(tampered, run).ok, false);
  const stripped = { ...run.proof, signature: undefined };
  assert.equal(check(stripped, run).ok, false);
});

test("no signer: signature UNAVAILABLE, anchor NOT_ANCHORED, never fake SIGNED", async () => {
  const run = await runtime().run(graph, mission);
  assert.equal(run.proof.signature_status, "UNAVAILABLE");
  assert.equal(run.proof.signature, undefined);
  assert.equal(run.proof.anchor_status, "NOT_ANCHORED");
  assert.deepEqual(check(run.proof, run), { ok: true, errors: [] });
  assert.equal(receiptSignerFromEnv({}), undefined);
  assert.throws(() => receiptSignerFromEnv({ OSA_RECEIPT_SIGNING_PRIVATE_KEY_PEM: "not-a-key" }));
});

test("anchor: ANCHORED only with record bound to receipt_sha256", async () => {
  const run = await runtime().run(graph, mission);
  const anchored = attachReceiptAnchor(run.proof, {
    network: "solana-devnet", receipt_sha256: run.proof.receipt_sha256,
    transaction_ref: "tx_ref", slot: 526953298, program_id: "6QTgaWY6SyZsjCiuY9BGMn5H7PzoFghCocwkbKxxmG8p",
  });
  assert.equal(anchored.anchor_status, "ANCHORED");
  assert.deepEqual(check(anchored, run), { ok: true, errors: [] });
  assert.throws(() => attachReceiptAnchor(run.proof, {
    network: "solana-devnet", receipt_sha256: "0".repeat(64),
    transaction_ref: "tx_ref", slot: 1, program_id: "program",
  }), /RECEIPT_ANCHOR_INVALID/);
  const fake = { ...run.proof, anchor_status: "ANCHORED" as const };
  assert.equal(check(fake, run).ok, false);
});

test("deterministic validators: hash/UUID computed by tool, model fakes rejected", () => {
  const hash = sha256Tool("osa");
  assert.equal(validateSha256Claim("osa", hash).verdict, "VERIFIED");
  assert.equal(validateSha256Claim("osa", sha256Tool("")).verdict, "REJECTED");
  assert.equal(validateSha256Claim("osa", "deadbeef").verdict, "INCONCLUSIVE");
  assert.equal(validateUuidClaim(uuidTool()).verdict, "VERIFIED");
  assert.equal(validateUuidClaim("not-a-uuid").verdict, "REJECTED");
  assert.equal(validateUuidClaim("123e4567-e89b-12d3-a456-426614174000").verdict, "REJECTED");
});
