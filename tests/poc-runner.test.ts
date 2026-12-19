import test from "node:test";
import assert from "node:assert/strict";
import { producePocReceipt, digest } from "../packages/proof-core/src";

test("poc-runner: exit 0 + matching hashes produces valid receipt", async () => {
  const target = Buffer.from("fixture-bytes");
  const receipt = await producePocReceipt({
    mission_id: "m1",
    organization_id: "o1",
    project_id: "p1",
    mode: "traversal",
    targetBytes: target,
    run: () => 0,
    required_for_confirmed: true,
  });
  assert.equal(receipt.schema, "osa.poc_receipt.v1");
  assert.equal(receipt.exit_code, 0);
  assert.equal(receipt.hashes_match, true);
  assert.equal(receipt.target_sha256_before, receipt.target_sha256_after);
  const { receipt_sha256, ...body } = receipt;
  assert.equal(receipt_sha256, digest(body));
});

test("poc-runner: exit 1 is recorded (contradicted)", async () => {
  const receipt = await producePocReceipt({
    mission_id: "m1",
    organization_id: "o1",
    project_id: "p1",
    mode: "sqli",
    targetBytes: "x",
    run: () => 1,
  });
  assert.equal(receipt.exit_code, 1);
  assert.equal(receipt.hashes_match, true);
});

test("poc-runner: thrown run becomes exit 137", async () => {
  const receipt = await producePocReceipt({
    mission_id: "m1",
    organization_id: "o1",
    project_id: "p1",
    mode: "bad",
    targetBytes: "x",
    run: () => { throw new Error("boom"); },
  });
  assert.equal(receipt.exit_code, 137);
});
